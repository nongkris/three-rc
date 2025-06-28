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
document.body.appendChild(renderer.domElement)

THREE.Texture.DEFAULT_ANISOTROPY = renderer.capabilities.getMaxAnisotropy()

const camera = new THREE.PerspectiveCamera(75)
camera.position.set(2.590382625413774, 2.1460474077233154, 0.49880073071214004)

const controls = new OrbitControls(camera, renderer.domElement)
controls.target.set(-0.322375941979306, 1.1868805489553553, 0.1008855825719789)
controls.update()

const gltfLoader = new GLTFLoader()
const dracoLoader = new DRACOLoader()
dracoLoader.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.5/')
gltfLoader.setDRACOLoader(dracoLoader)

const gltf = await gltfLoader.loadAsync('sponza.glb')

// const gltf = await gltfLoader.loadAsync('box.glb')
// camera.copy(gltf.cameras[0])
// controls.target.set(-2.7800006826243853, 2.743999749127308, -2.796000127044043)
// camera.position.z *= 1.2
// gltf.scene.children[5].material.color.set(0xffffff)
// gltf.scene.children[5].material.emissiveIntensity *= Math.PI

// gltf.scene.children[7].visible = false
// gltf.scene.children[8].visible = false

const cube = new THREE.Mesh(
  new THREE.BoxGeometry(),
  new THREE.MeshStandardMaterial({ emissive: new THREE.Color(0xffffff), emissiveIntensity: 1 }),
)
cube.position.y = 0.5
// gltf.scene.add(cube)

const _defaultEmissive = new THREE.Color(0x000000)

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

const layerSize = width * height * 4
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

let geometryId = 0
let mapIndex = 0

const geometries = []
const materials = []
gltf.scene.updateMatrixWorld()
gltf.scene.traverse((node) => {
  if (node.isMesh && node.visible) {
    const geometry = node.geometry.clone()
    geometry.setAttribute('id', new THREE.BufferAttribute(new Uint32Array(geometry.index.count).fill(geometryId++), 1))
    geometry.applyMatrix4(node.matrixWorld)
    geometries.push(geometry)

    const isEmissive =
      node.material.emissive.r > 0 &&
      node.material.emissive.g > 0 &&
      node.material.emissive.b > 0 &&
      node.material.emissiveIntensity > 0

    materials.push({
      emissive: new THREE.Color(node.material.emissive).multiplyScalar(node.material.emissiveIntensity),
      map: node.material.map ? mapIndex++ : -1,
    })

    node.material = new THREE.ShaderMaterial({
      defines: {
        USE_MAP: node.material.map !== null ? '1' : '0',
        USE_NORMAL_MAP: node.material.normalMap !== null ? '1' : '0',
        USE_ROUGHNESS_MAP: node.material.roughnessMap !== null ? '1' : '0',
        USE_METALNESS_MAP: node.material.metalnessMap !== null ? '1' : '0',
      },
      uniforms: {
        isEmissive: { value: isEmissive },
        color: { value: node.material.color },
        opacity: { value: node.material.opacity },
        alphaTest: { value: node.material.alphaTest },
        map: { value: node.material.map },
        normalMap: { value: node.material.normalMap },
        roughnessMap: { value: node.material.roughnessMap },
        metalnessMap: { value: node.material.metalnessMap },
        viewMatrixInverse: { value: camera.matrixWorld },
        roughness: { value: node.material.roughness },
        metalness: { value: node.material.metalness },
        anisotropy: { value: node.material.anisotropy ?? 0 },
        ior: { value: node.material.ior ?? 1.5 }, // f0 0.04
      },
      vertexShader: /* glsl */ `
        in vec4 tangent;
        out vec2 vUv;
        out vec3 vNormal;
        out vec3 vTangent;
        out vec3 vBitangent;

        void main() {
          vUv = uv;
          vNormal = normalize(normalMatrix * normal);
          vTangent = normalize((modelViewMatrix * vec4(tangent.xyz, 0)).xyz);
          vBitangent = normalize(cross(vNormal, vTangent) * tangent.w);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform bool isEmissive;
        uniform vec3 color;
        uniform float opacity;
        uniform float alphaTest;
        uniform sampler2D map;
        uniform sampler2D normalMap;
        uniform sampler2D roughnessMap;
        uniform sampler2D metalnessMap;
        uniform mat4 viewMatrixInverse;
        uniform float roughness;
        uniform float metalness;
        uniform float anisotropy;
        uniform float ior;

        in vec2 vUv;
        in vec3 vNormal;
        in vec3 vTangent;
        in vec3 vBitangent;
        layout(location = 1) out vec4 gNormal;
        layout(location = 2) out vec4 gParams;

        void main() {
          vec4 diffuse = vec4(color, opacity);
          #if USE_MAP
            diffuse *= texture(map, vUv);

            #ifdef ALPHA_TO_COVERAGE
              diffuse.a = smoothstep(alphaTest, alphaTest + fwidth(diffuse.a), diffuse.a);
              if (diffuse.a == 0.0) discard;
            #else
              if (diffuse.a < alphaTest) discard;
            #endif
          #endif

          vec3 normal = normalize(vNormal);
          #if USE_NORMAL_MAP
            mat3 TBN = mat3(normalize(vTangent), normalize(vBitangent), normal);
            normal = texture(normalMap, vUv).rgb * 2.0 - 1.0;
            normal = normalize(TBN * normal);
          #endif
          normal *= gl_FrontFacing ? 1.0 : - 1.0;
          normal = (viewMatrixInverse * vec4(normal, 0)).xyz;

          gl_FragColor = diffuse;
          gNormal = vec4(normal * 0.5 + 0.5, isEmissive ? 1 : 0);
          gParams = vec4(roughness, metalness, anisotropy, ior);

          #if USE_ROUGHNESS_MAP
            gParams.r *= texture(roughnessMap, vUv).g;
          #endif
          #if USE_METALNESS_MAP
            gParams.b *= texture(metalnessMap, vUv).b;
          #endif
        }
      `,
      alphaToCoverage: node.material.alphaTest > 0,
      transparent: node.material.opacity < 1,
      depthWrite: node.material.opacity >= 1,
      side: THREE.DoubleSide,
    })
  }
})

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

const resolution = new THREE.Vector2()

const rtMaterial = new THREE.ShaderMaterial({
  defines: {
    DEPTH: '' + geometries.length,
    NUM_CASCADES: '0',
  },
  uniforms: {
    resolution: { value: resolution },
    probeSpacing: { value: 4 },
    cascadeLevel: { value: 0 },
    intervalLength: { value: 1.0 },
    cascadeTexture: { value: null },
    depthTexture: { value: null },
    bvh: { value: new MeshBVHUniformStruct() },
    idAttribute: { value: new UIntVertexAttributeTexture() },
    normalAttribute: { value: new FloatVertexAttributeTexture() },
    uvAttribute: { value: new FloatVertexAttributeTexture() },
    map: { value: texture },
    materials: { value: materials },
    viewMatrixInverse: { value: camera.matrixWorld },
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
    };
    uniform Material[DEPTH] materials;

    uniform vec2 resolution;
    uniform int probeSpacing;
    uniform int cascadeLevel;
    uniform float intervalLength;
    uniform sampler2D cascadeTexture;
    uniform sampler2D depthTexture;

    uniform mat4 projectionMatrix;
    uniform mat4 viewMatrixInverse;
    uniform sampler2D normalAttribute;
    uniform sampler2D uvAttribute;
    uniform usampler2D idAttribute;
    uniform sampler2DArray map;
    uniform BVH bvh;
    in vec2 vUv;
    in vec3 vPosition;
    in vec4 vClip;

    vec3 getEnvColor(vec3 rayDir) {
      const vec3 sunColor = vec3(0.7, 0.8, 1.0) * acos(-1.0) * 4.0;
      return sunColor * (1.0 - rayDir.y * 0.5);
    }

    struct Ray {
      vec3 origin;
      vec3 direction;
      float minDistance;
      float maxDistance;
    };

    struct Hit {
      vec4 color;
    };

    bool traceScene(const Ray initialRay, out Hit hit) {
      Ray ray = initialRay;
      vec3 accumulatedColor = vec3(0);
      vec3 throughput = vec3(1);
      bool hitAnything = false;

      const int NUM_BOUNCES = 1;
      for (int bounce = 0; bounce < NUM_BOUNCES; bounce++) {
        vec3 rayPosition = ray.origin + ray.direction * ray.minDistance;

        uvec4 faceIndices = uvec4(0u);
        vec3 faceNormal = vec3(0);
        vec3 barycoord = vec3(0);
        float side = 1.0;
        float dist = 0.0;

        bool isHit = bvhIntersectFirstHit(bvh, rayPosition, ray.direction, faceIndices, faceNormal, barycoord, side, dist);
        if (dist > ray.maxDistance) break;

        // On miss, evaluate environment light
        if (!isHit) {
          accumulatedColor += throughput * getEnvColor(ray.direction);
          break;
        }

        uint id = uTexelFetch1D(idAttribute, faceIndices.x).r;
        Material material = materials[id];
        hitAnything = true;

        // Accumulate emission
        accumulatedColor += throughput * material.emissive;

        // Skip material evaluation if single bounce (direct lighting)
        if (NUM_BOUNCES == 1) break;

        // Terminate early if hitting a light to avoid multiple light hits
        if (dot(material.emissive, material.emissive) > 0.0) break;

        // Evaluate material for bounce lighting
        if (material.map != -1) {
          vec2 uv = textureSampleBarycoord(uvAttribute, barycoord, faceIndices.xyz).xy;
          vec4 diffuse = texture(map, vec3(uv, material.map));
          throughput *= diffuse.rgb * diffuse.a;
        }

        // Reflect next ray from hit normal
        vec3 hitPoint = ray.origin + ray.direction * dist;
        // vec3 normal = normalize(faceNormal * side);
        vec3 normal = textureSampleBarycoord(normalAttribute, barycoord, faceIndices.xyz).xyz;
        ray.origin = hitPoint + normal * 0.001;
        ray.direction = reflect(ray.direction, normal);
        ray.minDistance = 0.001;
      }

      hit.color = vec4(accumulatedColor, 1);

      return hitAnything;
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

    // https://www.shadertoy.com/view/4XXSWS
    // Project a point onto a line and return the parametric distance
    #define saturate(a) clamp(a, 0.0, 1.0)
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

    const float PI = acos(-1.0);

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

    void main() {
      // Probe parameters for cascade N
      ivec2 pixel = ivec2(gl_FragCoord.xy);
      int tileSize = probeSpacing * (1 << cascadeLevel);
      int raysPerDim = (1 << (cascadeLevel + 2));
      ivec2 probeGridSize = (ivec2(resolution) + tileSize - 1) / tileSize;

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

      // Sample cascade N radiance
      vec4 radiance = vec4(0, 0, 0, 1);
      if (isHit) {
        radiance = hit.color;
      } else if (cascadeLevel == NUM_CASCADES - 1) {
        radiance = vec4(getEnvColor(rayDir), 1);
      }

      // Merge cascade N+1 -> cascade N
      if (cascadeLevel < NUM_CASCADES - 1) {
        // Cascade N+1 parameters
        int upperTileSize = probeSpacing * (1 << (cascadeLevel + 1));
        ivec2 upperProbeGridSize = (ivec2(resolution) + upperTileSize - 1) / upperTileSize;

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
        vec4 upperRadiance = vec4(0);
        for (int probeIdx = 0; probeIdx < 4; probeIdx++) {
          float probeWeight = bilinearWeights3d[probeIdx];
          if (probeWeight <= 0.0001) continue;

          for (int dirIdx = 0; dirIdx < 4; dirIdx++) {
            ivec2 upperRayIndex = dirBase * 2 + getBilinearOffset(dirIdx);
            ivec2 sampleTexel = upperRayIndex * upperProbeGridSize + probeCoords[probeIdx];
            vec2 sampleUV = (vec2(sampleTexel) + 0.5) / resolution;
            vec4 smpl = texture(cascadeTexture, sampleUV);
            upperRadiance += smpl * dirWeights[dirIdx] * probeWeight;
          }
        }

        // Carry over occlusion on hit or full radiance on miss
        if (isHit) {
          radiance.a *= upperRadiance.a;
        } else {
          radiance = upperRadiance;
        }
      }

      gl_FragColor = radiance;
    }
  `,
})

const rtPass = new THREE.Mesh(undefined, rtMaterial)
rtPass.geometry.setDrawRange(0, 3)
rtPass.frustumCulled = false

const mergedGeometry = mergeGeometries(geometries)
const bvh = new MeshBVH(mergedGeometry, { maxLeafTris: 1, strategy: SAH })
rtMaterial.uniforms.bvh.value.updateFrom(bvh)
rtMaterial.uniforms.normalAttribute.value.updateFrom(mergedGeometry.attributes.normal)
rtMaterial.uniforms.uvAttribute.value.updateFrom(mergedGeometry.attributes.uv)
rtMaterial.uniforms.idAttribute.value.updateFrom(mergedGeometry.attributes.id)

const gatherMaterial = new THREE.ShaderMaterial({
  uniforms: {
    radianceTexture: { value: null },
    albedoTexture: { value: null },
    depthTexture: { value: null },
    normalTexture: { value: null },
    paramsTexture: { value: null },
    resolution: { value: resolution },
    viewMatrixInverse: { value: camera.matrixWorld },
  },
  vertexShader: /* glsl */ `
    out vec2 vUv;

    void main() {
      vUv = vec2(gl_VertexID << 1 & 2, gl_VertexID & 2);
      gl_Position = vec4(vUv * 2.0 - 1.0, 0, 1);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform mat4 projectionMatrix;
    uniform mat4 viewMatrixInverse;
    uniform sampler2D radianceTexture;
    uniform sampler2D albedoTexture;
    uniform sampler2D depthTexture;
    uniform sampler2D normalTexture;
    uniform sampler2D paramsTexture;
    uniform vec2 resolution;
    in vec2 vUv;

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
      const float depthBias = 0.98;
      vec3 viewPosition = getViewPosition(uv, viewZ);
      return (viewMatrixInverse * vec4(viewPosition * depthBias, 1)).xyz;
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

    const float PI = acos(-1.0);
    const float Fd_Lambert = 1.0 / PI;

    float D_GGX(float NoH, float a) {
      float a2 = a * a;
      float f = (NoH * a2 - NoH) * NoH + 1.0;
      return a2 / (PI * f * f);
    }

    vec3 F_Schlick(float u, vec3 f0) {
      return f0 + (1.0 - f0) * pow(1.0 - u, 5.0);
    }

    float V_SmithGGXCorrelated(float NoV, float NoL, float a) {
      float a2 = a * a;
      float GGXL = NoV * sqrt((-NoL * a2 + NoL) * NoL + a2);
      float GGXV = NoL * sqrt((-NoV * a2 + NoV) * NoV + a2);
      return 0.5 / (GGXV + GGXL);
    }

    void main() {
      vec3 albedo = sRGBTransferOETF(texture(albedoTexture, vUv)).rgb;
      vec4 packedNormal = texture(normalTexture, vUv);
      vec3 normal = normalize(packedNormal.rgb * 2.0 - 1.0);
      bool isEmissive = packedNormal.a > 0.0;

      vec4 params = texture(paramsTexture, vUv);
      float roughness = params.r;
      float metalness = params.g;
      float anisotropy = params.b;
      float ior = params.a;

      float currentDepth = linearizeDepth(textureLod(depthTexture, vUv, 0.0).r);

      // Bilinear samples
      vec2 probeGridSize = resolution * 0.25;
      vec2 probeCoord = vUv * (resolution * 0.25) - 0.5;
      ivec2 probeBase = ivec2(floor(probeCoord));
      vec4 bilinearWeights;
      getBilinearSamples(probeCoord, bilinearWeights, probeBase);

      // BRDF params
      float dielectricF0 = pow(ior - 1.0, 2.0) / pow(ior + 1.0, 2.0);
      vec3 F0 = mix(vec3(dielectricF0), albedo, metalness);

      vec3 N = normal;
      vec3 V = normalize(viewMatrixInverse[3].xyz - getWorldPosition(vUv, currentDepth));

      // Gather probe lighting
      vec3 diffuse = vec3(0);
      vec3 specular = vec3(0);

      for (int probeIdx = 0; probeIdx < 4; probeIdx++) {
        ivec2 probeCoord = clamp(ivec2(probeBase) + getBilinearOffset(probeIdx), ivec2(0), ivec2(probeGridSize) - 1);

        vec3 accumulatedDiffuse = vec3(0);
        vec3 accumulatedSpecular = vec3(0);
        float cosineWeight = 0.0;

        const int probeTileSize = 4;
        for (int directionIndex = 0; directionIndex < (probeTileSize * probeTileSize); directionIndex++) {
          // Direction params
          ivec2 dirXY = ivec2(directionIndex % probeTileSize, directionIndex / probeTileSize);
          vec2 dirUV =  (vec2(dirXY) + 0.5) / float(probeTileSize);

          // Sample emission in direction
          ivec2 sampleCoord = dirXY * ivec2(probeGridSize) + probeCoord;
          vec2 sampleUV = (vec2(sampleCoord) + 0.5) / vec2(probeGridSize * float(probeTileSize));
          vec3 sampleColor = isEmissive ? albedo : texture(radianceTexture, sampleUV).rgb;

          // Sample BRDF in probe direction
          vec3 L = octDecode(dirUV);
          vec3 H = normalize(V + L);

          float NoV = max(dot(N, V), 0.001);
          float NoL = max(dot(N, L), 0.0);
          float NoH = max(dot(N, H), 0.0);
          float LoH = max(dot(L, H), 0.0);

          float alpha = roughness * roughness;

          float D = D_GGX(NoH, alpha);
          float V_G = V_SmithGGXCorrelated(NoV, NoL, alpha);
          vec3 F = F_Schlick(LoH, F0);

          vec3 Fr = D * V_G * F;

          // Accumulate with cosine weighting, track diffuse separately for multi-bounce
          // float cosTheta = computeCosineWeight(dirXY, normal, probeTileSize);
          float cosTheta = NoL;
          accumulatedDiffuse += sampleColor * Fd_Lambert * cosTheta;
          accumulatedSpecular += sampleColor * Fr * NoL;
          cosineWeight += cosTheta;
        }

        diffuse += (accumulatedDiffuse / cosineWeight) * bilinearWeights[probeIdx];
        specular += accumulatedSpecular * bilinearWeights[probeIdx];
      }

      vec3 finalColor = diffuse * albedo * (1.0 - metalness) + specular;
      gl_FragColor = vec4(finalColor, 1);
    }
  `,
})

const gatherPass = new THREE.Mesh(undefined, gatherMaterial)
gatherPass.geometry.setDrawRange(0, 3)
gatherPass.frustumCulled = false

const blitMaterial = new THREE.ShaderMaterial({
  uniforms: {
    tMap: { value: null },
    targetResolution: { value: new THREE.Vector2() },
  },
  vertexShader: /* glsl */ `
    out vec2 vUv;

    void main() {
      vUv = vec2(gl_VertexID << 1 & 2, gl_VertexID & 2);
      gl_Position = vec4(vUv * 2.0 - 1.0, 0, 1);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tMap;
    uniform vec2 targetResolution;
    in vec2 vUv;

    #include <common>
    #include <dithering_pars_fragment>

    void main() {
      vec2 offset = floor((vec2(textureSize(tMap, 0)) - targetResolution) * 0.5);
      ivec2 texel = ivec2(gl_FragCoord.xy + offset);
      gl_FragColor = texelFetch(tMap, texel, 0);

      #include <colorspace_fragment>
      #include <tonemapping_fragment>
      #include <dithering_fragment>
    }
  `,
  dithering: true,
})

const blitPass = new THREE.Mesh(undefined, blitMaterial)
blitPass.geometry.setDrawRange(0, 3)
blitPass.frustumCulled = false

const gBufferTarget = new THREE.WebGLRenderTarget(0, 0, { count: 3, samples: 8 })
gBufferTarget.depthTexture = new THREE.DepthTexture(0, 0)
gBufferTarget.depthTexture.type = THREE.FloatType

const compositeTarget = new THREE.WebGLRenderTarget(0, 0, { type: THREE.HalfFloatType })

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
  // const dpr = Math.min(2, Math.max(1, devicePixelRatio))
  const dpr = 1

  renderer.setSize(innerWidth, innerHeight)
  renderer.setPixelRatio(dpr)
  renderer.getDrawingBufferSize(blitMaterial.uniforms.targetResolution.value)

  // Use POT for internal resolution for ANGLE/D3Dx
  // https://bugs.chromium.org/p/chromium/issues/detail?id=1383129
  const width = Math.floor(dpr * Math.pow(2, Math.ceil(Math.log2(innerWidth))))
  const height = Math.floor(dpr * Math.pow(2, Math.ceil(Math.log2(innerHeight))))

  resolution.set(width, height)
  hizTarget.setSize(width, height)
  gBufferTarget.setSize(width, height)
  compositeTarget.setSize(width, height)
  camera.aspect = width / height
  camera.updateProjectionMatrix()

  NUM_CASCADES = Math.ceil(Math.log(Math.max(width, height), 4))
  for (const cascadeTarget of cascadeTargets) {
    cascadeTarget.texture.type = THREE.HalfFloatType
    cascadeTarget.setSize(width, height)
  }
  rtMaterial.defines.NUM_CASCADES = '' + NUM_CASCADES
  rtMaterial.dispose()

  if (hizTexture) gl.deleteTexture(hizTexture)
  hizTexture = gl.createTexture()
  gl.bindTexture(gl.TEXTURE_2D, hizTexture)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST_MIPMAP_NEAREST)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
  gl.texStorage2D(gl.TEXTURE_2D, NUM_CASCADES, gl.RG32F, resolution.width, resolution.height)

  if (hizFramebuffer) gl.deleteFramebuffer(hizFramebuffer)
  hizFramebuffer = gl.createFramebuffer()
  gl.bindFramebuffer(gl.FRAMEBUFFER, hizFramebuffer)
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, hizTexture, 0)
  gl.bindFramebuffer(gl.FRAMEBUFFER, null)
  renderer.properties.get(hizTarget.texture).__webglTexture = hizTexture
  renderer.properties.get(hizTarget).__hasExternalTextures = true
  renderer.properties.get(hizTarget).__autoAllocateDepthBuffer = false
  renderer.properties.get(hizTarget).__webglFramebuffer = hizFramebuffer
  renderer.properties.get(hizTarget).__useDefaultFramebuffer = false
}
onresize()

let isMoving = false
let frame = 0

controls.addEventListener('start', () => (isMoving = true))
controls.addEventListener('end', () => (isMoving = false))

renderer.setAnimationLoop(() => {
  renderer.setRenderTarget(gBufferTarget)
  renderer.render(gltf.scene, camera)

  // Copy initial depth
  renderer.setRenderTarget(hizTarget)
  hizMaterial.uniforms.depthTexture.value = gBufferTarget.depthTexture
  hizMaterial.uniforms.cascadeLevel.value = 0
  renderer.render(hizPass, camera)

  // Build Hi-Z
  hizMaterial.uniforms.depthTexture.value = hizTarget.texture
  for (let cascadeLevel = 1; cascadeLevel < NUM_CASCADES - 1; cascadeLevel++) {
    gl.bindTexture(gl.TEXTURE_2D, hizTexture)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_BASE_LEVEL, cascadeLevel - 1)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, cascadeLevel - 1)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, hizTexture, cascadeLevel)

    // Downsample previous level
    renderer.setViewport(0, 0, hizTarget.width >> cascadeLevel, hizTarget.height >> cascadeLevel)
    hizMaterial.uniforms.cascadeLevel.value = cascadeLevel
    renderer.render(hizPass, camera)
  }
  renderer.setViewport(0, 0, hizTarget.width, hizTarget.height)

  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, hizTexture, 0)
  gl.bindTexture(gl.TEXTURE_2D, hizTexture)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_BASE_LEVEL, 0)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, NUM_CASCADES)

  rtMaterial.uniforms.depthTexture.value = gBufferTarget.depthTexture // TODO: use Hi-Z min/max
  for (let i = NUM_CASCADES - 1; i >= 0; i--) {
    const [read, write] = cascadeTargets.reverse()
    renderer.setRenderTarget(write)
    rtMaterial.uniforms.cascadeTexture.value = read.texture
    rtMaterial.uniforms.cascadeLevel.value = i
    renderer.render(rtPass, camera)
  }

  renderer.setRenderTarget(compositeTarget)
  gatherMaterial.uniforms.albedoTexture.value = gBufferTarget.textures[0]
  gatherMaterial.uniforms.normalTexture.value = gBufferTarget.textures[1]
  gatherMaterial.uniforms.paramsTexture.value = gBufferTarget.textures[2]
  gatherMaterial.uniforms.depthTexture.value = gBufferTarget.depthTexture // TODO: use Hi-Z min/max
  gatherMaterial.uniforms.radianceTexture.value = cascadeTargets[1].texture
  renderer.render(gatherPass, camera)

  renderer.setRenderTarget(null)
  blitMaterial.uniforms.tMap.value = compositeTarget.textures[0]
  renderer.render(blitPass, camera)
})
