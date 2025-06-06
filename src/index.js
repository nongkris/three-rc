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

const renderer = new THREE.WebGLRenderer()
document.body.appendChild(renderer.domElement)

const camera = new THREE.PerspectiveCamera(75)
camera.position.set(3, 0.75, 0)

const gltfLoader = new GLTFLoader()
const dracoLoader = new DRACOLoader()
dracoLoader.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.5/')
gltfLoader.setDRACOLoader(dracoLoader)

const gltf = await gltfLoader.loadAsync('sponza.glb')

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

    // TODO: volumetrics?
    vec4 traceScene(vec3 rayOrigin, vec3 rayDirection) {
      vec4 color = vec4(0);

      uvec4 faceIndices = uvec4(0u);
      vec3 faceNormal = vec3(0, 0, 1);
      vec3 barycoord = vec3(0);
      float side = 1.0;
      float dist = 0.0;

      const float RAY_OFFSET = 1e-4;
      const int STEPS = 8;
      for (int i = 0; i < STEPS; i++) {
        bool hit = bvhIntersectFirstHit(bvh, rayOrigin, rayDirection, faceIndices, faceNormal, barycoord, side, dist);
        if (hit) {
          uint id = uTexelFetch1D(idAttribute, faceIndices.x).r;
          Material material = materials[id];

          if (material.map != -1.0) {
            vec2 uv = textureSampleBarycoord(uvAttribute, barycoord, faceIndices.xyz).xy;

            vec4 diffuse = texture(map, vec3(uv, material.map));
            if (diffuse.a < material.alphaTest) {
              vec3 point = rayOrigin + rayDirection * dist;
              vec3 absPoint = abs(point);
              float maxPoint = max(absPoint.x, max(absPoint.y, absPoint.z));
              vec3 offset = -faceNormal;
              rayOrigin = point + offset * (maxPoint + 1.0) * RAY_OFFSET;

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

      return color;
    }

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

    void main() {
      // Compute probe grid
      uint tileSize = probeSpacing * (1u << cascadeLevel);
      uint probeGridSizeX = (uint(resolution.x) + tileSize - 1u) / tileSize;
      uint probeGridSizeY = (uint(resolution.y) + tileSize - 1u) / tileSize;

      uint raysPerDim = (1u << (cascadeLevel + 2u)); // 4, 8, 16, ...
      uint numRays = (raysPerDim * raysPerDim); // 16, 64, 256, ...

      uvec2 pixel = uvec2(gl_FragCoord.xy);
      uvec2 probeCoord = pixel / raysPerDim;
      uvec2 rayCoord = pixel % raysPerDim;

      uint rayIndex0 = rayCoord.y * raysPerDim + rayCoord.x;
      uint probeIndex0 = probeCoord.y * probeGridSizeX + probeCoord.x;
      uint tid = probeIndex0 * numRays + rayIndex0;

      // Ray index in a 1D array inside the octahedron
      uint rayIndex = tid % numRays;
      // Probe index in a 1D array
      uint probeIndex = tid / numRays;
      // Probe indeces in a 2D grid
      uint probeIndexX = probeIndex % probeGridSizeX;
      uint probeIndexY = probeIndex / probeGridSizeX;

      // Map probe to screen UV center
      vec2 probeUV = (vec2(probeIndexX, probeIndexY) + 0.5) / vec2(probeGridSizeX, probeGridSizeY);
      vec2 probeNDC = probeUV * 2.0 - 1.0;
      probeNDC.y = -probeNDC.y;
      float probeDepth = linearizeDepth(texture(depthTexture, probeUV).r);
      vec3 rayOrigin = reconstructWorldPositionFromLinearDepth(probeNDC, probeDepth);

      // Ray index in a 2D grid inside the octahedron
      uint rayX = rayIndex % raysPerDim;
      uint rayY = rayIndex / raysPerDim;

      // Map ray to screen UV center
      vec2 rayUV = vec2(
        (float(rayX) + 0.5) / float(raysPerDim),
        (float(rayY) + 0.5) / float(raysPerDim)
      );

      vec3 rayDirection = octDecode(rayUV);

      // Minus -0.5 to give an offset relative to the probe center
      vec2 tileUV = vec2(
        probeUV.x + (rayUV.x - 0.5) * (float(tileSize) / resolution.x),
        probeUV.y + (rayUV.y - 0.5) * (float(tileSize) / resolution.y)
      );

      const float baseCascadeRange = 0.016; // hand tuned
      const float cascadeRangeMultiplier = 4.0; // branching factor
      float cascadeStartRange = (cascadeLevel == 0u) ? 0.0 : (baseCascadeRange * pow(cascadeRangeMultiplier, float(cascadeLevel - 1u)));
      float cascadeEndRange = baseCascadeRange * pow(cascadeRangeMultiplier, float(cascadeLevel));
      float intervalStart = cascadeStartRange * intervalLength;
      float intervalEnd = cascadeEndRange * intervalLength;

      gl_FragColor = traceScene(rayOrigin, rayDirection);

      // {
      //   vec3 rayOrigin = vPosition;
      //   vec3 rayDirection = normalize((viewMatrixInverse * vec4(vClip.xyz / vClip.w, 0)).xyz);
      //   gl_FragColor = traceScene(rayOrigin, rayDirection);
      // }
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
  renderer.render(rtPass, camera)
})
