import * as THREE from 'three';

/** A geometry's bounding sphere, worked out if three.js hasn't yet. */
export function sphereOf(geometry: THREE.BufferGeometry): THREE.Sphere {
  if (!geometry.boundingSphere) geometry.computeBoundingSphere();
  return geometry.boundingSphere ?? new THREE.Sphere();
}

/** A geometry's bounding box, worked out if three.js hasn't yet. */
export function boxOf(geometry: THREE.BufferGeometry): THREE.Box3 {
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  return geometry.boundingBox ?? new THREE.Box3();
}
