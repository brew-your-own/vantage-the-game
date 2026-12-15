import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { lampPoint } from '../src/core/keeper';
import { CAMPAIGN, buildWorld } from '../src/core/levels';
import { BEAM_HALF_ANGLE, BeamVolume } from '../src/render/beamVolume';

/** A beam on a real level's lamp, as the views place it (KeeperView, RelayLampView). */
function beamOn(code: number, lampIndex: number, length: number) {
  const world = buildWorld(CAMPAIGN.find((c) => c.code === code)!);
  const lamp = world.lamps[lampIndex];
  const beam = new BeamVolume(length, new THREE.Color(1, 1, 1));
  const p = lampPoint(world, lamp);
  beam.mesh.position.set(p.x, p.y, p.z);
  return { world, beam };
}

/** The shadow map one way, then the other, with the beam turned to `yaw`. */
function both(beam: BeamVolume, world: ReturnType<typeof buildWorld>, yaw: number, narrow: number) {
  beam.mesh.rotation.y = -yaw;
  beam.mesh.scale.set(1, 1, narrow);
  BeamVolume.mode = 'exact';
  beam.update(world.terrain, 0);
  const exact = beam.horizonMap.slice();
  BeamVolume.mode = 'cached';
  beam.update(world.terrain, 0);
  return { exact, cached: beam.horizonMap.slice() };
}

describe('the cached beam shadows', () => {
  const cases = [
    { name: 'the Keeper on level 1', code: CAMPAIGN[0].code, lamp: 0, length: 34 },
    { name: 'the Keeper on level 46', code: CAMPAIGN[45].code, lamp: 0, length: 34 },
    { name: 'a Relay lamp on level 46', code: CAMPAIGN[45].code, lamp: 1, length: 10 },
  ];

  for (const c of cases) {
    it(`match the exact ones closely, all the way round: ${c.name}`, () => {
      const { world, beam } = beamOn(c.code, c.lamp, c.length);
      const narrow = Math.tan(BEAM_HALF_ANGLE * 0.6) / Math.tan(BEAM_HALF_ANGLE);
      let worst = 0;
      let off = 0;
      let total = 0;
      for (let yaw = 0; yaw < Math.PI * 2; yaw += 0.07) {
        for (const n of [1, narrow]) {
          const { exact, cached } = both(beam, world, yaw, n);
          for (let i = 0; i < exact.length; i++) {
            const d = Math.abs(exact[i] - cached[i]);
            worst = Math.max(worst, d);
            if (d > 6) off++;
            total++;
          }
        }
      }
      // A byte is 1/128 of a unit of slope; the beam's own depth spans 0.25 of slope (32 bytes).
      // Almost all of the map agrees within 6 bytes (a fifth of the beam's depth).
      expect(off / total, `${c.name}: worst ${worst}`).toBeLessThan(0.01);
    });
  }

  it('do nothing while the beam holds still, and redraw once it turns', () => {
    const { world, beam } = beamOn(CAMPAIGN[0].code, 0, 34);
    BeamVolume.mode = 'cached';
    beam.mesh.rotation.y = -1;
    beam.update(world.terrain, 0);
    const first = beam.horizonMap.slice();
    beam.horizonMap.fill(7);
    beam.update(world.terrain, 1);
    expect(beam.horizonMap.every((b) => b === 7)).toBe(true);
    beam.mesh.rotation.y = -1.5;
    beam.update(world.terrain, 2);
    expect(beam.horizonMap.some((b) => b !== 7)).toBe(true);
    beam.mesh.rotation.y = -1;
    beam.update(world.terrain, 3);
    expect(beam.horizonMap).toEqual(first);
  });
});
