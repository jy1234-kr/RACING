import * as THREE from 'three';
import { activeQuality } from './quality';
import type { SpeedwayTrack, TrackSample } from './track';

const UP = new THREE.Vector3(0, 1, 0);

export function seededRandom(seed: number) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

export function frameAt(sample: TrackSample, lateral = 0, tilted = false) {
  const base = sample.pos.clone().addScaledVector(sample.right, lateral);
  if (!tilted) {
    const yaw = Math.atan2(-sample.tangent.x, -sample.tangent.z);
    return new THREE.Matrix4().makeRotationY(yaw).setPosition(base);
  }
  return new THREE.Matrix4()
    .makeBasis(sample.right, sample.up, sample.tangent.clone().negate())
    .setPosition(base);
}

/**
 * Spatial index of track centerline samples so terrain and scenery props
 * always keep safe clearance from every section of the loop.
 */
export function buildClearanceIndex(track: SpeedwayTrack) {
  const pts: Array<{ x: number; z: number; y: number }> = [];
  const step = Math.max(1, Math.floor(track.samples.length / 160));
  for (let i = 0; i < track.samples.length; i += step) {
    const p = track.samples[i].pos;
    pts.push({ x: p.x, z: p.z, y: p.y });
  }
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  let minY = Infinity;
  for (const p of pts) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
    if (p.y < minY) minY = p.y;
  }
  const cx = (minX + maxX) * 0.5;
  const cz = (minZ + maxZ) * 0.5;
  const span = Math.max(maxX - minX, maxZ - minZ);

  function nearest(x: number, z: number) {
    let bestD2 = Infinity;
    let bestY = minY;
    for (let i = 0; i < pts.length; i++) {
      const dx = x - pts[i].x;
      const dz = z - pts[i].z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        bestY = pts[i].y;
      }
    }
    return { dist: Math.sqrt(bestD2), roadY: bestY };
  }

  return { pts, cx, cz, span, minY, nearest };
}

export interface TerrainPalette {
  low: number;
  mid: number;
  high: number;
  peak: number;
  relief: number;
  roughness?: number;
  seed?: number;
}

/**
 * Generates a continuous surrounding terrain mesh that gently dips beneath
 * the asphalt ribbon and rises into dramatic perimeter hills/peaks.
 */
export function buildSurroundingTerrain(
  track: SpeedwayTrack,
  index: ReturnType<typeof buildClearanceIndex>,
  palette: TerrainPalette
) {
  const size = index.span + 1550;
  const segs = activeQuality().terrainSegs;
  const geo = new THREE.PlaneGeometry(size, size, segs, segs);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  const colors = new Float32Array(pos.count * 3);
  const cLow = new THREE.Color(palette.low);
  const cMid = new THREE.Color(palette.mid);
  const cHigh = new THREE.Color(palette.high);
  const cPeak = new THREE.Color(palette.peak);
  const tmp = new THREE.Color();
  const seed = palette.seed ?? 17;

  const heightAt = (x: number, z: number) => {
    const n1 = Math.sin(x * 0.0041 + seed) * Math.cos(z * 0.0038 - seed * 0.7);
    const n2 = Math.sin((x + z) * 0.0087 + seed * 1.9) * 0.5;
    const n3 = Math.cos((x - z) * 0.016 - seed * 0.4) * 0.25;
    return n1 + n2 + n3;
  };

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + index.cx;
    const z = pos.getZ(i) + index.cz;
    pos.setX(i, x);
    pos.setZ(i, z);

    const { dist, roadY } = index.nearest(x, z);
    const edge = Math.max(0, dist - track.wallOffset - 8);
    const ridgeNoise = heightAt(x, z);
    const radial = Math.hypot(x - index.cx, z - index.cz) / (index.span * 0.55);
    const rim = Math.max(0, radial - 1.0) ** 1.45;
    const hill = Math.max(0, edge - 14) / 145;
    const targetY =
      roadY - 2.6 - 1.2 * Math.max(0, 1 - edge / 18) +
      palette.relief * Math.min(2.4, hill * (0.42 + 0.58 * Math.abs(ridgeNoise))) +
      rim * palette.relief * (0.95 + 0.55 * (ridgeNoise * 0.5 + 0.5));

    const blend = THREE.MathUtils.smoothstep(dist, track.wallOffset + 2, track.wallOffset + 28);
    const y = THREE.MathUtils.lerp(roadY - 3.6, targetY, blend);
    pos.setY(i, y);

    const rel = y - index.minY;
    if (rel < 8) {
      tmp.copy(cLow).lerp(cMid, THREE.MathUtils.clamp((rel + 6) / 14, 0, 1));
    } else if (rel < palette.relief * 0.95) {
      tmp.copy(cMid).lerp(cHigh, THREE.MathUtils.clamp((rel - 8) / (palette.relief * 0.85), 0, 1));
    } else {
      tmp.copy(cHigh).lerp(cPeak, THREE.MathUtils.clamp((rel - palette.relief * 0.95) / (palette.relief * 1.1), 0, 1));
    }
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  track.group.add(mesh);

  return { mesh, terrainY: (x: number, z: number) => {
    const { dist, roadY } = index.nearest(x, z);
    const edge = Math.max(0, dist - track.wallOffset - 8);
    const ridgeNoise = heightAt(x, z);
    const radial = Math.hypot(x - index.cx, z - index.cz) / (index.span * 0.55);
    const rim = Math.max(0, radial - 1.0) ** 1.45;
    const hill = Math.max(0, edge - 14) / 145;
    const targetY =
      roadY - 2.6 - 1.2 * Math.max(0, 1 - edge / 18) +
      palette.relief * Math.min(2.4, hill * (0.42 + 0.58 * Math.abs(ridgeNoise))) +
      rim * palette.relief * (0.95 + 0.55 * (ridgeNoise * 0.5 + 0.5));
    const blend = THREE.MathUtils.smoothstep(dist, track.wallOffset + 2, track.wallOffset + 28);
    return THREE.MathUtils.lerp(roadY - 3.6, targetY, blend);
  }};
}

/**
 * Generates an overhead start/finish gantry sign using procedural canvas art.
 */
export function addStartGantry(
  track: SpeedwayTrack,
  title: string,
  subtitle: string,
  colors: { pillar: number; accent: number; bg: string; stripe: string; text: string }
) {
  const sample = track.sampleAt(0);
  const frame = frameAt(sample, 0, true);
  const group = new THREE.Group();
  const span = track.wallOffset * 2 + 4.4;
  const h = 11.4;

  const pillarGeo = new THREE.BoxGeometry(1.5, h, 1.8);
  const pillarMat = new THREE.MeshStandardMaterial({ color: colors.pillar, roughness: 0.45, metalness: 0.5 });
  for (const side of [-1, 1]) {
    const pillar = new THREE.Mesh(pillarGeo, pillarMat);
    pillar.position.set(side * (span * 0.5), h * 0.5 - 0.5, 0);
    pillar.castShadow = true;
    pillar.receiveShadow = true;
    group.add(pillar);
  }

  const beamGeo = new THREE.BoxGeometry(span + 1.8, 0.9, 1.6);
  const beamMat = new THREE.MeshStandardMaterial({ color: colors.accent, roughness: 0.35, metalness: 0.45 });
  const beam = new THREE.Mesh(beamGeo, beamMat);
  beam.position.set(0, h - 1.1, 0);
  group.add(beam);

  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = colors.bg;
  ctx.fillRect(0, 0, 1024, 192);
  ctx.fillStyle = colors.stripe;
  ctx.fillRect(0, 0, 1024, 18);
  ctx.fillRect(0, 174, 1024, 18);
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#ffffff' : '#111827';
    ctx.fillRect(24 + i * 16, 26, 16, 140);
    ctx.fillRect(1024 - 24 - (i + 1) * 16, 26, 16, 140);
  }
  ctx.fillStyle = colors.text;
  ctx.font = 'italic 900 76px Arial Black, Impact, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title.toUpperCase(), 512, 84);
  ctx.fillStyle = colors.stripe;
  ctx.font = 'bold 28px Arial, sans-serif';
  ctx.fillText(subtitle.toUpperCase(), 512, 142);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const boardMat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide });
  const board = new THREE.Mesh(new THREE.BoxGeometry(span - 1.5, 4.1, 0.7), boardMat);
  board.position.set(0, h - 3.3, 0);
  group.add(board);

  // Start light pods
  const podMat = new THREE.MeshBasicMaterial({ color: colors.stripe });
  for (let i = -2; i <= 2; i++) {
    const pod = new THREE.Mesh(new THREE.CircleGeometry(0.42, 16), podMat);
    pod.position.set(i * 2.4, h - 5.6, 0.45);
    group.add(pod);
  }

  group.applyMatrix4(frame);
  track.group.add(group);
}

/**
 * Adds a sleek spectator grandstand positioned safely outside the track barrier.
 */
export function addGrandstand(
  track: SpeedwayTrack,
  s: number,
  side: -1 | 1,
  length: number,
  colors: { base: number; roof: number; stripe: number }
) {
  const sample = track.sampleAt(s);
  const lateral = side * (track.wallOffset + 12.5);
  const group = new THREE.Group();

  const base = new THREE.Mesh(
    new THREE.BoxGeometry(10, 5.5, length),
    new THREE.MeshLambertMaterial({ color: colors.base })
  );
  base.position.y = 2.5;
  base.castShadow = true;
  base.receiveShadow = true;
  group.add(base);

  // Tiered seating rows
  const stepMat = new THREE.MeshLambertMaterial({ color: colors.stripe });
  for (let r = 0; r < 4; r++) {
    const row = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.9, length - 2), stepMat);
    row.position.set(side * (r * 1.9 - 2.8), 5.6 + r * 0.85, 0);
    group.add(row);
  }

  // Canopy roof
  const roof = new THREE.Mesh(
    new THREE.BoxGeometry(13.5, 0.8, length + 2),
    new THREE.MeshStandardMaterial({ color: colors.roof, roughness: 0.4, metalness: 0.35 })
  );
  roof.position.set(side * 0.8, 11.4, 0);
  roof.rotation.z = -side * 0.14;
  roof.castShadow = true;
  group.add(roof);

  // Support columns
  const colGeo = new THREE.BoxGeometry(0.55, 6.2, 0.55);
  const colMat = new THREE.MeshStandardMaterial({ color: colors.base, metalness: 0.6, roughness: 0.4 });
  for (let i = -2; i <= 2; i++) {
    const col = new THREE.Mesh(colGeo, colMat);
    col.position.set(side * 5.2, 8.2, (i * (length - 4)) / 4);
    group.add(col);
  }

  const pos = sample.pos.clone().addScaledVector(sample.right, lateral);
  const yaw = Math.atan2(-sample.tangent.x, -sample.tangent.z);
  group.position.copy(pos);
  group.rotation.y = yaw;
  track.group.add(group);
}

/**
 * Adds trackside banner arches spaced smoothly around the loop.
 */
export function addSpanArches(
  track: SpeedwayTrack,
  count: number,
  colorA: number,
  colorB: number,
  height = 10.6,
  radius = 0.72
) {
  const span = track.wallOffset + 1.8;
  const matA = new THREE.MeshStandardMaterial({ color: colorA, roughness: 0.35, metalness: 0.3 });
  const matB = new THREE.MeshStandardMaterial({ color: colorB, roughness: 0.4, metalness: 0.2 });

  for (let i = 1; i <= count; i++) {
    const s = (track.totalLength * i) / (count + 1);
    if (s > track.tunnelEntry - 35 && s < track.tunnelExit + 35) continue;
    const sample = track.sampleAt(s);
    const frame = frameAt(sample, 0, true);
    const arch = new THREE.Group();

    const legGeo = new THREE.CylinderGeometry(radius * 0.78, radius, height, 8);
    for (const side of [-1, 1]) {
      const leg = new THREE.Mesh(legGeo, matA);
      leg.position.set(side * span, height * 0.5 - 0.5, 0);
      leg.castShadow = true;
      arch.add(leg);
    }
    const cross = new THREE.Mesh(new THREE.BoxGeometry(span * 2 + radius * 3.4, radius * 1.45, radius * 1.6), matA);
    cross.position.set(0, height - 0.2, 0);
    arch.add(cross);

    const trim = new THREE.Mesh(new THREE.BoxGeometry(span * 2 + radius * 4.2, radius * 0.55, radius * 1.9), matB);
    trim.position.set(0, height + radius * 0.7, 0);
    arch.add(trim);

    arch.applyMatrix4(frame);
    track.group.add(arch);
  }
}

/**
 * Adds a sleek ambient particle system centered around the player car.
 */
export function addFloatingParticles(
  track: SpeedwayTrack,
  count: number,
  color: number,
  size: number,
  speedY: number,
  driftX: number
) {
  const positions = new Float32Array(count * 3);
  const rand = seededRandom(count * 31 + 19);
  for (let i = 0; i < count; i++) {
    positions[i * 3] = (rand() - 0.5) * 180;
    positions[i * 3 + 1] = rand() * 55;
    positions[i * 3 + 2] = (rand() - 0.5) * 180;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  const mat = new THREE.PointsMaterial({
    color,
    size,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  track.group.add(points);

  const tmpAttr = geo.attributes.position as THREE.BufferAttribute;
  return (dt: number, anchor?: THREE.Vector3) => {
    if (anchor) {
      points.position.set(anchor.x, anchor.y - 6, anchor.z);
    }
    const arr = tmpAttr.array as Float32Array;
    for (let i = 0; i < count; i++) {
      let x = arr[i * 3] + driftX * dt;
      let y = arr[i * 3 + 1] + speedY * dt;
      if (y < -4) y = 52;
      if (y > 56) y = 0;
      if (x > 90) x = -90;
      if (x < -90) x = 90;
      arr[i * 3] = x;
      arr[i * 3 + 1] = y;
    }
    tmpAttr.needsUpdate = true;
  };
}

/**
 * Helper to place instanced rotated meshes around a circuit while staying clear of the road.
 */
export function scatterInstanced(
  track: SpeedwayTrack,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  count: number,
  index: ReturnType<typeof buildClearanceIndex>,
  terrainY: (x: number, z: number) => number,
  opts: {
    minClearance: number;
    maxSpread: number;
    scaleMin: number;
    scaleMax: number;
    tint?: (rand: () => number) => THREE.Color;
    yOffset?: number;
    seed?: number;
  }
) {
  const rand = seededRandom(opts.seed ?? 42);
  const mesh = new THREE.InstancedMesh(geo, mat, count);
  const dummy = new THREE.Object3D();
  let placed = 0;
  let attempts = 0;
  const maxAttempts = count * 12;

  while (placed < count && attempts < maxAttempts) {
    attempts++;
    const x = index.cx + (rand() - 0.5) * (index.span + opts.maxSpread);
    const z = index.cz + (rand() - 0.5) * (index.span + opts.maxSpread);
    const { dist } = index.nearest(x, z);
    if (dist < track.wallOffset + opts.minClearance) continue;

    const s = opts.scaleMin + rand() * (opts.scaleMax - opts.scaleMin);
    dummy.position.set(x, terrainY(x, z) + (opts.yOffset ?? 0) * s, z);
    dummy.rotation.set(0, rand() * Math.PI * 2, 0);
    dummy.scale.set(s, s * (0.9 + rand() * 0.22), s);
    dummy.updateMatrix();
    mesh.setMatrixAt(placed, dummy.matrix);
    if (opts.tint) mesh.setColorAt(placed, opts.tint(rand));
    placed++;
  }

  mesh.count = placed;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
  track.group.add(mesh);
  return mesh;
}

export function addFlagsAlongRoad(
  track: SpeedwayTrack,
  count: number,
  poleColor: number,
  flagColors: number[]
) {
  const poles: THREE.Object3D[] = [];
  const poleGeo = new THREE.CylinderGeometry(0.16, 0.22, 8.6, 6);
  const poleMat = new THREE.MeshStandardMaterial({ color: poleColor, metalness: 0.55, roughness: 0.35 });
  const flagGeo = new THREE.PlaneGeometry(3.4, 1.8);
  const flagMats = flagColors.map(c => new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide }));

  for (let i = 0; i < count; i++) {
    const s = (track.totalLength * i) / count;
    if (s > track.tunnelEntry - 18 && s < track.tunnelExit + 18) continue;
    const sample = track.sampleAt(s);
    const side = i % 2 === 0 ? 1 : -1;
    const pos = sample.pos.clone().addScaledVector(sample.right, side * (track.wallOffset + 2.4));

    const pole = new THREE.Mesh(poleGeo, poleMat);
    pole.position.copy(pos).addScaledVector(UP, 4.1);
    track.group.add(pole);

    const flag = new THREE.Mesh(flagGeo, flagMats[i % flagMats.length]);
    flag.position.copy(pos).addScaledVector(UP, 7.2);
    flag.position.x += 1.65;
    track.group.add(flag);
    poles.push(flag);
  }

  let clock = 0;
  return (dt: number) => {
    clock += dt;
    for (let i = 0; i < poles.length; i++) {
      poles[i].rotation.y = Math.sin(clock * 2.8 + i * 0.7) * 0.28;
    }
  };
}
