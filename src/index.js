import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import {
  MeshBVH,
  MeshBVHUniformStruct,
  FloatVertexAttributeTexture,
  UIntVertexAttributeTexture,
  BVHShaderGLSL,
  SAH,
} from 'three-mesh-bvh'
import raymarch from './raymarch.glsl?raw'

function mergeGeometries(geometries) {
  let count = 0
  const attributes = new Map()

  for (const geometry of geometries) {
    count += geometry.index.count
    for (const key in geometry.attributes) {
      const attribute = geometry.attributes[key]

      const itemSize = attributes.get(key)
      if (itemSize === undefined || itemSize < attribute.itemSize) {
        attributes.set(key, attribute.itemSize)
      }
    }
  }

  const geometry = new THREE.BufferGeometry()

  const indices = new Uint32Array(count)
  let indicesOffset = 0
  let vertexOffset = 0
  for (const geometry of geometries) {
    for (let i = 0; i < geometry.index.count; i++) {
      indices[indicesOffset++] = geometry.index.array[i] + vertexOffset
    }
    vertexOffset += geometry.attributes.position.count
  }
  geometry.setIndex(new THREE.BufferAttribute(indices, 1))

  for (const [name, itemSize] of attributes) {
    const array = new Float32Array(count * itemSize)
    let offset = 0

    for (const geometry of geometries) {
      const vertexCount = geometry.attributes.position.count
      const vertexLength = vertexCount * itemSize

      const attribute = geometry.attributes[name]
      if (attribute) {
        array.set(attribute.array, offset)
      } else {
        for (let i = offset; i < offset + length; i++) {
          array[i] = 0
        }
      }

      offset += vertexLength
    }

    geometry.setAttribute(name, new THREE.BufferAttribute(array, itemSize))
  }

  return geometry
}

const renderer = new THREE.WebGLRenderer({ reverseDepthBuffer: true })
renderer.toneMapping = THREE.ACESFilmicToneMapping
document.body.appendChild(renderer.domElement)

THREE.Texture.DEFAULT_ANISOTROPY = renderer.capabilities.getMaxAnisotropy()

const camera = new THREE.PerspectiveCamera(45)
camera.position.set(-15.243219016806629, 11.34248093238367, 15.704581339990346)

const controls = new OrbitControls(camera, renderer.domElement)
controls.target.set(-0.6875849686006049, 0.5045234945893274, -0.09662569895990651)
controls.update()

const scene = new THREE.Scene()

const floor0 = new THREE.Mesh(
  new THREE.PlaneGeometry(10, 10),
  new THREE.MeshStandardMaterial({ color: 0x808080, metalness: 0.1, roughness: 0.2 }),
)
floor0.rotation.x = Math.PI / -2
floor0.position.y = -0.5
floor0.position.x = 5
floor0.position.z = 5
scene.add(floor0)

const floor1 = new THREE.Mesh(new THREE.PlaneGeometry(10, 10), new THREE.MeshStandardMaterial({ color: 0x808080 }))
floor1.rotation.x = Math.PI / -2
floor1.position.y = -0.5
floor1.position.x = -5
floor1.position.z = 5
scene.add(floor1)

const floor2 = new THREE.Mesh(new THREE.PlaneGeometry(10, 10), new THREE.MeshStandardMaterial({ color: 0x808080 }))
floor2.rotation.x = Math.PI / -2
floor2.position.y = -0.5
floor2.position.x = 5
floor2.position.z = -5
scene.add(floor2)

const floor3 = new THREE.Mesh(
  new THREE.PlaneGeometry(10, 10),
  new THREE.MeshStandardMaterial({ color: 0x808080, metalness: 0.1, roughness: 0.6 }),
)
floor3.rotation.x = Math.PI / -2
floor3.position.y = -0.5
floor3.position.x = -5
floor3.position.z = -5
scene.add(floor3)

const corner = new THREE.Mesh(
  new THREE.BoxGeometry(),
  new THREE.MeshStandardMaterial({ emissive: 0x00ff00, emissiveIntensity: 10 }),
)
corner.position.x = -9.5
corner.position.z = -11.0
scene.add(corner)

const overhead = new THREE.Mesh(
  new THREE.PlaneGeometry(8, 20),
  new THREE.MeshStandardMaterial({ emissive: 0xffffff, emissiveIntensity: 8, side: THREE.DoubleSide }),
)
overhead.position.y = 8
overhead.rotation.x = Math.PI / 2
scene.add(overhead)

const emissiveLeft = new THREE.Mesh(
  new THREE.BoxGeometry(1, 1, 12),
  new THREE.MeshStandardMaterial({ emissive: 0xffffff, emissiveIntensity: 6 }),
)
emissiveLeft.position.x = -6
scene.add(emissiveLeft)

const emissiveRight = new THREE.Mesh(
  new THREE.BoxGeometry(1, 1, 12),
  new THREE.MeshStandardMaterial({ emissive: 0xffffff, emissiveIntensity: 6 }),
)
emissiveRight.position.x = 6
scene.add(emissiveRight)

const metalSphere0 = new THREE.Mesh(
  new THREE.SphereGeometry(0.5),
  new THREE.MeshStandardMaterial({ color: 0x808080, metalness: 1.0, roughness: 0.1 }),
)
metalSphere0.position.x = 2
metalSphere0.position.z = -3.75
scene.add(metalSphere0)

const metalSphere1 = new THREE.Mesh(
  new THREE.SphereGeometry(0.5),
  new THREE.MeshStandardMaterial({ color: 0x808080, metalness: 1.0, roughness: 0.2 }),
)
metalSphere1.position.x = 2
metalSphere1.position.z = -2.25
scene.add(metalSphere1)

const metalSphere2 = new THREE.Mesh(
  new THREE.SphereGeometry(0.5),
  new THREE.MeshStandardMaterial({ color: 0x808080, metalness: 1.0, roughness: 0.4 }),
)
metalSphere2.position.x = 2
metalSphere2.position.z = -0.75
scene.add(metalSphere2)

const metalSphere3 = new THREE.Mesh(
  new THREE.SphereGeometry(0.5),
  new THREE.MeshStandardMaterial({ color: 0x808080, metalness: 1.0, roughness: 0.6 }),
)
metalSphere3.position.x = 2
metalSphere3.position.z = 0.75
scene.add(metalSphere3)

const metalSphere4 = new THREE.Mesh(
  new THREE.SphereGeometry(0.5),
  new THREE.MeshStandardMaterial({ color: 0x808080, metalness: 1.0, roughness: 0.8 }),
)
metalSphere4.position.x = 2
metalSphere4.position.z = 2.25
scene.add(metalSphere4)

const metalSphere5 = new THREE.Mesh(
  new THREE.SphereGeometry(0.5),
  new THREE.MeshStandardMaterial({ color: 0x808080, metalness: 1.0, roughness: 1.0 }),
)
metalSphere5.position.x = 2
metalSphere5.position.z = 3.75
scene.add(metalSphere5)

const dielectricSphere0 = new THREE.Mesh(
  new THREE.SphereGeometry(0.5),
  new THREE.MeshStandardMaterial({ color: 0x808080, metalness: 0.0, roughness: 0.1 }),
)
dielectricSphere0.position.x = -2
dielectricSphere0.position.z = -3.75
scene.add(dielectricSphere0)

const dielectricSphere1 = new THREE.Mesh(
  new THREE.SphereGeometry(0.5),
  new THREE.MeshStandardMaterial({ color: 0x808080, metalness: 0.0, roughness: 0.2 }),
)
dielectricSphere1.position.x = -2
dielectricSphere1.position.z = -2.25
scene.add(dielectricSphere1)

const dielectricSphere2 = new THREE.Mesh(
  new THREE.SphereGeometry(0.5),
  new THREE.MeshStandardMaterial({ color: 0x808080, metalness: 0.0, roughness: 0.4 }),
)
dielectricSphere2.position.x = -2
dielectricSphere2.position.z = -0.75
scene.add(dielectricSphere2)

const dielectricSphere3 = new THREE.Mesh(
  new THREE.SphereGeometry(0.5),
  new THREE.MeshStandardMaterial({ color: 0x808080, metalness: 0.0, roughness: 0.6 }),
)
dielectricSphere3.position.x = -2
dielectricSphere3.position.z = 0.75
scene.add(dielectricSphere3)

const dielectricSphere4 = new THREE.Mesh(
  new THREE.SphereGeometry(0.5),
  new THREE.MeshStandardMaterial({ color: 0x808080, metalness: 0.0, roughness: 0.8 }),
)
dielectricSphere4.position.x = -2
dielectricSphere4.position.z = 2.25
scene.add(dielectricSphere4)

const dielectricSphere5 = new THREE.Mesh(
  new THREE.SphereGeometry(0.5),
  new THREE.MeshStandardMaterial({ color: 0x808080, metalness: 0.0, roughness: 1.0 }),
)
dielectricSphere5.position.x = -2
dielectricSphere5.position.z = 3.75
scene.add(dielectricSphere5)

scene.clear()

const gltfLoader = new GLTFLoader()
const dracoLoader = new DRACOLoader()
dracoLoader.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.5/')
gltfLoader.setDRACOLoader(dracoLoader)

const gltf = await gltfLoader.loadAsync('sponza-cube-test.glb')
scene.add(gltf.scene)

camera.position.set(-0.8706605684028507, 2.2165019092459364, 3.070496327098717)
camera.fov = 95
camera.updateProjectionMatrix()

controls.target.set(-0.5092487010358047, 1.097776895374574, -0.3392563821659754)
controls.update()

const geometries = []
const materials = []
const bitmaps = []

scene.updateMatrixWorld()
scene.traverse((node) => {
  if (node.isMesh && node.visible) {
    const geometryId = geometries.length
    const geometry = node.geometry.clone()
    geometry.setAttribute('id', new THREE.BufferAttribute(new Uint32Array(geometry.index.count).fill(geometryId), 1))
    geometry.applyMatrix4(node.matrixWorld)
    geometries.push(geometry)

    const isEmissive =
      (node.material.emissive.r > 0 || node.material.emissive.g > 0 || node.material.emissive.b > 0) &&
      node.material.emissiveIntensity > 0

    let mapIndex = -1
    if (node.material.map) {
      mapIndex = bitmaps.length
      bitmaps.push(node.material.map.source.data)
    }

    materials.push({
      emissive: new THREE.Color(node.material.emissive).multiplyScalar(node.material.emissiveIntensity),
      map: mapIndex,
      metalness: node.material.metalness,
      roughness: node.material.roughness,
    })

    // TODO: add ior & anisotropy?
    node.material = node.material.clone()
    node.material.customProgramCacheKey = () => geometryId + ''
    node.material.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader
        .replace(
          'void main',
          /* glsl */ `
            layout(location = 1) out vec4 gNormal;

            // https://jcgt.org/published/0003/02/01/paper.pdf
            vec2 signNotZero(vec2 v) {
              return vec2((v.x >= 0.0) ? +1.0 : -1.0, (v.y >= 0.0) ? +1.0 : -1.0);
            }
            vec2 octEncode(vec3 n) {
              vec2 p = n.xy * (1.0 / (abs(n.x) + abs(n.y) + abs(n.z)));
              p = (n.z <= 0.0) ? ((1.0 - abs(p.yx)) * signNotZero(p)) : p;
              return p * 0.5 + 0.5;
            }
            vec3 octDecode(vec2 f) {
              f = f * 2.0 - 1.0;
              vec3 n = vec3(f.x, f.y, 1.0 - abs(f.x) - abs(f.y));
              if (n.z < 0.0) n.xy = (1.0 - abs(n.yx)) * signNotZero(n.xy);
              return normalize(n);
            }

            void main
          `,
        )
        .replace(
          /}\s*$/,
          /* glsl */ `
              #define isEmissive ${isEmissive ? 1 : 0}

              #if isEmissive == 1
                gl_FragColor = vec4(totalEmissiveRadiance, 0);
                gNormal = vec4(0, 0, 0, 0);
              #else
                gl_FragColor = vec4(diffuseColor.rgb, 0);
                gNormal = vec4(octEncode(normal), metalness, roughness);
              #endif

            }
          `,
        )
    }
  }
})

const width = 512
const height = 512
const layerSize = width * height * 4
const data = new Uint8Array(layerSize * bitmaps.length)

const canvas = new OffscreenCanvas(width, height)
const ctx = canvas.getContext('2d', { willReadFrequently: true })

for (let i = 0; i < bitmaps.length; i++) {
  const bitmap = bitmaps[i]

  ctx.clearRect(0, 0, width, height)
  ctx.drawImage(bitmap, 0, 0, bitmap.width, bitmap.height, 0, 0, width, height)

  const imageData = ctx.getImageData(0, 0, width, height)
  data.set(imageData.data, i * layerSize)
}

const texture = new THREE.DataArrayTexture(data, width, height, bitmaps.length)
texture.format = THREE.RGBAFormat
texture.type = THREE.UnsignedByteType
texture.minFilter = THREE.LinearFilter
texture.magFilter = THREE.LinearFilter
texture.wrapS = THREE.RepeatWrapping
texture.wrapT = THREE.RepeatWrapping
texture.unpackAlignment = 1
texture.needsUpdate = true

const hizMaterial = new THREE.ShaderMaterial({
  uniforms: {
    depthTexture: { value: null },
    cascadeLevel: { value: 0 },
  },
  vertexShader: /* glsl */ `
    out vec2 vUv;

    void main() {
      vUv = vec2(gl_VertexID << 1 & 2, gl_VertexID & 2);
      gl_Position = vec4(vUv * 2.0 - 1.0, 0, 1);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D depthTexture;
    uniform int cascadeLevel;

    in vec2 vUv;

    void main() {
      vec2 a = texture(depthTexture, vUv).rg;
      vec2 b = textureOffset(depthTexture, vUv, ivec2(1, 0)).rg;
      vec2 c = textureOffset(depthTexture, vUv, ivec2(0, 1)).rg;
      vec2 d = textureOffset(depthTexture, vUv, ivec2(1, 1)).rg;

      if (cascadeLevel == 0) {
        gl_FragColor = vec4(
          min(min(a.r, b.r), min(c.r, d.r)),
          max(max(a.r, b.r), max(c.r, d.r)),
          0,
          1
        );
      } else {
        gl_FragColor = vec4(
          min(min(a.r, b.r), min(c.r, d.r)),
          max(max(a.g, b.g), max(c.g, d.g)),
          0,
          1
        );
      }
    }
  `,
})

const hizPass = new THREE.Mesh(undefined, hizMaterial)
hizPass.geometry.setDrawRange(0, 3)
hizPass.frustumCulled = false

const rcMaterial = new THREE.ShaderMaterial({
  defines: {
    DEPTH: '' + geometries.length,
    NUM_CASCADES: '0',
  },
  uniforms: {
    resolution: { value: new THREE.Vector2() },
    resolutionPOT: { value: new THREE.Vector2() },
    probeSpacing: { value: 4 },
    cascadeLevel: { value: 0 },
    intervalLength: { value: 1.0 },
    cascadeTexture: { value: null },
    albedoTexture: { value: null },
    depthTexture: { value: null },
    normalTexture: { value: null },
    bvh: { value: new MeshBVHUniformStruct() },
    idAttribute: { value: new UIntVertexAttributeTexture() },
    normalAttribute: { value: new FloatVertexAttributeTexture() },
    uvAttribute: { value: new FloatVertexAttributeTexture() },
    map: { value: texture },
    materials: { value: materials },
    viewMatrixInverse: { value: camera.matrixWorld },
    numBounces: { value: 1 },
    doComposite: { value: false },
  },
  vertexShader: /* glsl */ `
    out vec2 vUv;

    void main() {
      vUv = vec2(gl_VertexID << 1 & 2, gl_VertexID & 2);
      gl_Position = vec4(vUv * 2.0 - 1.0, 0, 1);
    }
  `,
  fragmentShader: /* glsl */ `
    ${BVHShaderGLSL.common_functions}
    ${BVHShaderGLSL.bvh_struct_definitions}
    ${BVHShaderGLSL.bvh_ray_functions}

    struct Material {
      vec3 emissive;
      int map;
      float metalness;
      float roughness;
    };
    uniform Material[DEPTH] materials;

    uniform vec2 resolution;
    uniform vec2 resolutionPOT;
    uniform int probeSpacing;
    uniform int cascadeLevel;
    uniform float intervalLength;
    uniform sampler2D cascadeTexture;
    uniform sampler2D albedoTexture;
    uniform sampler2D depthTexture;
    uniform sampler2D normalTexture;

    uniform mat4 projectionMatrix;
    uniform mat4 viewMatrixInverse;
    uniform sampler2D normalAttribute;
    uniform sampler2D uvAttribute;
    uniform usampler2D idAttribute;
    uniform sampler2DArray map;
    uniform BVH bvh;
    uniform int numBounces;
    uniform bool doComposite;
    in vec2 vUv;
    in vec3 vPosition;
    in vec4 vClip;

    #include <common>
    #include <dithering_pars_fragment>
    #undef F_Schlick

    // Schlick 1994, "An Inexpensive BRDF Model for Physically-Based Rendering"
    // Karis 2013, "Real Shading in Unreal Engine 4"
    vec3 F_Schlick(float LoH, vec3 f0, vec3 f90) {
      float w = exp2(LoH * (-5.55473 * LoH - 6.98316));
      return mix(f0, f90, w);
    }

    // Walter 2007, "Microfacet Models for Refraction through Rough Surfaces"
    float D_GGX(float NoH, float a) {
      float a2 = a * a;
      float f = (NoH * a2 - NoH) * NoH + 1.0;
      return a2 / (PI * f * f);
    }

    // Heitz 2014, "Understanding the Masking-Shadowing Function in Microfacet-Based BRDFs"
    float V_SmithGGXCorrelated(float NoV, float NoL, float a) {
      float a2 = a * a;
      float GGXL = NoV * sqrt((-NoL * a2 + NoL) * NoL + a2);
      float GGXV = NoL * sqrt((-NoV * a2 + NoV) * NoV + a2);
      return 0.5 / (GGXV + GGXL);
    }

    // Burley 2012, "Physically-Based Shading at Disney"
    float Fd_Burley(float NoV, float NoL, float LoH, float a) {
      // Lagarde 2015, "Moving Frostbite to Physically Based Rendering"
      float energyBias = mix(0.0, 0.5, a);
      float energyFactor = mix(1.0, 1.0 / 1.51, a);

      float f90 = energyBias + 2.0 * (LoH * LoH) * a;

      float lightScatter = F_Schlick(NoL, 1.0, f90);
      float viewScatter = F_Schlick(NoV, 1.0, f90);

      return lightScatter * viewScatter * energyFactor * (1.0 / PI);
    }

    // Lagarde 2015, "Moving Frostbite to Physically Based Rendering"
    vec3 Frostbite_BRDF(vec3 V, vec3 N, vec3 L, vec3 albedo, float roughness, float metalness, vec3 F0) {
      vec3 H = normalize(V + L);

      float NoV = max(dot(N, V), 0.001);
      float NoL = max(dot(N, L), 0.0);
      float NoH = max(dot(N, H), 0.0);
      float LoH = max(dot(L, H), 0.0);

      float alpha = roughness * roughness;

      float D = D_GGX(NoH, alpha);
      float V_G = V_SmithGGXCorrelated(NoV, NoL, alpha);
      vec3 F = F_Schlick(LoH, F0, vec3(1));

      vec3 Fr = D * V_G * F;

      vec3 Fd = albedo * Fd_Burley(NoV, NoL, LoH, roughness);

      return ((1.0 - metalness) * Fd + Fr) * NoL;
    }

    // https://jcgt.org/published/0003/02/01/paper.pdf
    vec2 signNotZero(vec2 v) {
      return vec2((v.x >= 0.0) ? +1.0 : -1.0, (v.y >= 0.0) ? +1.0 : -1.0);
    }
    vec2 octEncode(vec3 n) {
      vec2 p = n.xy * (1.0 / (abs(n.x) + abs(n.y) + abs(n.z)));
      p = (n.z <= 0.0) ? ((1.0 - abs(p.yx)) * signNotZero(p)) : p;
      return p * 0.5 + 0.5;
    }
    vec3 octDecode(vec2 f) {
      f = f * 2.0 - 1.0;
      vec3 n = vec3(f.x, f.y, 1.0 - abs(f.x) - abs(f.y));
      if (n.z < 0.0) n.xy = (1.0 - abs(n.yx)) * signNotZero(n.xy);
      return normalize(n);
    }

    // https://twitter.com/SebAaltonen/status/1772577195338113454
    float linearizeDepth(float depth) {
      #ifndef USE_REVERSEDEPTHBUF
        depth = depth * 2.0 - 1.0;
      #endif
      return -projectionMatrix[3][2] / (projectionMatrix[2][2] + depth);
    }
    vec3 getViewPosition(vec2 uv, float viewZ) {
      vec2 halfTanFov = 1.0 / vec2(projectionMatrix[0][0], projectionMatrix[1][1]);
      return vec3(-halfTanFov * (uv * 2.0 - 1.0) * viewZ, viewZ);
    }
    vec3 getWorldPosition(vec2 uv, float viewZ) {
      const float depthBias = 0.98; // 0.98 | 0.9993 | 0.996
      vec3 viewPosition = getViewPosition(uv, viewZ);
      return (viewMatrixInverse * vec4(viewPosition * depthBias, 1)).xyz;
    }

    vec3 getEnvColor(vec3 rayDir) {
      return vec3(0);
      // const vec3 sunColor = vec3(0.7, 0.8, 1.0) * 100.0;
      // return sunColor * (1.0 - rayDir.y * 0.5);
    }

    struct Ray {
      vec3 origin;
      vec3 direction;
      vec2 interval;
      float minDistance;
      float maxDistance;
    };

    struct Hit {
      vec3 color;
    };

    // Modified to support min/max ray interval. Min is ignored to avoid misses with multi-bounce tracing.
    // https://github.com/gkjohnson/three-mesh-bvh/blob/master/src/gpu/glsl/bvh_ray_functions.glsl.js
    bool intersectTrianglesInterval(
      // geometry info and triangle range
      sampler2D positionAttr, usampler2D indexAttr, uint offset, uint count,

      // ray
      vec3 rayOrigin, vec3 rayDirection, vec2 rayInterval,

      // outputs
      inout float minDistance, inout uvec4 faceIndices, inout vec3 faceNormal, inout vec3 barycoord,
      inout float side, inout float dist
    ) {

      bool found = false;
      vec3 localBarycoord, localNormal;
      float localDist, localSide;
      for ( uint i = offset, l = offset + count; i < l; i ++ ) {

        uvec3 indices = uTexelFetch1D( indexAttr, i ).xyz;
        vec3 a = texelFetch1D( positionAttr, indices.x ).rgb;
        vec3 b = texelFetch1D( positionAttr, indices.y ).rgb;
        vec3 c = texelFetch1D( positionAttr, indices.z ).rgb;

        if (
          intersectsTriangle( rayOrigin, rayDirection, a, b, c, localBarycoord, localNormal, localDist, localSide )
          && localDist < minDistance
          && localDist < rayInterval.y
        ) {

          found = true;
          minDistance = localDist;

          faceIndices = uvec4( indices.xyz, i );
          faceNormal = localNormal;

          side = localSide;
          barycoord = localBarycoord;
          dist = localDist;

        }

      }

      return found;

    }
    // use a macro to hide the fact that we need to expand the struct into separate fields
    #define\
      bvhIntersectFirstHitInterval(\
        bvh,\
        rayOrigin, rayDirection, rayInterval, faceIndices, faceNormal, barycoord, side, dist\
      )\
      _bvhIntersectFirstHitInterval(\
        bvh.position, bvh.index, bvh.bvhBounds, bvh.bvhContents,\
        rayOrigin, rayDirection, rayInterval, faceIndices, faceNormal, barycoord, side, dist\
      )
    bool _bvhIntersectFirstHitInterval(
      // bvh info
      sampler2D bvh_position, usampler2D bvh_index, sampler2D bvh_bvhBounds, usampler2D bvh_bvhContents,

      // ray
      vec3 rayOrigin, vec3 rayDirection, vec2 rayInterval,

      // output variables split into separate variables due to output precision
      inout uvec4 faceIndices, inout vec3 faceNormal, inout vec3 barycoord,
      inout float side, inout float dist
    ) {

      // stack needs to be twice as long as the deepest tree we expect because
      // we push both the left and right child onto the stack every traversal
      int ptr = 0;
      uint stack[ BVH_STACK_DEPTH ];
      stack[ 0 ] = 0u;

      float triangleDistance = INFINITY;
      bool found = false;
      while ( ptr > - 1 && ptr < BVH_STACK_DEPTH ) {

        uint currNodeIndex = stack[ ptr ];
        ptr --;

        // check if we intersect the current bounds
        float boundsHitDistance;
        if (
          ! intersectsBVHNodeBounds( rayOrigin, rayDirection, bvh_bvhBounds, currNodeIndex, boundsHitDistance )
          || boundsHitDistance > triangleDistance
          || boundsHitDistance > rayInterval.y
        ) {

          continue;

        }

        uvec2 boundsInfo = uTexelFetch1D( bvh_bvhContents, currNodeIndex ).xy;
        bool isLeaf = bool( boundsInfo.x & 0xffff0000u );

        if ( isLeaf ) {

          uint count = boundsInfo.x & 0x0000ffffu;
          uint offset = boundsInfo.y;

          found = intersectTrianglesInterval(
            bvh_position, bvh_index, offset, count,
            rayOrigin, rayDirection, rayInterval, triangleDistance,
            faceIndices, faceNormal, barycoord, side, dist
          ) || found;

        } else {

          uint leftIndex = currNodeIndex + 1u;
          uint splitAxis = boundsInfo.x & 0x0000ffffu;
          uint rightIndex = boundsInfo.y;

          bool leftToRight = rayDirection[ splitAxis ] >= 0.0;
          uint c1 = leftToRight ? leftIndex : rightIndex;
          uint c2 = leftToRight ? rightIndex : leftIndex;

          // set c2 in the stack so we traverse it later. We need to keep track of a pointer in
          // the stack while we traverse. The second pointer added is the one that will be
          // traversed first
          ptr ++;
          stack[ ptr ] = c2;

          ptr ++;
          stack[ ptr ] = c1;

        }

      }

      return found;

    }

    bool traceScene(inout Ray ray, out Hit hit) {
      vec3 throughput = vec3(1);
      bool hitAnything = false;

      vec3 probePosition = ray.origin;

      for (int bounce = 0; bounce < 4; bounce++) {
        vec3 rayPosition = ray.origin + ray.direction * ray.minDistance;

        uvec4 faceIndices = uvec4(0u);
        vec3 faceNormal = vec3(0);
        vec3 barycoord = vec3(0);
        float side = 1.0;
        float dist = 0.0;

        vec2 rayInterval = bounce == 0 ? vec2(ray.minDistance, ray.maxDistance) : vec2(0, INFINITY);
        bool isHit = bvhIntersectFirstHitInterval(bvh, rayPosition, ray.direction, rayInterval, faceIndices, faceNormal, barycoord, side, dist);
        if (dist > ray.maxDistance) break;

        // On miss, evaluate environment light
        if (!isHit) {
          hit.color += throughput * getEnvColor(ray.direction);
          break;
        }

        uint id = uTexelFetch1D(idAttribute, faceIndices.x).r;
        Material material = materials[id];
        hitAnything = true;

        // Accumulate emission
        hit.color += throughput * material.emissive;

        // Skip material evaluation if single bounce (direct lighting)
        if (numBounces == 1) break;

        // Terminate early if hitting a light to avoid multiple light hits
        if (dot(material.emissive, material.emissive) > 0.0) break;

        // vec3 normal = normalize(faceNormal * side);
        vec3 normal = textureSampleBarycoord(normalAttribute, barycoord, faceIndices.xyz).xyz;

        // Evaluate BRDF for bounce lighting
        if (bounce > 0 && material.map != -1) {
          vec2 uv = textureSampleBarycoord(uvAttribute, barycoord, faceIndices.xyz).xy;
          vec3 albedo = texture(map, vec3(uv, material.map)).rgb;

          const float ior = 1.5; // TODO: store ior/anisotropy
          const float dielectricF0 = pow(ior - 1.0, 2.0) / pow(ior + 1.0, 2.0);
          vec3 F0 = mix(vec3(dielectricF0), albedo, material.metalness);

          vec3 N = normal;
          vec3 V = -ray.direction;
          vec3 L = normalize(probePosition - ray.origin);

          throughput *= Frostbite_BRDF(V, N, L, albedo, material.roughness, material.metalness, F0);
        }

        // Reflect next ray from hit normal
        vec3 hitPoint = ray.origin + ray.direction * dist;
        ray.origin = hitPoint + normal * 0.001;
        ray.direction = reflect(ray.direction, normal);
        ray.minDistance = 0.001;
      }

      return hitAnything;
    }

    #define projectionViewMatrix (projectionMatrix * inverse(viewMatrixInverse))
    ${raymarch}

    bool traceSceneScreenspace(inout Ray ray, out Hit hit) {
      DepthRayMarch raymarch = depth_ray_march_new_from_depth(resolutionPOT);
      raymarch.ray_start_cs = position_world_to_ndc(ray.origin + ray.direction * ray.minDistance);
      raymarch.ray_end_cs = position_world_to_ndc(ray.origin + ray.direction * ray.maxDistance);
      raymarch.linear_steps = 16u;
      raymarch.bisection_steps = 4u;
      raymarch.use_secant = true;
      raymarch.depth_thickness_linear_z = intervalLength;
      raymarch.jitter = 1.0;
      raymarch.march_behind_surfaces = true;
      raymarch.use_sloppy_march = true;

      DepthRayMarchResult raymarch_result = depth_ray_march_march(raymarch);
      if (raymarch_result.hit) {
        vec4 packedAlbedo = texture(albedoTexture, raymarch_result.hit_uv);
        vec4 packedNormal = texture(normalTexture, raymarch_result.hit_uv);

        // TODO: multi-bounce
        bool isEmissive = dot(packedNormal.rg, packedNormal.rg) < 1e-7;
        if (isEmissive) hit.color = packedAlbedo.rgb;
      }

      return raymarch_result.hit;
    }

    // https://www.shadertoy.com/view/4XXSWS
    // Project a point onto a line and return the parametric distance
    float projectLinePerpendicular(vec3 lineStart, vec3 lineEnd, vec3 point) {
      vec3 line = lineEnd - lineStart;
      float lineLength2 = dot(line, line);

      return saturate(dot(point - lineStart, line) / lineLength2);
    }

    // Calculate 3D-aware bilinear ratios using iterative approach
    vec2 getBilinear3dRatioIter(vec3 srcPoints[4], vec3 dstPoint, vec2 initRatio, int iterCount) {
      vec2 ratio = initRatio;

      for (int i = 0; i < iterCount; i++) {
        // Interpolate along Y and find X ratio
        vec3 mixedY1 = mix(srcPoints[0], srcPoints[2], ratio.y);
        vec3 mixedY2 = mix(srcPoints[1], srcPoints[3], ratio.y);
        ratio.x = projectLinePerpendicular(mixedY1, mixedY2, dstPoint);

        // Interpolate along X and find Y ratio
        vec3 mixedX1 = mix(srcPoints[0], srcPoints[1], ratio.x);
        vec3 mixedX2 = mix(srcPoints[2], srcPoints[3], ratio.x);
        ratio.y = projectLinePerpendicular(mixedX1, mixedX2, dstPoint);
      }

      return ratio;
    }

    vec2 getIntervalScale(const int cascadeLevel) {
      const float ANGULAR_FACTOR = 4.0;
      if (cascadeLevel == 0) return vec2(0.0, ANGULAR_FACTOR);
      float start = pow(ANGULAR_FACTOR, float(cascadeLevel));
      return vec2(start, start * ANGULAR_FACTOR);
    }

    vec2 getIntervalRange(const int cascadeLevel) {
      // PI4 is the surface area of a unit sphere
      const float maxSolidAngle = 0.005;
      const float raysPerDim0 = 4.0;
      const float baseIntervalLength = maxSolidAngle * (raysPerDim0 * raysPerDim0) / (PI * 4.0);
      return intervalLength * baseIntervalLength * getIntervalScale(cascadeLevel);
    }

    vec4 getBilinearWeights(vec2 ratio) {
      return vec4(
        (1.0 - ratio.x) * (1.0 - ratio.y),
        ratio.x * (1.0 - ratio.y),
        (1.0 - ratio.x) * ratio.y,
        ratio.x * ratio.y
      );
    }

    void getBilinearSamples(vec2 baseCoord, out vec4 weights, out ivec2 baseIndex) {
      vec2 ratio = fract(baseCoord);
      weights = getBilinearWeights(ratio);
      baseIndex = ivec2(floor(baseCoord));
    }

    ivec2 getBilinearOffset(int offsetIndex) {
      const ivec2 offsets[4] = ivec2[](ivec2(0, 0), ivec2(1, 0), ivec2(0, 1), ivec2(1, 1));
      return offsets[offsetIndex];
    }

    // Computes cosine weight by taking the average of NoL over the probe hemisphere
    float computeCosineWeight(ivec2 dirXY, vec3 normal, int probeTileSize) {
      float cosTheta = 0.0;

      for (int i = 0; i < 4; i++) {
        float x = 0.25 + 0.5 * float(i % 2);
        float y = 0.25 + 0.5 * float(i / 2);
        vec2 intervalUV = (vec2(dirXY) + vec2(x, y)) / float(probeTileSize);
        vec3 intervalDir = octDecode(intervalUV);
        cosTheta += max(0.0, dot(normal, intervalDir)) * 0.25;
      }

      return cosTheta;
    }

    void trace() {
      // Probe parameters for cascade N
      ivec2 pixel = ivec2(gl_FragCoord.xy);
      int tileSize = probeSpacing * (1 << cascadeLevel);
      int raysPerDim = (1 << (cascadeLevel + 2));
      ivec2 probeGridSize = (ivec2(resolutionPOT) + tileSize - 1) / tileSize;

      // Interval parameters for current pixel
      vec2 probeUV = (vec2(pixel % probeGridSize) + 0.5) / vec2(probeGridSize);
      float probeDepth = linearizeDepth(textureLod(depthTexture, probeUV, float(cascadeLevel)).r);
      vec3 worldPos = getWorldPosition(probeUV, probeDepth);

      vec2 rayUV = (vec2(pixel / probeGridSize) + 0.5) / float(raysPerDim);
      vec3 rayDir = octDecode(rayUV);

      vec2 intervalRange = getIntervalRange(cascadeLevel);

      // Cast radiance interval
      Ray ray;
      ray.origin = worldPos;
      ray.direction = rayDir;
      ray.minDistance = intervalRange.x;
      ray.maxDistance = intervalRange.y;

      Hit hit;
      bool isHit = traceScene(ray, hit);
      // bool isHit = traceSceneScreenspace(ray, hit);

      // Sample cascade N radiance
      vec3 radiance = vec3(0, 0, 0);

      // Use raytraced color on hit; no need to merge
      if (isHit) {
        radiance = hit.color;
      }
      // On miss, evaluate sky color (black if not present)
      else if (cascadeLevel == NUM_CASCADES - 1) {
        radiance = getEnvColor(rayDir);
      }
      // Otherwise, merge cascade N+1 -> cascade N radiance
      else {
        // Cascade N+1 parameters
        int upperTileSize = probeSpacing * (1 << (cascadeLevel + 1));
        ivec2 upperProbeGridSize = (ivec2(resolutionPOT) + upperTileSize - 1) / upperTileSize;

        // Bilinear direction samples
        vec2 dirCoord = rayUV * float(raysPerDim);
        vec4 dirWeights;
        ivec2 dirBase;
        getBilinearSamples(dirCoord, dirWeights, dirBase);

        // Bilinear3D probe samples
        vec2 upperProbeCoord = probeUV * vec2(upperProbeGridSize) - 0.5;
        ivec2 upperProbeBase = ivec2(floor(upperProbeCoord));
        vec2 upperProbeFrac = fract(upperProbeCoord);

        ivec2 probeCoords[4];
        vec3 probeWorldPos[4];

        for (int probeIdx = 0; probeIdx < 4; probeIdx++) {
          probeCoords[probeIdx] = clamp(upperProbeBase + getBilinearOffset(probeIdx), ivec2(0), ivec2(upperProbeGridSize - 1));
          vec2 probeUV = (vec2(probeCoords[probeIdx]) + 0.5) / vec2(upperProbeGridSize);
          float probeDepth = linearizeDepth(textureLod(depthTexture, probeUV, float(cascadeLevel + 1)).r);
          probeWorldPos[probeIdx] = getWorldPosition(probeUV, probeDepth);
        }

        vec2 ratio3d = getBilinear3dRatioIter(probeWorldPos, worldPos, upperProbeFrac, 4);
        vec4 bilinearWeights3d = getBilinearWeights(ratio3d);

        // Merge 4 probes from cascade N+1
        for (int probeIdx = 0; probeIdx < 4; probeIdx++) {
          float probeWeight = bilinearWeights3d[probeIdx];
          if (probeWeight <= 0.0001) continue;

          for (int dirIdx = 0; dirIdx < 4; dirIdx++) {
            ivec2 upperRayIndex = dirBase * 2 + getBilinearOffset(dirIdx);
            ivec2 sampleTexel = upperRayIndex * upperProbeGridSize + probeCoords[probeIdx];
            vec2 sampleUV = (vec2(sampleTexel) + 0.5) / resolutionPOT;
            vec3 smpl = texture(cascadeTexture, sampleUV).rgb;
            radiance += smpl * dirWeights[dirIdx] * probeWeight;
          }
        }
      }

      gl_FragColor = vec4(radiance, 1);
    }

    void composite() {
      vec2 offset = floor((resolutionPOT - resolution) * 0.5);
      ivec2 texel = ivec2(gl_FragCoord.xy + offset);
      vec2 uv = (vec2(texel) + 0.5) / resolutionPOT;

      vec4 packedAlbedo = texture(albedoTexture, uv);
      vec4 packedNormal = texture(normalTexture, uv);

      bool isEmissive = dot(packedNormal.rg, packedNormal.rg) < 1e-7;
      vec3 albedo = packedAlbedo.rgb;
      vec3 normal = normalize((viewMatrixInverse * vec4(octDecode(packedNormal.rg), 0)).xyz);
      float metalness = isEmissive ? 0.0 : packedNormal.b;
      float roughness = isEmissive ? 1.0 : packedNormal.a;

      #ifdef USE_REVERSEDEPTHBUF
        const float BACKGROUND_DEPTH = 0.0;
      #else
        const float BACKGROUND_DEPTH = 1.0;
      #endif

      float currentDepth = textureLod(depthTexture, uv, 0.0).r;
      if (currentDepth == BACKGROUND_DEPTH) {
        discard;
        return;
      }
      currentDepth = linearizeDepth(currentDepth);

      // Bilinear samples
      vec2 probeGridSize = resolutionPOT * 0.25;
      vec2 probeCoord = uv * probeGridSize - 0.5;
      ivec2 probeBase = ivec2(floor(probeCoord));
      vec4 bilinearWeights;
      getBilinearSamples(probeCoord, bilinearWeights, probeBase);

      // BRDF params
      const float ior = 1.5; // TODO: pack ior/anisotropy in gbuffer
      const float dielectricF0 = pow(ior - 1.0, 2.0) / pow(ior + 1.0, 2.0);
      vec3 F0 = mix(vec3(dielectricF0), albedo, metalness);

      vec3 N = normal;
      vec3 V = normalize(viewMatrixInverse[3].xyz - getWorldPosition(uv, currentDepth));

      // Gather probe radiance
      vec3 radiance = vec3(0);

      for (int probeIdx = 0; probeIdx < 4; probeIdx++) {
        ivec2 probeBaseCoord = clamp(ivec2(probeBase) + getBilinearOffset(probeIdx), ivec2(0), ivec2(probeGridSize) - 1);

        vec3 probeRadiance = vec3(0);
        float cosineWeight = 0.0;

        const int probeTileSize = 4;
        for (int directionIndex = 0; directionIndex < (probeTileSize * probeTileSize); directionIndex++) {
          // Sample probe contribution
          ivec2 dirXY = ivec2(directionIndex % probeTileSize, directionIndex / probeTileSize);
          vec2 dirUV = (vec2(dirXY) + 0.5) / float(probeTileSize);
          ivec2 sampleCoord = dirXY * ivec2(probeGridSize) + probeBaseCoord;
          vec2 sampleUV = (vec2(sampleCoord) + 0.5) / vec2(probeGridSize * float(probeTileSize));
          vec3 sampleColor = isEmissive ? albedo : texture(cascadeTexture, sampleUV).rgb;

          // Evaluate BRDF in probe direction
          vec3 L = octDecode(dirUV);

          probeRadiance += Frostbite_BRDF(V, N, L, albedo, roughness, metalness, F0) * sampleColor;

          // TODO: octrahedral rays are not equal area and create bias in some directions (e.g., Cornell Box)
          // float cosTheta = computeCosineWeight(dirXY, normal, probeTileSize);
          float cosTheta = max(dot(N, L), 0.0);
          cosineWeight += cosTheta;
        }

        radiance += (probeRadiance) * bilinearWeights[probeIdx];
      }

      gl_FragColor = vec4(radiance, 1);
      #include <colorspace_fragment>
      #include <tonemapping_fragment>
      #include <dithering_fragment>
    }

    void main() {
      if (doComposite) composite();
      else trace();
    }
  `,
  dithering: true,
})

const rcPass = new THREE.Mesh(undefined, rcMaterial)
rcPass.geometry.setDrawRange(0, 3)
rcPass.frustumCulled = false

const mergedGeometry = mergeGeometries(geometries)
const bvh = new MeshBVH(mergedGeometry, { maxLeafTris: 1, strategy: SAH })
rcMaterial.uniforms.bvh.value.updateFrom(bvh)
rcMaterial.uniforms.normalAttribute.value.updateFrom(mergedGeometry.attributes.normal)
rcMaterial.uniforms.uvAttribute.value.updateFrom(mergedGeometry.attributes.uv)
rcMaterial.uniforms.idAttribute.value.updateFrom(mergedGeometry.attributes.id)

const gBufferTarget = new THREE.WebGLRenderTarget(0, 0, { count: 2, type: THREE.HalfFloatType })
gBufferTarget.textures[0].type = THREE.FloatType
gBufferTarget.textures[0].format = 'RGB'
gBufferTarget.textures[0].internalFormat = 'R11F_G11F_B10F'
gBufferTarget.textures[1].type = THREE.UnsignedByteType
gBufferTarget.textures[1].format = 'RGBA'
gBufferTarget.textures[1].internalFormat = null
gBufferTarget.depthTexture = new THREE.DepthTexture(0, 0)
gBufferTarget.depthTexture.type = THREE.FloatType

let NUM_CASCADES = 0
const cascadeTargets = [new THREE.WebGLRenderTarget(), new THREE.WebGLRenderTarget()]

const hizTarget = new THREE.WebGLRenderTarget()
hizTarget.texture.type = THREE.FloatType
hizTarget.texture.format = THREE.RGFormat
hizTarget.texture.minFilter = THREE.NearestMipMapNearestFilter
hizTarget.texture.magFilter = THREE.NearestFilter
hizTarget.texture.generateMipmaps = true

/** @type WebGL2RenderingContext */
const gl = renderer.getContext()
/** @type WebGLTexture */
let hizTexture = null
/** @type WebGLFramebuffer */
let hizFramebuffer = null

onresize = () => {
  const dpr = Math.min(2, Math.max(1, devicePixelRatio))
  // const dpr = 1

  renderer.setSize(innerWidth, innerHeight)
  renderer.setPixelRatio(dpr)
  renderer.getDrawingBufferSize(rcMaterial.uniforms.resolution.value)

  // Use POT for internal resolution for ANGLE/D3Dx
  // https://bugs.chromium.org/p/chromium/issues/detail?id=1383129
  const width = Math.floor(dpr * Math.pow(2, Math.ceil(Math.log2(innerWidth))))
  const height = Math.floor(dpr * Math.pow(2, Math.ceil(Math.log2(innerHeight))))

  rcMaterial.uniforms.resolutionPOT.value.set(width, height)
  hizTarget.setSize(width, height)
  gBufferTarget.setSize(width, height)
  camera.aspect = width / height
  camera.updateProjectionMatrix()

  NUM_CASCADES = Math.ceil(Math.log(Math.max(width, height), 4))
  for (const cascadeTarget of cascadeTargets) {
    cascadeTarget.texture.format = 'RGB'
    cascadeTarget.texture.type = THREE.FloatType
    cascadeTarget.texture.internalFormat = 'R11F_G11F_B10F'
    cascadeTarget.setSize(width, height)
  }
  rcMaterial.defines.NUM_CASCADES = '' + NUM_CASCADES
  rcMaterial.dispose()

  // if (hizTexture) gl.deleteTexture(hizTexture)
  // hizTexture = gl.createTexture()
  // gl.bindTexture(gl.TEXTURE_2D, hizTexture)
  // gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  // gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  // gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST_MIPMAP_NEAREST)
  // gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
  // gl.texStorage2D(gl.TEXTURE_2D, NUM_CASCADES, gl.RG32F, width, height)

  // if (hizFramebuffer) gl.deleteFramebuffer(hizFramebuffer)
  // hizFramebuffer = gl.createFramebuffer()
  // gl.bindFramebuffer(gl.FRAMEBUFFER, hizFramebuffer)
  // gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, hizTexture, 0)
  // gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  // renderer.properties.get(hizTarget.texture).__webglTexture = hizTexture
  // renderer.properties.get(hizTarget).__hasExternalTextures = true
  // renderer.properties.get(hizTarget).__autoAllocateDepthBuffer = false
  // renderer.properties.get(hizTarget).__webglFramebuffer = hizFramebuffer
  // renderer.properties.get(hizTarget).__useDefaultFramebuffer = false
}
onresize()

renderer.setAnimationLoop(() => {
  renderer.setRenderTarget(gBufferTarget)
  renderer.render(scene, camera)

  // Copy initial depth
  // renderer.setRenderTarget(hizTarget)
  // hizMaterial.uniforms.depthTexture.value = gBufferTarget.depthTexture
  // hizMaterial.uniforms.cascadeLevel.value = 0
  // renderer.render(hizPass, camera)

  // Build Hi-Z
  // hizMaterial.uniforms.depthTexture.value = hizTarget.texture
  // for (let cascadeLevel = 1; cascadeLevel < NUM_CASCADES - 1; cascadeLevel++) {
  //   gl.bindTexture(gl.TEXTURE_2D, hizTexture)
  //   gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_BASE_LEVEL, cascadeLevel - 1)
  //   gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, cascadeLevel - 1)
  //   gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, hizTexture, cascadeLevel)

  //   // Downsample previous level
  //   renderer.setViewport(0, 0, hizTarget.width >> cascadeLevel, hizTarget.height >> cascadeLevel)
  //   hizMaterial.uniforms.cascadeLevel.value = cascadeLevel
  //   renderer.render(hizPass, camera)
  // }
  // renderer.setViewport(0, 0, hizTarget.width, hizTarget.height)

  // gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, hizTexture, 0)
  // gl.bindTexture(gl.TEXTURE_2D, hizTexture)
  // gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_BASE_LEVEL, 0)
  // gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, NUM_CASCADES)

  rcMaterial.uniforms.doComposite.value = false
  rcMaterial.uniforms.albedoTexture.value = gBufferTarget.textures[0]
  rcMaterial.uniforms.normalTexture.value = gBufferTarget.textures[1]
  rcMaterial.uniforms.depthTexture.value = gBufferTarget.depthTexture // TODO: use Hi-Z min/max
  for (let i = NUM_CASCADES - 1; i >= 0; i--) {
    const [read, write] = cascadeTargets.reverse()
    renderer.setRenderTarget(write)
    rcMaterial.uniforms.cascadeTexture.value = read.texture
    rcMaterial.uniforms.cascadeLevel.value = i
    renderer.render(rcPass, camera)
  }
  rcMaterial.uniforms.cascadeTexture.value = cascadeTargets[1].texture

  renderer.setRenderTarget(null)
  rcMaterial.uniforms.doComposite.value = true
  renderer.render(rcPass, camera)
})
