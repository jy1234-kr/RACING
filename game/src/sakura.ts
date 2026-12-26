import * as THREE from 'three';
import type { Circuit, SpeedwayTrack } from './track';
import {
  addFlagsAlongRoad,
  addFloatingParticles,
  addGrandstand,
  addStartGantry,
  buildClearanceIndex,
  buildSurroundingTerrain,
  frameAt,
  scatterInstanced,
  seededRandom,
} from './trackAtmosphere';

function addToriiGate(track: SpeedwayTrack, s: number) {
  const sample = track.sampleAt(s);
  const frame = frameAt(sample, 0, true);
  const group = new THREE.Group();
  const span = track.wallOffset + 1.8;
  const h = 12.6;
  const vermilion = new THREE.MeshStandardMaterial({ color: 0xd92626, roughness: 0.42, metalness: 0.15 });
  const darkCap = new THREE.MeshStandardMaterial({ color: 0x1b1e29, roughness: 0.55, metalness: 0.3 });

  for (const side of [-1, 1]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 1.05, h, 10), vermilion);
    post.position.set(side * span, h * 0.5 - 0.5, 0);
    post.castShadow = true;
    group.add(post);

    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.45, 2.2, 10), darkCap);
    plinth.position.set(side * span, 0.7, 0);
    group.add(plinth);
  }

  const nuki = new THREE.Mesh(new THREE.BoxGeometry(span * 2 + 5.8, 1.15, 1.1), vermilion);
  nuki.position.set(0, h - 2.6, 0);
  group.add(nuki);

  const kasagi = new THREE.Mesh(new THREE.BoxGeometry(span * 2 + 9.2, 1.4, 1.8), vermilion);
  kasagi.position.set(0, h - 0.3, 0);
  group.add(kasagi);

  const cap = new THREE.Mesh(new THREE.BoxGeometry(span * 2 + 9.8, 0.7, 2.2), darkCap);
  cap.position.set(0, h + 0.65, 0);
  group.add(cap);

  const plaque = new THREE.Mesh(new THREE.BoxGeometry(2.6, 3.1, 0.65), darkCap);
  plaque.position.set(0, h - 1.45, 0.25);
  group.add(plaque);

  group.applyMatrix4(frame);
  track.group.add(group);
}

function addPagoda(track: SpeedwayTrack, x: number, y: number, z: number) {
  const group = new THREE.Group();
  const whiteMat = new THREE.MeshLambertMaterial({ color: 0xf9f1e4 });
  const redMat = new THREE.MeshLambertMaterial({ color: 0xc92a2a });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x2a2f3d, roughness: 0.6, metalness: 0.2 });

  for (let tier = 0; tier < 5; tier++) {
    const scale = 1 - tier * 0.13;
    const baseY = tier * 7.5;
    const wall = new THREE.Mesh(new THREE.BoxGeometry(14 * scale, 6.2, 14 * scale), tier % 2 === 0 ? whiteMat : redMat);
    wall.position.y = baseY + 3.1;
    wall.castShadow = true;
    group.add(wall);

    const roof = new THREE.Mesh(new THREE.ConeGeometry(13.8 * scale, 3.2, 4), roofMat);
    roof.rotation.y = Math.PI / 4;
    roof.position.y = baseY + 7.2;
    roof.castShadow = true;
    group.add(roof);
  }
  const spire = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.6, 12, 8), new THREE.MeshStandardMaterial({ color: 0xffc83b, metalness: 0.8, roughness: 0.25 }));
  spire.position.y = 43.5;
  group.add(spire);

  group.position.set(x, y, z);
  track.group.add(group);
}

function buildSakura(track: SpeedwayTrack) {
  const index = buildClearanceIndex(track);
  const { terrainY } = buildSurroundingTerrain(track, index, {
    low: 0x4d7c49,
    mid: 0x5c9653,
    high: 0x72aa63,
    peak: 0xc5d9c0,
    relief: 52,
    seed: 29,
  });

  addStartGantry(track, 'Sakura Valley', 'Spring Blossom Touge · 3 Laps', {
    pillar: 0x2b1e24,
    accent: 0xff6da2,
    bg: '#2b1024',
    stripe: '#ff96bd',
    text: '#fff5f9',
  });
  addGrandstand(track, 65, 1, 82, { base: 0x3b2c32, roof: 0xff8bb7, stripe: 0xfff0f5 });
  addGrandstand(track, 165, -1, 64, { base: 0x2d323e, roof: 0xd93838, stripe: 0xffd1e2 });

  // Signature crimson torii gates framing the valley road
  for (let i = 1; i <= 5; i++) {
    const s = (track.totalLength * i) / 6;
    if (s > track.tunnelEntry - 30 && s < track.tunnelExit + 30) continue;
    addToriiGate(track, s);
  }

  // Cherry blossom canopy trees + trunks
  const trunkGeo = new THREE.CylinderGeometry(0.45, 0.8, 6.2, 7);
  const trunkMat = new THREE.MeshLambertMaterial({ color: 0x4a3228 });
  const blossomGeo = new THREE.DodecahedronGeometry(4.9, 1);
  const blossomMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  scatterInstanced(track, blossomGeo, blossomMat, 460, index, terrainY, {
    minClearance: 9,
    maxSpread: 650,
    scaleMin: 0.72,
    scaleMax: 1.65,
    yOffset: 7.4,
    seed: 701,
    tint: rand => {
      const t = rand();
      if (t < 0.4) return new THREE.Color(0xffb5cf);
      if (t < 0.75) return new THREE.Color(0xff8cb8);
      if (t < 0.9) return new THREE.Color(0xffe0eb);
      return new THREE.Color(0x4c8c4c);
    },
  });
  scatterInstanced(track, trunkGeo, trunkMat, 260, index, terrainY, {
    minClearance: 13,
    maxSpread: 520,
    scaleMin: 0.85,
    scaleMax: 1.4,
    yOffset: 2.9,
    seed: 701,
  });

  // Landmark pagodas overlooking the valley
  const rand = seededRandom(523);
  for (let i = 0; i < 4; i++) {
    const s = track.totalLength * (0.18 + i * 0.21);
    const sample = track.sampleAt(s);
    const side = i % 2 === 0 ? 1 : -1;
    const dist = track.wallOffset + 62 + rand() * 32;
    const x = sample.pos.x + sample.right.x * side * dist;
    const z = sample.pos.z + sample.right.z * side * dist;
    addPagoda(track, x, terrainY(x, z) - 1, z);
  }

  // Stone lanterns along the main sections
  const lanternGeo = new THREE.BoxGeometry(1.1, 2.8, 1.1);
  const lanternMat = new THREE.MeshBasicMaterial({ color: 0xffe49e });
  const lanterns = new THREE.InstancedMesh(lanternGeo, lanternMat, 70);
  const dummy = new THREE.Object3D();
  let lCount = 0;
  for (let i = 0; i < 70; i++) {
    const s = (track.totalLength * i) / 70;
    if (s > track.tunnelEntry - 15 && s < track.tunnelExit + 15) continue;
    const sample = track.sampleAt(s);
    const side = i % 2 === 0 ? 1 : -1;
    dummy.position.copy(sample.pos).addScaledVector(sample.right, side * (track.wallOffset + 2.8));
    dummy.position.y += 1.4;
    dummy.updateMatrix();
    lanterns.setMatrixAt(lCount++, dummy.matrix);
  }
  lanterns.count = lCount;
  lanterns.computeBoundingSphere();
  track.group.add(lanterns);

  const waveFlags = addFlagsAlongRoad(track, 24, 0x3b262e, [0xff6da2, 0xfff5f9, 0xd92626]);
  const updatePetals = addFloatingParticles(track, 480, 0xffbfd7, 0.9, -3.2, 7.5);

  return (dt: number, _s?: number, _lap?: number, player?: THREE.Vector3) => {
    waveFlags(dt);
    updatePetals(dt, player);
  };
}

export const sakura: Circuit = {
  id: 'sakura',
  recordId: 'sakura-v1',
  name: 'Sakura Valley',
  difficulty: 'Advanced',
  laps: 3,
  samples: 1800,
  smoothRadius: 19,
  gridSpacing: 18,
  gridStagger: 6,
  daySun: [0.85, 0.42, -0.35],
  sky: {
    zenith: '#2f5ca8',
    mid: '#7ca7e3',
    low: '#f2c8d8',
    horizon: '#fff0e6',
    fog: 0xf0d6df,
    background: 0x739edb,
    sun: 0xffe4cf,
    sunIntensity: 3.3,
    fill: 0xf5d6e4,
    ground: 0x9aa885,
    fillIntensity: 1.5,
    shadowIntensity: 0.84,
  },
  route(p) {
    // Flowing hillside touge loop with linked S-curves and valley sweepers
    p(0, -55, 0, -135, 0, -220);
    p(0, -320, -115, -405, -255, -405);
    p(-395, -405, -515, -310, -515, -180);
    p(-515, -50, -395, -15, -355, 95);
    p(-315, 205, -465, 275, -480, 400);
    p(-495, 525, -340, 605, -190, 570);
    p(-40, 535, 55, 415, 175, 425);
    p(295, 435, 395, 545, 480, 425);
    p(565, 305, 475, 155, 365, 115);
    p(255, 75, 170, 210, 45, 210);
    p(0, 210, 0, 110, 0, 0);
  },
  altitude: s => 36 * Math.sin((s / 3687) * Math.PI * 2) + 18 * (1 - Math.cos((s / 3687) * Math.PI * 4)) * 0.5,
  profile: [
    [0, 0, 0],
    [0.09, 0, 0],
    [0.19, 0, 0.21],
    [0.31, 0, 0.16],
    [0.44, 0, -0.18],
    [0.57, 0, 0.2],
    [0.69, 0, -0.21],
    [0.81, 0, 0.17],
    [0.92, 0, 0.08],
    [1, 0, 0],
  ],
  tunnel: [0.46, 0.495],
  checkpoint: 0.51,
  practice: [880, 1620, 2440],
  initialTime: 46,
  bonuses: [20, 24],
  fieldPace: { AT: 1.8, MT: 2.8, variation: 0.24, linkedPenalty: 2.2 },
  scenery: buildSakura,
};
