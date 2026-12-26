import * as THREE from 'three';
import type { Circuit, SpeedwayTrack } from './track';
import {
  addFlagsAlongRoad,
  addFloatingParticles,
  addGrandstand,
  addStartGantry,
  addSpanArches,
  buildClearanceIndex,
  buildSurroundingTerrain,
  scatterInstanced,
  seededRandom,
} from './trackAtmosphere';

function buildGlacier(track: SpeedwayTrack) {
  const index = buildClearanceIndex(track);
  const { terrainY } = buildSurroundingTerrain(track, index, {
    low: 0xcfe4f2,
    mid: 0xe6f2fa,
    high: 0xf7fbff,
    peak: 0xffffff,
    relief: 68,
    seed: 11,
  });

  // Start / finish gantry & alpine chalet grandstands
  addStartGantry(track, 'Glacier Pass', 'Alpine Grand Prix · 4 Laps', {
    pillar: 0x203b57,
    accent: 0x36c7ff,
    bg: '#081e3a',
    stripe: '#5ce1ff',
    text: '#f5fbff',
  });
  addGrandstand(track, 55, 1, 86, { base: 0x3b4d63, roof: 0xe8f3fb, stripe: 0x2ab8f5 });
  addGrandstand(track, 160, -1, 68, { base: 0x5c4234, roof: 0xf2f8fd, stripe: 0x1999d6 });

  // Crisp cyan ice portals spanning the circuit
  addSpanArches(track, 5, 0x215785, 0x7ae8ff, 11.2, 0.72);

  // Alpine snow-capped pine trees (instanced trunks + tiered snow cones)
  const trunkGeo = new THREE.CylinderGeometry(0.42, 0.68, 5.2, 6);
  const trunkMat = new THREE.MeshLambertMaterial({ color: 0x4f3d33 });
  const pineGeo = new THREE.ConeGeometry(4.1, 13.5, 7);
  const pineMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  scatterInstanced(track, pineGeo, pineMat, 420, index, terrainY, {
    minClearance: 10,
    maxSpread: 680,
    scaleMin: 0.75,
    scaleMax: 1.9,
    yOffset: 7.4,
    seed: 103,
    tint: rand => {
      const pick = rand();
      return pick < 0.35 ? new THREE.Color(0x1f5258) : pick < 0.7 ? new THREE.Color(0x2a6669) : new THREE.Color(0xdcf0fa);
    },
  });
  scatterInstanced(track, trunkGeo, trunkMat, 220, index, terrainY, {
    minClearance: 14,
    maxSpread: 540,
    scaleMin: 0.85,
    scaleMax: 1.45,
    yOffset: 2.3,
    seed: 103,
  });

  // Dramatic glacier spires & icebergs framing the horizon
  const spireGeo = new THREE.ConeGeometry(16, 62, 5);
  const spireMat = new THREE.MeshStandardMaterial({
    color: 0xdff5ff,
    roughness: 0.25,
    metalness: 0.12,
  });
  const rand = seededRandom(409);
  for (let i = 0; i < 32; i++) {
    const angle = (i / 32) * Math.PI * 2 + (rand() - 0.5) * 0.12;
    const dist = index.span * 0.62 + 120 + rand() * 300;
    const x = index.cx + Math.cos(angle) * dist;
    const z = index.cz + Math.sin(angle) * dist;
    const spire = new THREE.Mesh(spireGeo, spireMat);
    const scale = 1.2 + rand() * 1.9;
    spire.scale.set(scale, scale * (0.9 + rand() * 0.9), scale);
    spire.position.set(x, terrainY(x, z) + 18 * scale, z);
    spire.rotation.y = rand() * Math.PI;
    track.group.add(spire);
  }

  // Trackside wind flags & falling snow
  const waveFlags = addFlagsAlongRoad(track, 28, 0xd8eef9, [0x1ea7fd, 0xffffff, 0xff5a5f]);
  const updateSnow = addFloatingParticles(track, 520, 0xffffff, 0.95, -9.5, 4.2);

  return (dt: number, _s?: number, _lap?: number, player?: THREE.Vector3) => {
    waveFlags(dt);
    updateSnow(dt, player);
  };
}

export const glacier: Circuit = {
  id: 'glacier',
  recordId: 'glacier-v1',
  name: 'Glacier Pass',
  difficulty: 'Intermediate',
  laps: 4,
  samples: 1440,
  smoothRadius: 20,
  gridSpacing: 17,
  gridStagger: 6,
  daySun: [0.65, 0.56, 0.52],
  sky: {
    zenith: '#13407d',
    mid: '#3e8ad6',
    low: '#9fd8fa',
    horizon: '#eef8ff',
    fog: 0xd4eaf7,
    background: 0x3b86d4,
    sun: 0xf4fbff,
    sunIntensity: 3.15,
    fill: 0xbfe3ff,
    ground: 0xb8d4e8,
    fillIntensity: 1.55,
    shadowIntensity: 0.78,
  },
  route(p) {
    // Sweeping alpine loop with fast glacial straights and banked switchbacks
    p(0, -60, 0, -140, 0, -230);
    p(0, -350, 115, -430, 245, -430);
    p(390, -430, 500, -335, 500, -200);
    p(500, -80, 385, -30, 345, 80);
    p(305, 190, 470, 260, 450, 400);
    p(430, 530, 280, 570, 140, 540);
    p(10, 510, -150, 515, -250, 420);
    p(-350, 325, -360, 180, -265, 95);
    p(-170, 10, -110, 160, 0, 160);
    p(0, 110, 0, 50, 0, 0);
  },
  altitude: s => 40 * (1 - Math.cos((s / 3258) * Math.PI * 2)) * 0.5 + 14 * Math.sin((s / 3258) * Math.PI * 4),
  profile: [
    [0, 0, 0],
    [0.08, 0, 0],
    [0.18, 0, -0.22],
    [0.29, 0, -0.18],
    [0.42, 0, 0.16],
    [0.54, 0, -0.2],
    [0.68, 0, -0.16],
    [0.82, 0, 0.14],
    [0.92, 0, -0.08],
    [1, 0, 0],
  ],
  tunnel: [0.39, 0.425],
  checkpoint: 0.49,
  practice: [820, 1420, 2100],
  initialTime: 48,
  bonuses: [19, 22],
  fieldPace: { AT: 2.3, MT: 3.1, variation: 0.22 },
  scenery: buildGlacier,
};
