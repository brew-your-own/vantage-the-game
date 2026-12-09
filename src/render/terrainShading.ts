import * as THREE from 'three';
import { LEVEL_HEIGHT } from '../core/constants';
import { BASE_Y } from './terrainMesh';

/**
 * The land's material: the palette's flat colours, with surface detail drawn by shader so the
 * low-poly shapes stay as they are. Tile tops and level joints get a speckle of grass in
 * clumps; slopes and the island's sides show rock in layers, one per terrace level, so the
 * terraces read as stacked strata. Everything comes from world position: no textures.
 */
export function createTerrainMaterial(): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vLand;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLand = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${LAND_FUNCTIONS}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${LAND_DETAIL}`);
  };
  return material;
}

const LAND_FUNCTIONS = /* glsl */ `
varying vec3 vLand;
float landHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float landNoise( vec2 p ) {
  vec2 i = floor( p );
  vec2 f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( landHash( i ), landHash( i + vec2( 1.0, 0.0 ) ), f.x ),
              mix( landHash( i + vec2( 0.0, 1.0 ) ), landHash( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
}`;

const LAND_DETAIL = /* glsl */ `
{
  vec3 landNormal = normalize( cross( dFdx( vLand ), dFdy( vLand ) ) );
  bool level = abs( landNormal.y ) > 0.97 && vLand.y > ${(BASE_Y + 0.05).toFixed(2)};
  if ( level ) {
    // Grass: fine speckle in loose clumps (averages out to the palette's colour).
    vec2 g = vLand.xz;
    float speck = landNoise( g * 11.0 ) * 0.55 + landNoise( g * 27.0 ) * 0.45;
    float clump = landNoise( g * 1.6 + 7.0 );
    diffuseColor.rgb *= 0.84 + 0.24 * speck + 0.1 * ( clump - 0.5 );
  } else {
    // Rock: a band per terrace level, each its own shade, split by darker seams, with grain.
    float y = vLand.y / ${LEVEL_HEIGHT.toFixed(3)};
    float band = floor( y );
    float f = fract( y );
    float layer = 0.86 + 0.22 * landHash( vec2( band, 3.7 ) );
    float seam = smoothstep( 0.0, 0.07, f ) * smoothstep( 1.0, 0.93, f );
    float grain = landNoise( vec2( ( vLand.x + vLand.z ) * 3.0, y * 9.0 ) );
    diffuseColor.rgb *= layer * mix( 0.68, 1.0, seam ) * ( 0.88 + 0.24 * grain );
  }
}`;
