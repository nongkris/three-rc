import * as THREE from 'three'

const renderer = new THREE.WebGLRenderer()
renderer.setSize(innerWidth, innerHeight)
renderer.setPixelRatio(devicePixelRatio)
document.body.appendChild(renderer.domElement)

const camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight)
camera.position.z = 5

const geometry = new THREE.BufferGeometry()
geometry.setDrawRange(0, 3)

const material = new THREE.ShaderMaterial({
  uniforms: {},
  vertexShader: /* glsl */ `
    out vec2 vUv;
  
    void main() {
      vUv = vec2(gl_VertexID << 1 & 2, gl_VertexID & 2);
      gl_Position = vec4(vUv * 2.0 - 1.0, 0, 1);
    }
  `,
  fragmentShader: /* glsl */ `
    in vec2 vUv;

    void main() {
      gl_FragColor = vec4(vUv, 0, 1);
    }
  `,
})

const scene = new THREE.Mesh(geometry, material)
scene.frustumCulled = false

renderer.render(scene, camera)
