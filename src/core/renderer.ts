import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { setMaxAnisotropy } from './textures';

/** Objects on this layer (and only these) contribute to bloom. */
export const BLOOM_LAYER = 1;

export function markBloom(obj: THREE.Object3D) {
  obj.traverse((o) => o.layers.enable(BLOOM_LAYER));
  return obj;
}

const MIX_SHADER = {
  uniforms: { baseTexture: { value: null }, bloomTexture: { value: null }, bloomStrength: { value: 1 } },
  vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D baseTexture; uniform sampler2D bloomTexture; uniform float bloomStrength; varying vec2 vUv;
    void main(){ gl_FragColor = texture2D(baseTexture, vUv) + bloomStrength * texture2D(bloomTexture, vUv); }`,
};

/**
 * WebGL renderer + selective bloom pipeline.
 * Pass 1 renders the scene with every non-bloom object swapped to black (transparent non-bloom
 * objects hidden) into a bloom composer. Pass 2 renders the full lit scene and adds the bloom.
 */
export class GameRenderer {
  renderer: THREE.WebGLRenderer;
  private bloomComposer: EffectComposer;
  private finalComposer: EffectComposer;
  private bloomRender: RenderPass;
  private finalRender: RenderPass;
  bloomPass: UnrealBloomPass;
  private mixPass: ShaderPass;
  private darkMat = new THREE.MeshBasicMaterial({ color: 0x000000, fog: false });
  private stash = new Map<THREE.Object3D, THREE.Material | THREE.Material[]>();
  private hidden: THREE.Object3D[] = [];
  private bloomLayer = new THREE.Layers();
  scene: THREE.Scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera = new THREE.PerspectiveCamera();

  constructor(container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(this.renderer.domElement);
    setMaxAnisotropy(Math.min(8, this.renderer.capabilities.getMaxAnisotropy()));
    this.bloomLayer.set(BLOOM_LAYER);

    const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    const rtBloom = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType });
    this.bloomComposer = new EffectComposer(this.renderer, rtBloom);
    this.bloomComposer.renderToScreen = false;
    this.bloomRender = new RenderPass(this.scene, this.camera);
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.85, 0.45, 0.0);
    this.bloomComposer.addPass(this.bloomRender);
    this.bloomComposer.addPass(this.bloomPass);

    const rtFinal = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 });
    this.finalComposer = new EffectComposer(this.renderer, rtFinal);
    this.finalRender = new RenderPass(this.scene, this.camera);
    this.mixPass = new ShaderPass(new THREE.ShaderMaterial({ ...MIX_SHADER, uniforms: THREE.UniformsUtils.clone(MIX_SHADER.uniforms) }), 'baseTexture');
    this.mixPass.material.uniforms.bloomTexture.value = this.bloomComposer.renderTarget2.texture;
    this.mixPass.needsSwap = true;
    this.finalComposer.addPass(this.finalRender);
    this.finalComposer.addPass(this.mixPass);
    this.finalComposer.addPass(new OutputPass());

    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  setScene(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    this.scene = scene;
    this.camera = camera;
    this.bloomRender.scene = scene; this.bloomRender.camera = camera;
    this.finalRender.scene = scene; this.finalRender.camera = camera;
    this.resize();
  }

  setBloom(strength: number, radius = 0.55) {
    this.bloomPass.strength = strength;
    this.bloomPass.radius = radius;
  }

  resize() {
    const w = window.innerWidth, h = window.innerHeight;
    const pr = Math.min(window.devicePixelRatio, 2);
    this.renderer.setPixelRatio(pr);
    this.renderer.setSize(w, h);
    this.bloomComposer.setPixelRatio(pr);
    this.finalComposer.setPixelRatio(pr);
    this.bloomComposer.setSize(w, h);
    this.finalComposer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  private darken = (o: THREE.Object3D) => {
    if (this.bloomLayer.test(o.layers)) return;
    const anyO = o as any;
    if (anyO.isMesh || anyO.isPoints || anyO.isLine || anyO.isSprite) {
      const m = anyO.material as THREE.Material | THREE.Material[];
      const transparent = Array.isArray(m) ? m.some((x) => x.transparent) : m.transparent;
      if (transparent || !anyO.isMesh) {
        if (o.visible) { o.visible = false; this.hidden.push(o); }
      } else {
        this.stash.set(o, m);
        anyO.material = this.darkMat;
      }
    }
  };

  render() {
    const scene = this.scene;
    const bg = scene.background;
    const shadowAuto = this.renderer.shadowMap.autoUpdate;
    scene.background = null;
    scene.traverse(this.darken);
    this.renderer.shadowMap.autoUpdate = false;
    this.bloomComposer.render();
    this.renderer.shadowMap.autoUpdate = shadowAuto;
    this.renderer.shadowMap.needsUpdate = true;
    for (const [o, m] of this.stash) (o as THREE.Mesh).material = m;
    this.stash.clear();
    for (const o of this.hidden) o.visible = true;
    this.hidden.length = 0;
    scene.background = bg;
    this.finalComposer.render();
  }
}
