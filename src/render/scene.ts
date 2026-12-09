import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { Rng } from '../core/rng';
import { access } from './access';
import { createSky, fitFog, hazeColor } from './atmosphere';
import { IslandDressing } from './islandDressing';
import type { LevelPalette } from './palettes';

/** Bloom: only the brightest things glow (the lamp, moss motes, Relay cores, eyes, the moon). */
const BLOOM = { strength: 0.75, radius: 0.5, threshold: 0.62 };

/** Renderer, scene, camera and lights, with resizing handled. */
export class GameScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(70, 1, 0.05, 400);
  private readonly hemi = new THREE.HemisphereLight(0xc8d8ff, 0x302018, 0.9);
  private readonly sun = new THREE.DirectionalLight(0xfff2dd, 1.6);
  private readonly stars: THREE.Points;
  private readonly sky = createSky();
  private readonly fog = new THREE.Fog(0x000000, 10, 100);
  /** Clouds under the island and grit falling off its edges. */
  readonly dressing = new IslandDressing();
  private readonly composer: EffectComposer;
  private readonly bloom: UnrealBloomPass;
  /** Where the island is, so the haze fits the view (see setIsland). */
  private readonly island = { center: new THREE.Vector3(), radius: 25 };
  /** Glow and haze; off draws the plain scene (cheaper, and crisper for some players). */
  effects = true;
  /** Haze and valley mist (the title's flat land would drown in it). */
  haze = true;

  constructor(private readonly container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    container.appendChild(this.renderer.domElement);

    this.scene.background = new THREE.Color(0x05060f);
    this.scene.fog = this.fog;
    this.scene.add(this.hemi, this.sky.mesh);
    this.sun.position.set(40, 30, 15);
    this.scene.add(this.sun, this.dressing.group);
    // The moon hangs where the light comes from.
    this.sky.uniforms.moonDir.value.copy(this.sun.position).normalize();
    this.stars = createStarfield(new Rng(0x5eed));
    this.scene.add(this.stars);

    // Multisampled, half-float target: edges stay smooth and bright glows don't clip.
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    this.composer = new EffectComposer(this.renderer, target);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), BLOOM.strength, BLOOM.radius, BLOOM.threshold);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    window.addEventListener('resize', () => this.resize());
    this.resize();
  }

  applyPalette(p: LevelPalette): void {
    (this.scene.background as THREE.Color).setHex(p.sky);
    this.hemi.color.setHex(p.hemiSky);
    this.hemi.groundColor.setHex(p.hemiGround);
    this.sun.color.setHex(p.sun);
    (this.stars.material as THREE.PointsMaterial).color.setHex(p.stars);
    const haze = hazeColor(p.sky, p.hemiSky);
    this.fog.color.copy(haze);
    this.sky.uniforms.horizon.value.copy(haze);
    this.sky.uniforms.zenith.value.setHex(p.sky);
    this.sky.uniforms.moonColor.value.setHex(p.stars).multiplyScalar(0.95);
    this.sky.uniforms.aurora.value.setHex(p.aurora ?? 0).multiplyScalar(0.15);
    this.dressing.setHaze(haze);
  }

  /** The island's centre and radius (world units), for fitting the haze to the view. */
  setIsland(center: THREE.Vector3, radius: number): void {
    this.island.center.copy(center);
    this.island.radius = radius;
    this.dressing.place(center, radius);
  }

  resize(): void {
    const { clientWidth: w, clientHeight: h } = this.container;
    this.renderer.setSize(w, h);
    this.composer.setPixelRatio(this.renderer.getPixelRatio());
    this.composer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  render(): void {
    this.sky.mesh.position.copy(this.camera.position);
    this.sky.mesh.visible = this.effects;
    const hazy = this.effects && this.haze;
    if ((this.scene.fog !== null) !== hazy) this.scene.fog = hazy ? this.fog : null;
    // Off still goes through the composer, so colours blend the same way either way.
    this.bloom.enabled = this.effects;
    if (hazy) fitFog(this.fog, this.camera, this.island.center, this.island.radius);
    const time = performance.now() / 1000;
    if (!access.reducedMotion) this.sky.uniforms.time.value = time;
    this.dressing.group.visible = hazy;
    if (hazy) this.dressing.update(time, !access.reducedMotion);
    this.composer.render();
  }
}

function createStarfield(rng: Rng, count = 1500, radius = 300): THREE.Points {
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    // Uniform point on a sphere.
    const u = rng.range(-1, 1);
    const t = rng.range(0, Math.PI * 2);
    const s = Math.sqrt(1 - u * u);
    positions.set([radius * s * Math.cos(t), radius * u, radius * s * Math.sin(t)], i * 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const material = new THREE.PointsMaterial({ color: 0xbfc8ff, size: 1.2, sizeAttenuation: false, fog: false });
  const points = new THREE.Points(geometry, material);
  points.renderOrder = -9;
  return points;
}
