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

function buildDunes(track: SpeedwayTrack) {
  const index = buildClearanceIndex(track);
  const { terrainY } = buildSurroundingTerrain(track, index, {
    low: 0xbf8047,
    mid: 0xd99b56,
    high: 0xebb972,
    peak: 0xf7d79d,
    relief: 46,
    seed: 53,
  });

  addStartGantry(track, 'Solar Dunes', 'Twilight Desert Speedway · 3 Laps', {
    pillar: 0x26293d,
    accent: 0xffa629,
    bg: '#1c1230',
    stripe: '#ffcc4d',
    text: '#fff9eb',
  });
  addGrandstand(track, 70, 1, 92, { base: 0x2f2d45, roof: 0xffaa33, stripe: 0x2ec4ff });
  addGrandstand(track, 175, -1, 72, { base: 0x26253b, roof: 0x2299dd, stripe: 0xffb84d });

  addSpanArches(track, 6, 0x32334d, 0xffaa2b, 11.6, 0.78);

  // Solar panel arrays angled across the desert basin
  const panelGeo = new THREE.BoxGeometry(11, 0.45, 6.4);
  panelGeo.rotateX(0.38);
  const panelMat = new THREE.MeshStandardMaterial({
    color: 0x10356b,
    roughness: 0.18,
    metalness: 0.85,
  });
  scatterInstanced(track, panelGeo, panelMat, 220, index, terrainY, {
    minClearance: 18,
    maxSpread: 600,
    scaleMin: 0.9,
    scaleMax: 1.45,
    yOffset: 2.8,
    seed: 313,
    tint: rand => (rand() < 0.5 ? new THREE.Color(0x164a8a) : new THREE.Color(0x1d68a8)),
  });

  // Glowing solar concentrator towers
  const towerMat = new THREE.MeshStandardMaterial({ color: 0xe9eef2, roughness: 0.5, metalness: 0.2 });
  const beaconMat = new THREE.MeshBasicMaterial({ color: 0xfff0a6 });
  const rand = seededRandom(887);
  const beacons: THREE.Mesh[] = [];
  for (let i = 0; i < 6; i++) {
    const angle = (i / 6) * Math.PI * 2 + 0.35;
    const dist = index.span * 0.54 + 100 + rand() * 140;
    const x = index.cx + Math.cos(angle) * dist;
    const z = index.cz + Math.sin(angle) * dist;
    const y = terrainY(x, z);

    const tower = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 6.5, 92, 12), towerMat);
    tower.position.set(x, y + 44, z);
    track.group.add(tower);

    const beacon = new THREE.Mesh(new THREE.CylinderGeometry(4.4, 4.4, 10, 12), beaconMat);
    beacon.position.set(x, y + 92, z);
    track.group.add(beacon);
    beacons.push(beacon);
  }

  // Rotating wind turbines lining the horizon ridges
  const rotors: THREE.Group[] = [];
  const mastMat = new THREE.MeshStandardMaterial({ color: 0xf4f6f9, roughness: 0.35, metalness: 0.3 });
  const bladeGeo = new THREE.BoxGeometry(0.95, 22, 0.25);
  bladeGeo.translate(0, 11, 0);

  for (let i = 0; i < 18; i++) {
    const angle = (i / 18) * Math.PI * 2;
    const dist = index.span * 0.58 + 75 + (i % 3) * 85;
    const x = index.cx + Math.cos(angle) * dist;
    const z = index.cz + Math.sin(angle) * dist;
    const y = terrainY(x, z);

    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.8, 48, 8), mastMat);
    mast.position.set(x, y + 23, z);
    track.group.add(mast);

    const hub = new THREE.Group();
    hub.position.set(x, y + 47, z);
    hub.rotation.y = Math.atan2(index.cx - x, index.cz - z);
    for (let b = 0; b < 3; b++) {
      const blade = new THREE.Mesh(bladeGeo, mastMat);
      blade.rotation.z = (b * Math.PI * 2) / 3;
      hub.add(blade);
    }
    hub.rotation.z = rand() * Math.PI * 2;
    track.group.add(hub);
    rotors.push(hub);
  }

  // Oasis dome near the southern bend
  const oasisPos = track.sampleAt(track.totalLength * 0.58).pos;
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(28, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.55),
    new THREE.MeshStandardMaterial({ color: 0x2fd6d6, transparent: true, opacity: 0.65, roughness: 0.12, metalness: 0.6 })
  );
  dome.position.set(oasisPos.x + 68, terrainY(oasisPos.x + 68, oasisPos.z + 25) - 2, oasisPos.z + 25);
  track.group.add(dome);

  const waveFlags = addFlagsAlongRoad(track, 28, 0x3b354d, [0xffa629, 0x29c7ff, 0xff5a5f]);
  const updateDust = addFloatingParticles(track, 380, 0xffdfa8, 1.1, 0.8, 14.5);

  let clock = 0;
  return (dt: number, _s?: number, _lap?: number, player?: THREE.Vector3) => {
    clock += dt;
    waveFlags(dt);
    updateDust(dt, player);
    for (let i = 0; i < rotors.length; i++) {
      rotors[i].rotation.z -= dt * (0.9 + (i % 3) * 0.2);
    }
    const pulse = 0.85 + 0.15 * Math.sin(clock * 2.2);
    beaconMat.color.setRGB(pulse, pulse * 0.9, pulse * 0.6);
  };
}

export const dunes: Circuit = {
  id: 'dunes',
  recordId: 'dunes-v1',
  name: 'Solar Dunes',
  difficulty: 'Expert',
  laps: 3,
  samples: 2048,
  smoothRadius: 20,
  gridSpacing: 20,
  gridStagger: 7,
  daySun: [-0.88, 0.28, 0.42],
  sky: {
    zenith: '#1e1648',
    mid: '#7b2d6f',
    low: '#e86f42',
    horizon: '#ffd285',
    fog: 0xe69f73,
    background: 0x6b2c68,
    sun: 0xffd08a,
    sunIntensity: 3.6,
    fill: 0xc29ae6,
    ground: 0xc77d48,
    fillIntensity: 1.48,
    shadowIntensity: 0.88,
  },
  route(p) {
    // High-speed twilight desert speedway with blistering arcs & oasis chicane
    p(0, -65, 0, -155, 0, -255);
    p(0, -395, 135, -495, 295, -495);
    p(470, -495, 620, -365, 620, -190);
    p(620, -15, 465, 50, 445, 190);
    p(425, 330, 585, 435, 530, 580);
    p(475, 725, 275, 730, 130, 660);
    p(-15, 590, -165, 700, -325, 660);
    p(-485, 620, -570, 445, -520, 295);
    p(-470, 145, -310, 160, -230, 220);
    p(-150, 280, 0, 220, 0, 120);
    p(0, 80, 0, 40, 0, 0);
  },
  altitude: s => 26 * Math.sin((s / 4163) * Math.PI * 2) + 12 * Math.sin((s / 4163) * Math.PI * 6),
  profile: [
    [0, 0, 0],
    [0.08, 0, 0],
    [0.18, 0, -0.24],
    [0.31, 0, -0.18],
    [0.43, 0, 0.22],
    [0.56, 0, -0.2],
    [0.69, 0, -0.18],
    [0.82, 0, 0.16],
    [0.92, 0, 0.1],
    [1, 0, 0],
  ],
  tunnel: [0.35, 0.382],
  checkpoint: 0.48,
  practice: [960, 1850, 2750],
  initialTime: 46,
  bonuses: [22, 26],
  fieldPace: { AT: 1.5, MT: 2.35, variation: 0.26 },
  scenery: buildDunes,
};
