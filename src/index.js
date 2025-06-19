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
// camera.position.set(1.2, 2.6, -1.3).divideScalar(5)

const controls = new OrbitControls(camera, renderer.domElement)
controls.target.set(-0.322375941979306, 1.1868805489553553, 0.1008855825719789)
controls.update()

const gltfLoader = new GLTFLoader()
const dracoLoader = new DRACOLoader()
dracoLoader.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.5/')
gltfLoader.setDRACOLoader(dracoLoader)

const gltf = await gltfLoader.loadAsync('sponza.glb')

// const gltf = { scene: new THREE.Scene() }
// const cube = new THREE.Mesh(
//   new THREE.BoxGeometry(0.2, 0.2, 0.2),
//   new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 1, 1) }),
// )
// gltf.scene.add(cube)
// const plane = new THREE.Mesh(
//   new THREE.PlaneGeometry(),
//   new THREE.MeshBasicMaterial({ color: new THREE.Color(1 / 255, 1 / 255, 1 / 255) }),
// )
// plane.rotation.x = -Math.PI / 2
// plane.scale.setScalar(5)
// plane.position.y = -0.1
// gltf.scene.add(plane)

const resolution = new THREE.Vector2()

const rtMaterial = new THREE.ShaderMaterial({
  defines: {
    DEPTH: '0',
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
      bool isEmissive;
      // int map;
      // float alphaTest;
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
      bool isEmissive;
    };

    bool traceScene(const Ray ray, inout Hit hit) {
      vec4 color = vec4(0);
      vec3 normal = vec3(0, 0, 1);
      vec3 rayPosition = ray.origin + ray.direction * ray.minDistance;

      uvec4 faceIndices = uvec4(0u);
      vec3 faceNormal = vec3(0, 0, 1);
      vec3 barycoord = vec3(0);
      float side = 1.0;
      float dist = 0.0;

      const float RAY_OFFSET = 1e-4;
      const int STEPS = 8;
      bool isHit = false;
      bool isEmissive = false;
      for (int i = 0; i < STEPS; i++) {
        isHit = bvhIntersectFirstHit(bvh, rayPosition, ray.direction, faceIndices, faceNormal, barycoord, side, dist);
        if (isHit) {
          if (dist > ray.maxDistance /*|| dist <= ray.minDistance*/) {
            isHit = false;
            break;
          }

          uint id = uTexelFetch1D(idAttribute, faceIndices.x).r;
          Material material = materials[id];

          if (id == 103u) {
            color = vec4(1);
          }

          isEmissive = material.isEmissive;

          // if (material.map != -1) {
          //   vec2 uv = textureSampleBarycoord(uvAttribute, barycoord, faceIndices.xyz).xy;

          //   vec4 diffuse = texture(map, vec3(uv, material.map));
          //   if (diffuse.a < material.alphaTest) {
          //     vec3 point = rayPosition + ray.direction * dist;
          //     vec3 absPoint = abs(point);
          //     float maxPoint = max(absPoint.x, max(absPoint.y, absPoint.z));
          //     vec3 offset = -faceNormal;
          //     rayPosition = point + offset * (maxPoint + 1.0) * RAY_OFFSET;

          //     continue;
          //   }

          //   color = diffuse;
          // }

          // normal = textureSampleBarycoord(normalAttribute, barycoord, faceIndices.xyz).xyz;

          // uint seed = lowbias32(id);
          // color = vec4(vec3(seed & 255u, (seed >> 8u) & 255u, (seed >> 16u) & 255u) / 255.0, 1);

          break;
        }
      }

      hit.color = color;
      hit.normal = normal;
      hit.isEmissive = isEmissive;

      return isHit;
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

    vec4 mergeUpperCascade(vec2 probeUV, vec3 rayDir, vec3 currentWorldPos) {
      int upperTileSize = probeSpacing * (1 << (cascadeLevel + 1));
      ivec2 upperProbeGridSize = (ivec2(resolution) + upperTileSize - 1) / upperTileSize;

      vec2 octDir = octEncode(rayDir);

      int raysPerDim = (1 << (cascadeLevel + 2));
      vec2 dirCoord = octDir * float(raysPerDim);
      ivec2 dirBase = ivec2(floor(dirCoord));
      vec2 dirFrac = fract(dirCoord);

      vec4 dirBilinearWeights = vec4(
        (1.0 - dirFrac.x) * (1.0 - dirFrac.y),
        dirFrac.x         * (1.0 - dirFrac.y),
        (1.0 - dirFrac.x) * dirFrac.y,
        dirFrac.x         * dirFrac.y
      );

      vec2 upperProbeCoord = probeUV * vec2(upperProbeGridSize) - 0.5;
      ivec2 upperProbeBase = ivec2(floor(upperProbeCoord));
      vec2 upperProbeFrac = fract(upperProbeCoord);
      ivec2 probeOffsets[4] = ivec2[](ivec2(0, 0), ivec2(1, 0), ivec2(0, 1), ivec2(1, 1));

      vec4 upperProbeDepths;
      ivec2 probeCoords[4];
      vec2 probeUVs[4];
      vec3 probeWorldPos[4];

      for (int i = 0; i < 4; i++) {
        probeCoords[i] = clamp(upperProbeBase + probeOffsets[i], ivec2(0), ivec2(upperProbeGridSize - 1));
        probeUVs[i] = (vec2(probeCoords[i]) + 0.5) / vec2(upperProbeGridSize);
        upperProbeDepths[i] = linearizeDepth(texture(depthTexture, probeUVs[i]).r);
        probeWorldPos[i] = getWorldPosition(probeUVs[i], upperProbeDepths[i]);
      }

      vec2 ratio3d = getBilinear3dRatioIter(probeWorldPos, currentWorldPos, upperProbeFrac, 4);
      vec4 bilinearWeights = vec4(
        (1.0 - ratio3d.x)  * (1.0 - ratio3d.y),
        ratio3d.x          * (1.0 - ratio3d.y),
        (1.0 - ratio3d.x)  * ratio3d.y,
        ratio3d.x          * ratio3d.y
      );

      ivec2 dirOffsets[4] = ivec2[](ivec2(0, 0), ivec2(1, 0), ivec2(0, 1), ivec2(1, 1));

      vec4 accumulatedRadiance = vec4(0.0);
      for (int probeIdx = 0; probeIdx < 4; probeIdx++) {
        float probeWeight = bilinearWeights[probeIdx];
        if (probeWeight <= 0.0001) continue;

        vec4 probeRadiance = vec4(0.0);

        for (int dirIdx = 0; dirIdx < 4; dirIdx++) {
          ivec2 upperRayIndex = dirBase * 2 + dirOffsets[dirIdx];
          ivec2 sampleTexel = upperRayIndex * upperProbeGridSize + probeCoords[probeIdx];
          vec2 sampleUV = (vec2(sampleTexel) + 0.5) / resolution;
          vec4 smpl = texture(cascadeTexture, sampleUV);
          probeRadiance += smpl * dirBilinearWeights[dirIdx];
        }

        accumulatedRadiance += probeRadiance * probeWeight;
      }

      return accumulatedRadiance;
    }

    void main() {
      ivec2 pixel = ivec2(gl_FragCoord.xy);
      int tileSize = probeSpacing * (1 << cascadeLevel);
      int raysPerDim = (1 << (cascadeLevel + 2));
      ivec2 probeGridSize = (ivec2(resolution) + tileSize - 1) / tileSize;

      vec2 probeUV = (vec2(pixel % probeGridSize) + 0.5) / vec2(probeGridSize);
      float probeDepth = linearizeDepth(texture(depthTexture, probeUV).r);
      vec3 worldPos = getWorldPosition(probeUV, probeDepth);

      vec2 rayUV = (vec2(pixel / probeGridSize) + 0.5) / float(raysPerDim);
      vec3 rayDir = octDecode(rayUV);

      const float baseCascadeRange = 0.016;
      const float cascadeRangeMultiplier = 4.0;
      float cascadeStartRange = (cascadeLevel == 0) ? 0.0 : (baseCascadeRange * pow(cascadeRangeMultiplier, float(cascadeLevel - 1)));
      float cascadeEndRange = baseCascadeRange * pow(cascadeRangeMultiplier, float(cascadeLevel));
      float intervalStart = cascadeStartRange * intervalLength;
      float intervalEnd = cascadeEndRange * intervalLength;

      // Trace radiance interval
      Ray ray;
      ray.origin = worldPos;
      ray.direction = rayDir;
      // ray.origin = vPosition;
      // ray.direction = normalize((viewMatrixInverse * vec4(vClip.xyz / vClip.w, 0)).xyz);
      ray.minDistance = intervalStart;
      ray.maxDistance = intervalEnd;

      Hit hit;
      bool isHit = traceScene(ray, hit);

      vec4 radiance;
      float occlusion;

      if (isHit) {
        radiance = hit.isEmissive ? hit.color : vec4(0, 0, 0, 1);
        occlusion = 0.0;
      } else {
        radiance = vec4(0, 0, 0, 1);
        occlusion = 1.0;
      }

      if (cascadeLevel < NUM_CASCADES - 1) {
        vec4 upperRadiance = mergeUpperCascade(probeUV, rayDir, worldPos);

        if (isHit) {
          radiance.rgb += upperRadiance.rgb * occlusion;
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

const gatherMaterial = new THREE.ShaderMaterial({
  uniforms: {
    radianceTexture: { value: null },
    albedoTexture: { value: null },
    depthTexture: { value: null },
    normalTexture: { value: null },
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
    uniform sampler2D radianceTexture;
    uniform sampler2D albedoTexture;
    uniform sampler2D depthTexture;
    uniform sampler2D normalTexture;
    uniform mat4 viewMatrixInverse;
    uniform vec2 resolution;
    in vec2 vUv;

    // https://twitter.com/SebAaltonen/status/1772577195338113454
    float linearizeDepth(float depth) {
      return -projectionMatrix[3][2] / (projectionMatrix[2][2] + (depth * 2.0 - 1.0));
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

    const float PI = acos(-1.0);
    // expects values in the range of [0,1]x[0,1], returns values in the [0,1] range.
    // do not collapse into a single function per: http://byteblacksmith.com/improvements-to-the-canonical-one-liner-glsl-rand-for-opengl-es-2-0/
    highp float rand(const in vec2 uv) {
      const highp float a = 12.9898, b = 78.233, c = 43758.5453;
      highp float dt = dot(uv.xy, vec2(a,b)), sn = mod(dt, PI);
      return fract(sin(sn) * c);
    }
    // based on https://www.shadertoy.com/view/MslGR8
    vec3 dithering(vec3 color) {
      // Calculate grid position
      float grid_position = rand(gl_FragCoord.xy);

      // Shift the individual colors differently, thus making it even harder to see the dithering pattern
      vec3 dither_shift_RGB = vec3(0.25 / 255.0, -0.25 / 255.0, 0.25 / 255.0);

      // modify shift according to grid position.
      dither_shift_RGB = mix(2.0 * dither_shift_RGB, -2.0 * dither_shift_RGB, grid_position);

      // shift the color by dither_shift
      return color + dither_shift_RGB;
    }

    void main() {
      vec3 albedo = sRGBTransferOETF(texture(albedoTexture, vUv)).rgb;
      vec3 normal = normalize(texture(normalTexture, vUv).rgb * 2.0 - 1.0);

      float currentDepth = linearizeDepth(texture(depthTexture, vUv).r);

      bool isEmissive = albedo.r > 0.9 && albedo.g > 0.9 && albedo.b > 0.9;
      // bool isEmissive = false;

      vec2 probeGridSize = vec2(resolution.x * 0.25, resolution.y * 0.25);
      vec2 probeCoord = vUv * probeGridSize - 0.5;
      ivec2 probeBase = ivec2(floor(probeCoord));
      vec2 probeFrac = fract(probeCoord);
      probeBase = clamp(probeBase, ivec2(0), ivec2(probeGridSize) - ivec2(2));

      ivec2 probeOffsets[4] = ivec2[](ivec2(0, 0), ivec2(1, 0), ivec2(0, 1), ivec2(1, 1));
      vec4 probeDepths;
      ivec2 probeCoords[4];
      vec2 probeUVs[4];

      for (int i = 0; i < 4; i++) {
        probeCoords[i] = clamp(ivec2(probeBase) + probeOffsets[i], ivec2(0.0), ivec2(probeGridSize) - 1);
        probeUVs[i] = (vec2(probeCoords[i]) + 0.5) / probeGridSize;
        probeDepths[i] = linearizeDepth(texture(depthTexture, probeUVs[i]).r);
      }

      vec4 bilinearWeights = vec4(
        (1.0 - probeFrac.x)    * (1.0 - probeFrac.y),
        probeFrac.x            * (1.0 - probeFrac.y),
        (1.0 - probeFrac.x)    * probeFrac.y,
        probeFrac.x            * probeFrac.y
      );

      float mind = min(min(probeDepths.x, probeDepths.y), min(probeDepths.z, probeDepths.w));
      float maxd = max(max(probeDepths.x, probeDepths.y), max(probeDepths.z, probeDepths.w));
      float diffd = maxd - mind;
      float avg = dot(probeDepths, vec4(0.25));
      bool d_edge = (diffd / avg) > 0.05;

      vec4 w = bilinearWeights;
      if (d_edge) {
        vec4 dd = abs(probeDepths - vec4(currentDepth));
        w *= vec4(1.0) / (dd + vec4(0.0001));
      }

      float wsum = w.x + w.y + w.z + w.w;
      w /= wsum;

      const int probeTileSize = 4;

      vec4 probeRadiance[4];

      for (int probeIdx = 0; probeIdx < 4; probeIdx++) {
        vec4 radianceSum = vec4(0.0);
        float totalWeight = 0.0;

        for (int directionIndex = 0; directionIndex < (probeTileSize * probeTileSize); directionIndex++) {
          ivec2 dirXY = ivec2(directionIndex % probeTileSize, directionIndex / probeTileSize);

          vec2 dirUV =  (vec2(dirXY) + 0.5) / float(probeTileSize);
          vec3 direction = octDecode(dirUV);
          float cosTheta = max(0.0, dot(normal, direction));

          if (isEmissive) {
            radianceSum += vec4(albedo, 1) * cosTheta;
          } else {
            ivec2 sampleCoord = dirXY * ivec2(probeGridSize) + probeCoords[probeIdx];
            vec2 sampleUV = (vec2(sampleCoord) + 0.5) / vec2(probeGridSize * float(probeTileSize));

            vec4 smpl = texture(radianceTexture, sampleUV);
            radianceSum += smpl * cosTheta;
          }

          totalWeight += cosTheta;
        }

        probeRadiance[probeIdx] = (totalWeight > 0.0001) ? (radianceSum / totalWeight) : vec4(0.0);
      }

      vec4 finalRadiance = probeRadiance[0] * w.x + probeRadiance[1] * w.y + probeRadiance[2] * w.z + probeRadiance[3] * w.w;
      gl_FragColor = vec4(albedo * vec3(finalRadiance.rgb), 1);

      #include <colorspace_fragment>
      #include <tonemapping_fragment>
      gl_FragColor.rgb = dithering(gl_FragColor.rgb);
    }
  `,
})

const gatherPass = new THREE.Mesh(undefined, gatherMaterial)
gatherPass.geometry.setDrawRange(0, 3)
gatherPass.frustumCulled = false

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
    }
    depth++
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
rtMaterial.uniforms.map.value = texture
rtMaterial.defines.DEPTH = '' + depth

let geometryId = 0
let mapIndex = 0

const cube = new THREE.Mesh(
  new THREE.BoxGeometry(),
  new THREE.MeshStandardMaterial({ emissive: new THREE.Color(0xffffff), emissiveIntensity: 1 }),
)
cube.position.y = 0.5
gltf.scene.add(cube)

const _defaultEmissive = new THREE.Color(0x000000)

const geometries = []
gltf.scene.updateMatrixWorld()
gltf.scene.traverse((node) => {
  if (node.isMesh) {
    const geometry = node.geometry.clone()
    geometry.setAttribute('id', new THREE.BufferAttribute(new Uint32Array(geometry.index.count).fill(geometryId++), 1))
    geometry.applyMatrix4(node.matrixWorld)
    geometries.push(geometry)

    const isEmissive =
      node.material.emissive.r > 0 &&
      node.material.emissive.g > 0 &&
      node.material.emissive.b > 0 &&
      node.material.emissiveIntensity > 0

    rtMaterial.uniforms.materials.value.push({
      isEmissive,
      // emissiveIntensity: node.material.emissiveIntensity ?? 0,
      // emissive: node.material.emissive ?? _defaultEmissive,
      // map: node.material.map ? mapIndex++ : -1,
      // alphaTest: node.material.alphaTest,
    })
  }
})
const mergedGeometry = mergeGeometries(geometries)

const bvh = new MeshBVH(mergedGeometry, { maxLeafTris: 1, strategy: SAH })
rtMaterial.uniforms.bvh.value.updateFrom(bvh)
rtMaterial.uniforms.normalAttribute.value.updateFrom(mergedGeometry.attributes.normal)
rtMaterial.uniforms.uvAttribute.value.updateFrom(mergedGeometry.attributes.uv)
rtMaterial.uniforms.idAttribute.value.updateFrom(mergedGeometry.attributes.id)

const gBufferTarget = new THREE.WebGLRenderTarget(0, 0, { count: 2, samples: 8 })
gBufferTarget.depthTexture = new THREE.DepthTexture(0, 0)
gBufferTarget.depthTexture.type = THREE.FloatType

let NUM_CASCADES = 0
const cascadeTargets = [new THREE.WebGLRenderTarget(), new THREE.WebGLRenderTarget()]

onresize = () => {
  const w = Math.pow(2, Math.floor(Math.log2(innerWidth)))
  const h = Math.pow(2, Math.floor(Math.log2(innerHeight)))

  renderer.setSize(w, h)
  renderer.setPixelRatio(1)
  renderer.getDrawingBufferSize(resolution)
  gBufferTarget.setSize(...resolution)
  camera.aspect = w / h
  camera.updateProjectionMatrix()

  NUM_CASCADES = Math.ceil(Math.log(Math.max(...resolution), 4))
  for (const cascadeTarget of cascadeTargets) {
    cascadeTarget.texture.type = THREE.HalfFloatType
    cascadeTarget.setSize(...resolution)
  }
  rtMaterial.defines.NUM_CASCADES = '' + NUM_CASCADES
  rtMaterial.dispose()
}
onresize()

const scene = new THREE.Scene()

gltf.scene.add(new THREE.AmbientLight(undefined, Math.PI))
scene.add(gltf.scene)

gltf.scene.traverse((node) => {
  if (node.material) {
    node.material = new THREE.RawShaderMaterial({
      glslVersion: '300 es',
      defines: {
        USE_MAP: node.material.map !== null ? '1' : '0',
        USE_NORMAL_MAP: node.material.normalMap !== null ? '1' : '0',
      },
      uniforms: {
        color: { value: node.material.color },
        opacity: { value: node.material.opacity },
        alphaTest: { value: node.material.alphaTest },
        map: { value: node.material.map },
        normalMap: { value: node.material.normalMap },
        viewMatrixInverse: { value: camera.matrixWorld },
      },
      vertexShader: /* glsl */ `
        uniform mat4 projectionMatrix;
        uniform mat4 modelViewMatrix;
        uniform mat3 normalMatrix;

        in vec2 uv;
        in vec3 normal;
        in vec4 tangent;
        in vec3 position;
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
        precision mediump float;
        precision mediump sampler2D;

        uniform vec3 color;
        uniform float opacity;
        uniform float alphaTest;
        uniform sampler2D map;
        uniform sampler2D normalMap;
        uniform mat4 viewMatrixInverse;

        in vec2 vUv;
        in vec3 vNormal;
        in vec3 vTangent;
        in vec3 vBitangent;
        layout(location = 0) out vec4 gDiffuse;
        layout(location = 1) out vec4 gNormal;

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

          gDiffuse = diffuse;
          gNormal = vec4(normal * 0.5 + 0.5, 1);
        }
      `,
      alphaToCoverage: node.material.alphaTest > 0,
      transparent: node.material.opacity < 1,
      depthWrite: node.material.opacity >= 1,
      side: THREE.DoubleSide,
    })
  }
})

renderer.setAnimationLoop(() => {
  renderer.setRenderTarget(gBufferTarget)
  renderer.render(scene, camera)

  rtMaterial.uniforms.depthTexture.value = gBufferTarget.depthTexture
  for (let i = NUM_CASCADES - 1; i >= 0; i--) {
    const [read, write] = cascadeTargets.reverse()
    renderer.setRenderTarget(write)
    rtMaterial.uniforms.cascadeTexture.value = read.texture
    rtMaterial.uniforms.cascadeLevel.value = i
    renderer.render(rtPass, camera)
  }

  renderer.setRenderTarget(null)
  gatherMaterial.uniforms.albedoTexture.value = gBufferTarget.textures[0]
  gatherMaterial.uniforms.normalTexture.value = gBufferTarget.textures[1]
  gatherMaterial.uniforms.depthTexture.value = gBufferTarget.depthTexture
  gatherMaterial.uniforms.radianceTexture.value = cascadeTargets[1].texture
  renderer.render(gatherPass, camera)
})
