import * as THREE from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import {
  MeshBVH,
  MeshBVHUniformStruct,
  FloatVertexAttributeTexture,
  UIntVertexAttributeTexture,
  BVHShaderGLSL,
  SAH,
} from 'three-mesh-bvh'

const renderer = new THREE.WebGLRenderer({ canvas: window.canvas })

const camera = new THREE.PerspectiveCamera(75)
camera.position.y = 2

const gltfLoader = new GLTFLoader()
const dracoLoader = new DRACOLoader()
dracoLoader.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.5/')
gltfLoader.setDRACOLoader(dracoLoader)

// const gltf = await gltfLoader.loadAsync('sponza.glb')

const white = new THREE.Texture(await createImageBitmap(new ImageData(new Uint8ClampedArray([0, 255, 0, 255]), 1, 1)))
white.needsUpdate = true

const black = new THREE.Texture(await createImageBitmap(new ImageData(new Uint8ClampedArray([5, 5, 5, 255]), 1, 1)))
black.needsUpdate = true

const gltf = { scene: new THREE.Scene() }
const cube = new THREE.Mesh(
  new THREE.BoxGeometry(),
  new THREE.MeshBasicMaterial({
    map: white,
  }),
)
gltf.scene.add(cube)
const plane = new THREE.Mesh(
  new THREE.PlaneGeometry(),
  new THREE.MeshBasicMaterial({
    map: black,
  }),
)
plane.rotation.x = -Math.PI / 2
plane.scale.setScalar(25)
plane.position.y = -0.5
gltf.scene.add(plane)

const controls = new OrbitControls(camera, renderer.domElement)

const rtMaterial = new THREE.ShaderMaterial({
  defines: {
    DEPTH: '0',
  },
  uniforms: {
    resolution: { value: new THREE.Vector2() },
    probeSpacing: { value: 4 },
    cascadeLevel: { value: 0 },
    intervalLength: { value: 1.0 },
    depthTexture: { value: null },
    bvh: { value: new MeshBVHUniformStruct() },
    normalAttribute: { value: new FloatVertexAttributeTexture() },
    uvAttribute: { value: new FloatVertexAttributeTexture() },
    idAttribute: { value: new UIntVertexAttributeTexture() },
    map: { value: null },
    materials: { value: [] },
    viewMatrixInverse: { value: camera.matrixWorld },
    projectionMatrixInverse: { value: camera.projectionMatrixInverse },
  },
  vertexShader: /* glsl */ `
    uniform mat4 viewMatrixInverse;
    uniform mat4 projectionMatrixInverse;
    out vec3 vPosition;
    out vec2 vUv;
    out vec4 vClip;

    void main() {
      vPosition = viewMatrixInverse[3].xyz - modelMatrix[3].xyz;
      vUv = vec2(gl_VertexID << 1 & 2, gl_VertexID & 2);
      gl_Position = vec4(vUv * 2.0 - 1.0, 0, 1);
      vClip = projectionMatrixInverse * gl_Position;
    }
  `,
  fragmentShader: /* glsl */ `
    precision highp isampler2D;
    precision highp usampler2D;

    ${BVHShaderGLSL.common_functions}
    ${BVHShaderGLSL.bvh_struct_definitions}
    ${BVHShaderGLSL.bvh_ray_functions}

    struct Material {
      float map;
      float alphaTest;
    };
    uniform Material[DEPTH] materials;

    uniform vec2 resolution;
    uniform uint probeSpacing;
    uniform uint cascadeLevel;
    uniform float intervalLength;
    uniform sampler2D depthTexture;

    uniform mat4 projectionMatrix;
    uniform mat4 projectionMatrixInverse;
    uniform mat4 viewMatrixInverse;
    uniform sampler2D normalAttribute;
    uniform sampler2D uvAttribute;
    uniform usampler2D idAttribute;
    uniform sampler2DArray map;
    uniform BVH bvh;
    in vec2 vUv;
    in vec3 vPosition;
    in vec4 vClip;

    // https://shadertoy.com/view/WttXWX
    uint lowbias32(uint x) {
      x ^= x >> 16;
      x *= 0x7feb352dU;
      x ^= x >> 15;
      x *= 0x846ca68bU;
      x ^= x >> 16;
      return x;
    }

    struct Ray {
      vec3 origin;
      vec3 direction;
      float minDistance;
      float maxDistance;
    };

    struct Hit {
      vec4 color;
      vec3 normal;
    };

    // TODO: volumetrics?
    Hit traceScene(Ray ray) {
      vec4 color = vec4(0);
      vec3 rayPosition = ray.origin + ray.direction * ray.minDistance;

      uvec4 faceIndices = uvec4(0u);
      vec3 faceNormal = vec3(0, 0, 1);
      vec3 barycoord = vec3(0);
      float side = 1.0;
      float dist = 0.0;

      const float RAY_OFFSET = 1e-4;
      const int STEPS = 8;
      for (int i = 0; i < STEPS; i++) {
        bool hit = bvhIntersectFirstHit(bvh, rayPosition, ray.direction, faceIndices, faceNormal, barycoord, side, dist);
        if (hit) {
          if (dist > ray.maxDistance) break;

          uint id = uTexelFetch1D(idAttribute, faceIndices.x).r;
          Material material = materials[id];

          if (material.map != -1.0) {
            vec2 uv = textureSampleBarycoord(uvAttribute, barycoord, faceIndices.xyz).xy;

            vec4 diffuse = texture(map, vec3(uv, material.map));
            if (diffuse.a < material.alphaTest) {
              vec3 point = rayPosition + ray.direction * dist;
              vec3 absPoint = abs(point);
              float maxPoint = max(absPoint.x, max(absPoint.y, absPoint.z));
              vec3 offset = -faceNormal;
              rayPosition = point + offset * (maxPoint + 1.0) * RAY_OFFSET;

              continue;
            }

            color = diffuse;
          }

          vec3 normal = textureSampleBarycoord(normalAttribute, barycoord, faceIndices.xyz).xyz;

          // uint seed = lowbias32(id);
          // color = vec4(vec3(seed & 255u, (seed >> 8u) & 255u, (seed >> 16u) & 255u) / 255.0, 1);

          break;
        }
      }

      Hit hit;
      hit.color = color;
      hit.normal = faceNormal;

      return hit;
    }

    // https://jcgt.org/published/0003/02/01/paper.pdf
    vec2 signNotZero(vec2 v) {
      return vec2((v.x >= 0.0) ? +1.0 : -1.0, (v.y >= 0.0) ? +1.0 : -1.0);
    }
    vec2 octEncode(vec3 n) {
      vec2 p = n.xy * (1.0 / (abs(n.x) + abs(n.y) + abs(n.z)));
      p = (n.z <= 0.0) ? ((1.0 - abs(p.yx)) * signNotZero(p)) : p;
      return p * 0.5 + 0.5; // -1,1 to 0,1
    }
    vec3 octDecode(vec2 f) {
      f = f * 2.0 - 1.0; // 0,1 to -1,1
      vec3 n = vec3(f.x, f.y, 1.0 - abs(f.x) - abs(f.y));
      if (n.z < 0.0) n.xy = (1.0 - abs(n.yx)) * signNotZero(n.xy);
      return normalize(n);
    }

    vec3 reconstructWorldPositionFromLinearDepth(vec2 ndc, float linearDepth) {
      vec4 clipPos = vec4(ndc.x, ndc.y, -1.0, 1.0);
      vec4 viewPos = projectionMatrixInverse * clipPos;
      viewPos /= viewPos.w;

      float scale = linearDepth / abs(viewPos.z);
      float depthBias = 0.98; // depth bias to avoid acne

      vec3 viewPosAtDepth = viewPos.xyz * (scale * depthBias);

      vec4 worldPos = viewMatrixInverse * vec4(viewPosAtDepth, 1.0);
      return worldPos.xyz;
    }

    // https://twitter.com/SebAaltonen/status/1772577195338113454
    float linearizeDepth(float depth) {
      return -projectionMatrix[3][2] / (projectionMatrix[2][2] + (depth * 2.0 - 1.0));
    }
    vec3 getViewPosition(vec2 uv) {
      float depth = texture(depthTexture, uv).r;
      float viewZ = linearizeDepth(depth);
      vec2 halfTanFov = 1.0 / vec2(projectionMatrix[0][0], projectionMatrix[1][1]);
      return vec3(-halfTanFov * (uv * 2.0 - 1.0) * viewZ, viewZ);
    }

    vec4 renderCascade(ivec2 pixel, uint cascadeLevel) {
      // Find the center texel of each probe tile
      int probe_size = int(exp2(float(cascadeLevel) + 3.0));
      ivec2 probe_center_pixel_id = ((pixel / probe_size) * probe_size) + (probe_size / 2 - 1);

      // Reconstruct world position of the probe and early out if the probe is placed on a background pixel
      float probe_depth = texelFetch(depthTexture, probe_center_pixel_id, 0).r;
      if (probe_depth == 0.0) {
        return vec4(0.0, 0.0, 0.0, 1.0);
      }
      vec2 probe_center_uv = (vec2(probe_center_pixel_id) + 0.5) / resolution;
      vec3 probe_world_position = reconstructWorldPositionFromLinearDepth(probe_center_uv, linearizeDepth(probe_depth));

      // Calculate world-space normal of the assigned probe texel
      vec2 probe_cell_center = vec2(pixel % probe_size);
      vec2 probe_cell_uv = probe_cell_center / float(probe_size);
      vec3 probe_cell_normal = octDecode(probe_cell_uv);

      const float FIRST_RADIANCE_CASCADE_INTERVAL = 0.5;
      float radiance_interval_min = FIRST_RADIANCE_CASCADE_INTERVAL * (exp2(float(cascadeLevel)) - 1.0);
      float radiance_interval_max = FIRST_RADIANCE_CASCADE_INTERVAL * (exp2(float(cascadeLevel) + 1.0) - 1.0);
      if (cascadeLevel == 0u) {
        radiance_interval_min = 0.001;
      }

      // Trace radiance interval
      Ray ray;
      ray.origin = probe_world_position;
      ray.direction = probe_cell_normal;
      // ray.origin = vPosition;
      // ray.direction = normalize((viewMatrixInverse * vec4(vClip.xyz / vClip.w, 0)).xyz);
      ray.minDistance = radiance_interval_min;
      ray.maxDistance = radiance_interval_max;

      Hit hit = traceScene(ray);

      return hit.color;
    }

    void main() {
      vec4 radiance = renderCascade(ivec2(gl_FragCoord.xy), cascadeLevel);

      gl_FragColor = radiance;
    }
  `,
})

const rtPass = new THREE.Mesh(undefined, rtMaterial)
rtPass.geometry.setDrawRange(0, 3)
rtPass.frustumCulled = false
rtPass.position.y = -1

let width = 0
let height = 0
let depth = 0

const bitmaps = []
gltf.scene.traverse((node) => {
  if (node.geometry) {
    if (node.material?.map) {
      const imageBitmap = node.material.map.source.data
      bitmaps.push(imageBitmap)
      width = Math.max(width, imageBitmap.width)
      height = Math.max(height, imageBitmap.height)
      depth++
    }
  }
})

const layerSize = width * height * 4 // 4 for RGBA
const data = new Uint8Array(layerSize * depth)

const canvas = new OffscreenCanvas(width, height)
const ctx = canvas.getContext('2d', { willReadFrequently: true })

for (let i = 0; i < depth; i++) {
  const bitmap = bitmaps[i]

  ctx.clearRect(0, 0, width, height)
  ctx.drawImage(bitmap, 0, 0, bitmap.width, bitmap.height, 0, 0, width, height)

  const imageData = ctx.getImageData(0, 0, width, height)
  data.set(imageData.data, i * layerSize)
}

const texture = new THREE.DataArrayTexture(data, width, height, depth)
texture.format = THREE.RGBAFormat
texture.type = THREE.UnsignedByteType
texture.minFilter = THREE.LinearFilter
texture.magFilter = THREE.LinearFilter
texture.wrapS = THREE.RepeatWrapping
texture.wrapT = THREE.RepeatWrapping
texture.unpackAlignment = 1
texture.needsUpdate = true
rtMaterial.uniforms.map.value = texture
rtMaterial.defines.DEPTH = '' + depth

let geometryId = 0
let mapIndex = 0

const geometries = []
gltf.scene.updateMatrixWorld()
gltf.scene.traverse((node) => {
  if (node.geometry) {
    node.material.metalness = 0

    const geometry = new THREE.BufferGeometry()
    const { position, normal, uv } = node.geometry.clone().toNonIndexed().attributes
    geometry.setAttribute('position', position)
    geometry.setAttribute('normal', normal)
    geometry.setAttribute('uv', uv)
    geometry.setAttribute('id', new THREE.BufferAttribute(new Uint32Array(position.count), 1))
    geometry.attributes.id.array.fill(geometryId++)
    geometry.applyMatrix4(node.matrixWorld)

    rtMaterial.uniforms.materials.value.push({
      map: node.material.map ? mapIndex++ : -1,
      alphaTest: node.material.alphaTest,
    })

    geometries.push(geometry)
  }
})
const mergedGeometry = mergeGeometries(geometries)

const bvh = new MeshBVH(mergedGeometry, { maxLeafTris: 1, strategy: SAH })
rtMaterial.uniforms.bvh.value.updateFrom(bvh)
rtMaterial.uniforms.normalAttribute.value.updateFrom(mergedGeometry.attributes.normal)
rtMaterial.uniforms.uvAttribute.value.updateFrom(mergedGeometry.attributes.uv)
rtMaterial.uniforms.idAttribute.value.updateFrom(mergedGeometry.attributes.id)

const renderTarget = new THREE.WebGLRenderTarget()
renderTarget.depthTexture = new THREE.DepthTexture(0, 0)

onresize = () => {
  renderer.setSize(innerWidth, innerHeight)
  renderer.setPixelRatio(devicePixelRatio)
  renderer.getDrawingBufferSize(rtMaterial.uniforms.resolution.value)
  renderTarget.setSize(...rtMaterial.uniforms.resolution.value)
  camera.aspect = innerWidth / innerHeight
  camera.updateProjectionMatrix()
}
onresize()

gltf.scene.position.y = -1
gltf.scene.add(new THREE.AmbientLight(undefined, Math.PI))

renderer.setAnimationLoop(() => {
  renderer.setRenderTarget(renderTarget)
  renderer.render(gltf.scene, camera)

  renderer.setRenderTarget(null)
  rtMaterial.uniforms.depthTexture.value = renderTarget.depthTexture
  rtMaterial.uniforms.cascadeLevel.value = parseInt(cascadeLevel.value)
  rtMaterial.uniforms.intervalLength.value = parseInt(intervalLength.value)
  renderer.render(rtPass, camera)

  cascadeLevelValue.textContent = cascadeLevel.value
  intervalLengthValue.textContent = intervalLength.value
})
