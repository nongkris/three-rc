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

THREE.Texture.DEFAULT_ANISOTROPY = renderer.capabilities.getMaxAnisotropy()

const camera = new THREE.PerspectiveCamera(75)
camera.position.set(3, 0.75, 0)
// camera.position.y = 2

const gltfLoader = new GLTFLoader()
const dracoLoader = new DRACOLoader()
dracoLoader.setDecoderPath('https://www.gstatic.com/draco/versioned/decoders/1.5.5/')
gltfLoader.setDRACOLoader(dracoLoader)

const gltf = await gltfLoader.loadAsync('sponza.glb')

const white = new THREE.Texture(await createImageBitmap(new ImageData(new Uint8ClampedArray([0, 255, 0, 255]), 1, 1)))
white.needsUpdate = true

const black = new THREE.Texture(await createImageBitmap(new ImageData(new Uint8ClampedArray([5, 5, 5, 255]), 1, 1)))
black.needsUpdate = true

// const gltf = { scene: new THREE.Scene() }
// const cube = new THREE.Mesh(
//   new THREE.BoxGeometry(),
//   new THREE.MeshBasicMaterial({
//     map: white,
//   }),
// )
// gltf.scene.add(cube)
// const plane = new THREE.Mesh(
//   new THREE.PlaneGeometry(),
//   new THREE.MeshBasicMaterial({
//     map: black,
//   }),
// )
// plane.rotation.x = -Math.PI / 2
// plane.scale.setScalar(25)
// plane.position.y = -0.5
// gltf.scene.add(plane)

const controls = new OrbitControls(camera, renderer.domElement)

const resolution = new THREE.Vector2()

const rtMaterial = new THREE.ShaderMaterial({
  defines: {
    DEPTH: '0',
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
      float map;
      float alphaTest;
    };
    uniform Material[DEPTH] materials;

    uniform vec2 resolution;
    uniform int probeSpacing;
    uniform int cascadeLevel;
    uniform float intervalLength;
    uniform sampler2D cascadeTexture;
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

    vec4 mergeUpperCascade(
      vec2 probeUV,
      vec3 rayDir,
      float currentDepth,
      vec3 currentWorldPos
    ) {

      // Calculate upper cascade parameters
      int upperCascadeLevel  = cascadeLevel + 1;
      int upperTileSize    = 4 * (1 << upperCascadeLevel);
      int upperGridSizeX   = (int(resolution.x) + upperTileSize - 1) / upperTileSize;
      int upperGridSizeY   = (int(resolution.y) + upperTileSize - 1) / upperTileSize;
      int upperRaysPerDim  = 1 << (upperCascadeLevel + 2);

      // Bilinear probe interpolation setup
      vec2 upperGridCoord   = probeUV * vec2(upperGridSizeX, upperGridSizeY) - 0.5f;
      ivec2 upperProbeBase   = ivec2(floor(upperGridCoord));
      vec2 upperFrac    = fract(upperGridCoord);

      ivec2 probeOffsets[4] = ivec2[](ivec2(0, 0), ivec2(1, 0), ivec2(0, 1), ivec2(1, 1));

      // Direction from current cascade
      vec2 octDir = octEncode(rayDir);

      // Convert to upper cascade direction grid coordinates
      vec2 dirGridCoord = vec2(octDir.x * float(upperRaysPerDim), octDir.y * float(upperRaysPerDim));
      ivec2 dirBase = ivec2(floor(dirGridCoord));
      vec2 dirFrac = fract(dirGridCoord);

      vec4 dirBilinearWeights = vec4((1.0f - dirFrac.x)   * (1.0f - dirFrac.y),
                        dirFrac.x      * (1.0f - dirFrac.y),
                        (1.0f - dirFrac.x)   * dirFrac.y,
                        dirFrac.x      * dirFrac.y);

      vec4 upperProbeDepths;
      ivec2 probeCoord[4];
      vec2 probeUVCenter[4];
      vec3 probeWorldPos[4];

      // Gather probe data
      for (int i = 0; i < 4; i++) {
        // Clamp to handle edge cases
        probeCoord[i] = clamp(upperProbeBase + probeOffsets[i], ivec2(0), ivec2(upperGridSizeX - 1, upperGridSizeY - 1));
        probeUVCenter[i] = (vec2(probeCoord[i]) + 0.5f) / vec2(upperGridSizeX, upperGridSizeY);
        upperProbeDepths[i] = linearizeDepth(texture(depthTexture, probeUVCenter[i]).r);

        vec2 probeNDC = probeUVCenter[i] * 2.0f - 1.0f;
        probeNDC.y = -probeNDC.y;
        probeWorldPos[i] = reconstructWorldPositionFromLinearDepth(probeNDC, upperProbeDepths[i]);
      }

      vec2 ratio3d = getBilinear3dRatioIter(probeWorldPos, currentWorldPos, upperFrac, 2);
      vec4 bilinearWeights = vec4((1.0f - ratio3d.x)   * (1.0f - ratio3d.y),
                      ratio3d.x       * (1.0f - ratio3d.y),
                      (1.0f - ratio3d.x)   * ratio3d.y,
                      ratio3d.x       * ratio3d.y);

      // Bilinear interpolation offsets for direction sampling
      ivec2 dirOffsets[4] = ivec2[](ivec2(0, 0), ivec2(1, 0), ivec2(0, 1), ivec2(1, 1));

      vec4 accumulatedRadiance = vec4(0.0f);
      for (int probeIdx = 0; probeIdx < 4; probeIdx++) {
        float probeWeight = bilinearWeights[probeIdx];
        if (probeWeight <= 0.0f) continue;

        vec4 probeRadiance = vec4(0.0f);
        vec2 probeUVCenterLocal = probeUVCenter[probeIdx];

        for (int dirIdx = 0; dirIdx < 4; dirIdx++) {
          int dirX = dirBase.x + dirOffsets[dirIdx].x;
          int dirY = dirBase.y + dirOffsets[dirIdx].y;

          // rayDir already had the offset so it's not needed here
          vec2 dirUV = vec2(float(dirX) / float(upperRaysPerDim),
                      float(dirY) / float(upperRaysPerDim));

          vec2 dirOffset = (dirUV - 0.5f) / vec2(upperGridSizeX, upperGridSizeY);
          vec2 sampleUV = probeUVCenterLocal + dirOffset;

          vec4 smpl = texture(cascadeTexture, sampleUV);
          probeRadiance += smpl * dirBilinearWeights[dirIdx];
        }

        accumulatedRadiance += probeRadiance * probeWeight;
      }

      return accumulatedRadiance;
    }

    vec4 renderCascade(ivec2 pixel, int cascadeLevel) {
      // Compute probe grid
      int tileSize = probeSpacing * (1 << cascadeLevel);
      int probeGridSizeX = (int(resolution.x) + tileSize - 1) / tileSize;
      int probeGridSizeY = (int(resolution.y) + tileSize - 1) / tileSize;

      int raysPerDim =  (1 << (cascadeLevel + 2)); // 4, 8, 16, ...
      int numRays = (raysPerDim * raysPerDim); // 16, 64, 256, ...
      int totalProbes = probeGridSizeX * probeGridSizeY;
      int totalThreads = totalProbes * numRays;

      int tid;

      {
          int probeX = pixel.x / tileSize;
          int probeY = pixel.y / tileSize;
          int probeIndex = probeY * probeGridSizeX + probeX;

          int localX = pixel.x % tileSize;
          int localY = pixel.y % tileSize;

          // Compute rayX and rayY from local pixel position in tile
          int rayX = int(float(localX) / float(tileSize) * float(raysPerDim));
          int rayY = int(float(localY) / float(tileSize) * float(raysPerDim));
          int rayIndex = rayY * raysPerDim + rayX;

          tid = probeIndex * numRays + rayIndex;
      }

      // Ray index in a 1D array inside the octahedron
      int rayIndex = tid % numRays;
      // Probe index in a 1D array
      int probeIndex = tid / numRays;
      // Probe indeces in a 2D grid
      int probeIndexX = probeIndex % probeGridSizeX;
      int probeIndexY = probeIndex / probeGridSizeX;

      // Map probe to screen UV center
      vec2 probeUV = (vec2(probeIndexX, probeIndexY) + 0.5f) / vec2(probeGridSizeX, probeGridSizeY);
      vec2 probeNDC = probeUV * 2.0f - 1.0f;
      probeNDC.y = -probeNDC.y; // Flip Y axis for Metal API
      float probeDepth = linearizeDepth(texture(depthTexture, probeUV).r);
      vec3 worldPos = reconstructWorldPositionFromLinearDepth(probeNDC, probeDepth);

      // In debug, write the probe position only once
      // if (rayIndex == 0) {
      //     probeData[probeIndex].position = vec4(worldPos, 0.0f);
      // }

      // Ray index in a 2D grid inside the octahedron
      int rayX = rayIndex % raysPerDim;
      int rayY = rayIndex / raysPerDim;

      // Map ray to screen UV center
      vec2 rayUV = vec2(
          (float(rayX)+0.5f) / float(raysPerDim),
          (float(rayY)+0.5f) / float(raysPerDim)
      );

      vec3 rayDir = octDecode(rayUV);

      // Minus -0.5 to give an offset relative to the probe center
      vec2 tileUV = vec2(
          probeUV.x + (rayUV.x - 0.5f) * (float(tileSize) / resolution.x),
          probeUV.y + (rayUV.y - 0.5f) * (float(tileSize) / resolution.y)
      );

      const float baseCascadeRange = 0.016f; // Magic number with try and error
      const float cascadeRangeMultiplier = 4.0f; // The branching factor
      float cascadeStartRange = (cascadeLevel == 0) ? 0.0f : (baseCascadeRange * pow(cascadeRangeMultiplier, float(cascadeLevel - 1)));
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

      Hit hit = traceScene(ray);

      bool isHit = length(hit.color) > 0.01;

      // Direct radiance from current cascade
      // bool sampleSunOrSky = cascadeData.enableSky || cascadeData.enableSun;
      vec4 radiance = vec4(0.0);
      float occlusion;

      const int maxCascade = 7;

      // rayData[rayDataIndex].color = vec4(1.0, 0.0, 0.0, 1.0);
      if (isHit) {
          // unsigned int primitiveIndex = result.primitive_id;
          // const device TriangleResources::TriangleData& triangle = resources[primitiveIndex];
          // If -1.0 it is emissive
          // radiance = (triangle.colors[0].a == -1.0f) ? vec4(triangle.colors[0].rgb, 1.0) : vec4(0.0, 0.0, 0.0, 1.0);
          radiance = hit.color;
          occlusion = 0.0;

          // if (triangle.colors[0].a == -1.0f)
          //     rayData[rayDataIndex].color = vec4(1.0, 0.0, 0.0, 1.0);
          // else
          //     rayData[rayDataIndex].color = vec4(0.0, 0.0, 1.0, 1.0);
      } else {
          occlusion = 1.0f;
          // No intersection - Apply sky for higher cascades
          // if ((cascadeLevel == cascadeData.maxCascade) && sampleSunOrSky) {
          //     radiance = skyAndSun(rayDir, frameData, cascadeData);
          // } else {
          radiance = vec4(0.0, 0.0, 0.0, 1.0);
          // }
      }

      // Merge with upper cascade
      vec4 upperRadiance = vec4(0.0);
      if (cascadeLevel < maxCascade) {
          upperRadiance = mergeUpperCascade(probeUV,
                                            rayDir,
                                            probeDepth,
                                            worldPos);

          if (!isHit) {
              // rayData[rayDataIndex].color = vec4(0.4, 0.4, 0.4, 1.0);
              // If no hit in current cascade, use upper cascade
              radiance = upperRadiance;
          } else {
              // There was a hit, blend with upper cascade
              radiance.rgb += upperRadiance.rgb * occlusion;
              radiance.a *= upperRadiance.a;
          }
      }

      return radiance;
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

const gatherMaterial = new THREE.ShaderMaterial({
  uniforms: {
    radianceTexture: { value: null },
    albedoTexture: { value: null },
    depthTexture: { value: null },
    normalTexture: { value: null },
    resolution: { value: resolution },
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

    void main() {
      // Sample G-Buffer textures
      vec3 albedo = texture(albedoTexture, vUv).rgb;
      vec3 normal = normalize(texture(normalTexture, vUv).rgb);

      float currentDepth = linearizeDepth(texture(depthTexture, vUv).r);

      // If pixel is empty draw the sky
      if (length(albedo.rgb) == 0.0) {
          gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);
          return;
      }

      // bool isEmissive = (normalRaw.a == -1);
      bool isEmissive = false;
      bool doBilinear = true;

      // Render the radiance texture for debugging the cascades
      if (!doBilinear) {
          vec4 radiance = texture(radianceTexture, vUv);

          vec3 upVector = vec3(0.0, 1.0, 0.0);
          float normalFactor = max(0.0, dot(vec3(normal), upVector) * 0.5 + 0.5);

          vec3 normalModulatedRadiance = vec3(radiance.rgb) * normalFactor;
          vec3 finalColor = albedo * normalModulatedRadiance;

          gl_FragColor = radiance;
          // #include <colorspace_fragment>
          // #include <tonemapping_fragment>

          return;
      }

      // Calculate probe grid coordinates
      vec2 probeGridSize = vec2(resolution.x * 0.25, resolution.y * 0.25);
      vec2 probeCoord = vUv * probeGridSize - 0.5f;
      ivec2 probeBase = ivec2(floor(probeCoord));
      vec2 probeFrac = fract(probeCoord);
      probeBase = clamp(probeBase, ivec2(0), ivec2(probeGridSize) - ivec2(2));

      // Default bilinear weights
      vec4 bilinearWeights = vec4((1.0f - probeFrac.x) * (1.0f - probeFrac.y),
                                    probeFrac.x * (1.0f - probeFrac.y),
                                    (1.0f - probeFrac.x) * probeFrac.y,
                                    probeFrac.x * probeFrac.y);

      ivec2 probeOffsets[4] = ivec2[](ivec2(0, 0), ivec2(1, 0), ivec2(0, 1), ivec2(1, 1));
      vec4 probeDepths;
      ivec2 probeCoords[4];
      vec2 probeUVs[4];

      for (int i = 0; i < 4; i++) {
          probeCoords[i] = clamp(ivec2(probeBase) + probeOffsets[i], ivec2(0.0), ivec2(probeGridSize) - 1);
          probeCoords[i] = clamp(probeCoords[i], ivec2(0), ivec2(probeGridSize) - 1);
          probeUVs[i] = (vec2(probeCoords[i]) + 0.5f) / probeGridSize;
          probeDepths[i] = linearizeDepth(texture(depthTexture, probeUVs[i]).r);
      }

      // Perform bilateral filtering instead of bilinear 3D, as it is good enough for depth awareness on cascade 0
      // https://gist.github.com/pixelmager/a4364ea18305ed5ca707d89ddc5f8743
      float mind = min(min(probeDepths.x, probeDepths.y), min(probeDepths.z, probeDepths.w));
      float maxd = max(max(probeDepths.x, probeDepths.y), max(probeDepths.z, probeDepths.w));
      float diffd = maxd - mind;
      float avg = dot(probeDepths, vec4(0.25f));
      bool d_edge = (diffd / avg) > 0.05; // Pretty sharp for cascade 0

      vec4 w = bilinearWeights;
      if (d_edge) {
          vec4 dd = abs(probeDepths - vec4(currentDepth));
          w *= vec4(1.0f) / (dd + vec4(0.0001f));
      }

      float wsum = w.x + w.y + w.z + w.w;
      w /= wsum;

      const int probeTileSize = 4; // Cascade 0 octahedrons are always 4 on both dimensions
      float probeTexelSizeX = 1.0f / (probeGridSize.x * float(probeTileSize));
      float probeTexelSizeY = 1.0f / (probeGridSize.y * float(probeTileSize));

      vec4 probeRadiance[4];

      for (int probeIdx = 0; probeIdx < 4; probeIdx++) {
          vec2 probeBaseUV = vec2(probeCoords[probeIdx]) * float(probeTileSize) * vec2(probeTexelSizeX, probeTexelSizeY);
          vec4 radianceSum = vec4(0.0);
          float totalWeight = 0.0;

          // For each direction, sample and apply cosine weighting
          for (int y = 0; y < probeTileSize; y++) {
              for (int x = 0; x < probeTileSize; x++) {
                  vec2 dirUV = vec2((float(x) + 0.5f) / float(probeTileSize), (float(y) + 0.5f) / float(probeTileSize));
                  vec3 direction = octDecode(dirUV);
                  float cosTheta = max(0.0, dot(vec3(normal), direction));
                  vec2 sampleUV = probeBaseUV + dirUV * (float(probeTileSize) * vec2(probeTexelSizeX, probeTexelSizeY));

                  if (isEmissive) {
                      vec3 emissiveContribution = vec3(albedo) * cosTheta;
                      radianceSum += vec4(emissiveContribution, 1.0) * cosTheta;
                  } else {
                      vec4 smpl = texture(radianceTexture, sampleUV);
                      radianceSum += smpl * cosTheta;
                  }

                  totalWeight += cosTheta;
              }
          }

          probeRadiance[probeIdx] = (totalWeight > 0.0001f) ? (radianceSum / totalWeight) : vec4(0.0);
      }

      vec4 finalRadiance = probeRadiance[0] * w.x +
                            probeRadiance[1] * w.y +
                            probeRadiance[2] * w.z +
                            probeRadiance[3] * w.w;

      vec3 finalColor = albedo * vec3(finalRadiance.rgb);

      gl_FragColor = vec4(finalColor, 1.0);
      #include <colorspace_fragment>
      #include <tonemapping_fragment>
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

const normalTarget = new THREE.WebGLRenderTarget()

let NUM_CASCADES = 0
const cascadeTargets = [new THREE.WebGLRenderTarget(), new THREE.WebGLRenderTarget()]

onresize = () => {
  renderer.setSize(innerWidth, innerHeight)
  renderer.setPixelRatio(1)
  renderer.getDrawingBufferSize(resolution)
  renderTarget.setSize(...resolution)
  normalTarget.setSize(...resolution)
  camera.aspect = innerWidth / innerHeight
  camera.updateProjectionMatrix()

  NUM_CASCADES = 8
  for (const cascadeTarget of cascadeTargets) {
    cascadeTarget.setSize(...resolution)
  }
}
onresize()

const scene = new THREE.Scene()

gltf.scene.position.y = -1
gltf.scene.add(new THREE.AmbientLight(undefined, Math.PI))
scene.add(gltf.scene)

const normalScene = gltf.scene.clone()
normalScene.traverse((node) => {
  if (node.material) {
    node.material = new THREE.MeshNormalMaterial({ normalMap: node.material.normalMap })
  }
})

renderer.setAnimationLoop(() => {
  renderer.setRenderTarget(renderTarget)
  renderer.render(scene, camera)
  renderer.setRenderTarget(normalTarget)
  renderer.render(normalScene, camera)

  rtMaterial.uniforms.depthTexture.value = renderTarget.depthTexture
  gatherMaterial.uniforms.albedoTexture.value = renderTarget.texture
  gatherMaterial.uniforms.depthTexture.value = renderTarget.depthTexture

  for (let i = NUM_CASCADES - 1; i >= 0; i--) {
    const [read, write] = cascadeTargets.reverse()
    renderer.setRenderTarget(write)
    rtMaterial.uniforms.cascadeTexture.value = read.texture
    rtMaterial.uniforms.cascadeLevel.value = i
    renderer.render(rtPass, camera)
  }

  renderer.setRenderTarget(null)
  gatherMaterial.uniforms.normalTexture.value = renderTarget.texture
  gatherMaterial.uniforms.radianceTexture.value = cascadeTargets[1].texture
  renderer.render(gatherPass, camera)
})
