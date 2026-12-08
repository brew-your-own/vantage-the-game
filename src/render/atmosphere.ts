import * as THREE from 'three';
import { LEVEL_HEIGHT } from '../core/constants';

/**
 * Atmosphere: a haze that thickens with distance and pools in the valleys, and a sky that
 * glows at the horizon in the haze's colour, so the island's far edge fades into the sky.
 *
 * The valley mist is added to three.js's own fog chunks, so every material with `fog: true`
 * gets it. Additive glows (beam, lit tiles, moss halos) set `fog: false`: fogging an additive
 * colour would add the haze on top instead of fading it.
 */

/** World height below which mist gathers (about three terrace levels). */
const MIST_TOP = 3 * LEVEL_HEIGHT;
/** The most the valley mist covers a surface. */
const MIST_MAX = 0.55;
/** The most the distance haze covers a surface: far Relays must stay readable. */
const FOG_MAX = 0.6;

THREE.ShaderChunk.fog_pars_vertex = /* glsl */ `
#ifdef USE_FOG
  varying float vFogDepth;
  varying vec3 vMistWorld;
#endif
`;
THREE.ShaderChunk.fog_vertex = /* glsl */ `
#ifdef USE_FOG
  vFogDepth = - mvPosition.z;
  vMistWorld = ( inverse( viewMatrix ) * mvPosition ).xyz;
#endif
`;
THREE.ShaderChunk.fog_pars_fragment = /* glsl */ `
#ifdef USE_FOG
  uniform vec3 fogColor;
  varying float vFogDepth;
  varying vec3 vMistWorld;
  #ifdef FOG_EXP2
    uniform float fogDensity;
  #else
    uniform float fogNear;
    uniform float fogFar;
  #endif
#endif
`;
THREE.ShaderChunk.fog_fragment = /* glsl */ `
#ifdef USE_FOG
  #ifdef FOG_EXP2
    float fogFactor = 1.0 - exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
  #else
    float fogFactor = smoothstep( fogNear, fogFar, vFogDepth ) * ${FOG_MAX.toFixed(3)};
  #endif
  // Valley mist: deeper lower down, in soft drifts, and thicker seen through more air.
  float mistDepth = clamp( ( ${MIST_TOP.toFixed(3)} - vMistWorld.y ) / ${MIST_TOP.toFixed(3)}, 0.0, 1.0 );
  float drift = 0.8 + 0.2 * sin( vMistWorld.x * 0.31 + 2.0 * sin( vMistWorld.z * 0.23 ) );
  float mist = mistDepth * mistDepth * drift * ( 1.0 - exp( - vFogDepth * 0.08 ) ) * ${MIST_MAX.toFixed(3)};
  // Mist is paler than the haze: it catches what light there is.
  vec3 mistColor = fogColor * 1.8 + vec3( 0.025 );
  gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );
  gl_FragColor.rgb = mix( gl_FragColor.rgb, mistColor, mist );
#endif
`;

/** The haze colour for a palette: its sky lifted toward the light of its land. */
export function hazeColor(sky: number, hemiSky: number, out = new THREE.Color()): THREE.Color {
  return out.setHex(sky).lerp(new THREE.Color(hemiSky), 0.08);
}

/** A sky dome that follows the camera: haze at the horizon, the palette's sky overhead. */
export function createSky(): { mesh: THREE.Mesh; uniforms: { zenith: { value: THREE.Color }; horizon: { value: THREE.Color } } } {
  const uniforms = { zenith: { value: new THREE.Color() }, horizon: { value: new THREE.Color() } };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize( position );
        gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 );
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 zenith;
      uniform vec3 horizon;
      varying vec3 vDir;
      void main() {
        float y = vDir.y;
        // A thin band of haze along the horizon, fading faster below it (under the island).
        float band = exp( - abs( y ) * ( y > 0.0 ? 7.0 : 14.0 ) );
        vec3 c = mix( zenith, horizon, band );
        gl_FragColor = vec4( c, 1.0 );
        #include <colorspace_fragment>
      }`,
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    fog: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(350, 32, 16), material);
  mesh.renderOrder = -10;
  mesh.frustumCulled = false;
  return { mesh, uniforms };
}

/**
 * Sets the distance haze for where the camera is: it starts a little before the island's
 * centre and is at its thickest beyond the far edge, whether the camera is a Wisp on the
 * land or the title's camera far above it.
 */
export function fitFog(fog: THREE.Fog, camera: THREE.Camera, center: THREE.Vector3, radius: number): void {
  const d = camera.position.distanceTo(center);
  fog.near = Math.max(radius * 0.35, d - radius * 0.2);
  fog.far = d + radius * 1.6;
}
