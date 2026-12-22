import * as THREE from 'three';
import type { Player, Property } from './types';

/*
  ASTERON megacity renderer.
  Layout MUST match the database seed exactly:
   - grand gold avenue: x=16 / y=16
   - old town (<=15): streets at 4 and 12
   - new districts (>=17): streets every 4 tiles from 18
   - parks: 19-21x19-21, 27-28x39-40, 35-36x27-28, 43-44x19-20
*/

const GRID = 48;
const OLD_ROADS = [4, 12];

function isRoad(x: number, y: number): boolean {
  if (x === 16 || y === 16) return true;
  if (x <= 15 && y <= 15) return OLD_ROADS.includes(x) || OLD_ROADS.includes(y);
  if (x >= 17 && (x - 18) % 4 === 0) return true;
  if (y >= 17 && (y - 18) % 4 === 0) return true;
  return false;
}

function isPark(x: number, y: number): boolean {
  return (
    (x >= 19 && x <= 21 && y >= 19 && y <= 21) ||
    (x >= 27 && x <= 28 && y >= 39 && y <= 40) ||
    (x >= 35 && x <= 36 && y >= 27 && y <= 28) ||
    (x >= 43 && x <= 44 && y >= 19 && y <= 20)
  );
}

function isAvenue(x: number, y: number): boolean {
  return x === 16 || y === 16;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TYPE_BASE: Record<string, { h: number; variance: number; color: number }> = {
  villa: { h: 0.5, variance: 0.25, color: 0x9fd4a8 },
  shop: { h: 0.85, variance: 0.35, color: 0xd8b45a },
  apartment: { h: 2.0, variance: 0.9, color: 0x7d9cc8 },
  business: { h: 3.0, variance: 0.8, color: 0x5fbfb2 },
  skyscraper: { h: 5.2, variance: 1.8, color: 0x9aa8c8 },
  mall: { h: 1.5, variance: 0.3, color: 0xe0926a },
};

function makeWindowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#0d1526';
  ctx.fillRect(0, 0, 64, 128);
  const rnd = mulberry32(7);
  for (let row = 0; row < 24; row++) {
    for (let col = 0; col < 8; col++) {
      if (rnd() > 0.42) {
        const warm = rnd() > 0.3;
        ctx.fillStyle = warm ? '#f4d47e' : '#bcd4f7';
        ctx.globalAlpha = 0.35 + rnd() * 0.6;
        ctx.fillRect(3 + col * 7.5, 4 + row * 5, 4, 2.6);
      }
    }
  }
  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function makeLabel(text: string, mine: boolean): THREE.Sprite {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = mine ? 'rgba(40,29,4,0.94)' : 'rgba(7,12,26,0.86)';
  ctx.beginPath();
  ctx.roundRect(2, 2, 252, 60, 14);
  ctx.fill();
  ctx.strokeStyle = mine ? '#ffd76a' : 'rgba(212,175,55,0.5)';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = mine ? '#ffd76a' : '#c9d4ea';
  ctx.font = 'bold 25px Manrope, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text.slice(0, 15), 128, 33);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true })
  );
  sprite.scale.set(1.9, 0.48, 1);
  sprite.renderOrder = 10;
  return sprite;
}

export interface CityHandle {
  focus(x: number, y: number): void;
  dispose(): void;
}

export interface CityOptions {
  myPlayerId: string | null;
  onPropertyClick: (prop: Property) => void;
}

export function createCity(
  container: HTMLElement,
  properties: Property[],
  players: Player[],
  opts: CityOptions
): CityHandle {
  const width = container.clientWidth;
  const height = container.clientHeight;
  const rnd = mulberry32(1337);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x04081a);
  scene.fog = new THREE.Fog(0x04081a, 55, 150);

  const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 400);

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(width, height);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  container.appendChild(renderer.domElement);

  // ---- lighting: cool night city with warm gold accents ----
  scene.add(new THREE.HemisphereLight(0x2a3d66, 0x0a0f1e, 0.85));
  const moon = new THREE.DirectionalLight(0xcfd8ee, 0.85);
  moon.position.set(35, 60, 25);
  scene.add(moon);
  const goldSun = new THREE.DirectionalLight(0xffdf9e, 0.5);
  goldSun.position.set(-30, 40, -35);
  scene.add(goldSun);

  // ---- ground plate ----
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(GRID + 3, GRID + 3),
    new THREE.MeshStandardMaterial({ color: 0x060b19, roughness: 1 })
  );
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(GRID / 2 - 0.5, -0.12, GRID / 2 - 0.5);
  scene.add(ground);

  // gold frame around the whole city
  const frameMat = new THREE.MeshStandardMaterial({
    color: 0xd4af37,
    metalness: 0.75,
    roughness: 0.3,
    emissive: 0x2c2005,
  });
  const frameLen = GRID + 2.4;
  for (const [fx, fz, sx, sz] of [
    [GRID / 2 - 0.5, -1.1, frameLen, 0.16],
    [GRID / 2 - 0.5, GRID - 0.1, frameLen, 0.16],
    [-1.1, GRID / 2 - 0.5, 0.16, frameLen],
    [GRID - 0.1, GRID / 2 - 0.5, 0.16, frameLen],
  ] as Array<[number, number, number, number]>) {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(sx, 0.2, sz), frameMat);
    bar.position.set(fx, 0.02, fz);
    scene.add(bar);
  }

  // ---- static tile layout ----
  const tilePositions: Array<{ x: number; y: number; kind: 'road' | 'park' | 'block' }> = [];
  for (let x = 0; x < GRID; x++) {
    for (let y = 0; y < GRID; y++) {
      if (isRoad(x, y)) tilePositions.push({ x, y, kind: 'road' });
      else if (isPark(x, y)) tilePositions.push({ x, y, kind: 'park' });
      else tilePositions.push({ x, y, kind: 'block' });
    }
  }

  const boxGeo = new THREE.BoxGeometry(1, 1, 1);

  // instanced helper
  function instanced(
    geo: THREE.BufferGeometry,
    mat: THREE.Material,
    count: number,
    setup: (i: number) => { pos: [number, number, number]; scale: [number, number, number]; color?: number }
  ): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const s = setup(i);
      dummy.position.set(...s.pos);
      dummy.scale.set(...s.scale);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      if (s.color !== undefined) {
        col.setHex(s.color);
        mesh.setColorAt(i, col);
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    return mesh;
  }

  // block/park/road ground tiles
  const nonRoad = tilePositions.filter((t) => t.kind !== 'block');
  const blocks = tilePositions.filter((t) => t.kind === 'block');
  const tileMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92 });
  const tileMesh = instanced(
    boxGeo,
    tileMat,
    tilePositions.length,
    (i) => {
      const t = tilePositions[i];
      let color = 0x151f38;
      if (t.kind === 'road') {
        color = isAvenue(t.x, t.y) ? 0x232c44 : 0x1a2233;
      } else if (t.kind === 'park') {
        color = 0x2c5c39;
      } else if (t.x <= 15 && t.y <= 15) {
        color = 0x1b2542;
      } else if (t.x >= 17 && t.x <= 31 && t.y >= 17 && t.y <= 31) {
        color = 0x223049;
      } else if (t.y >= 32) {
        color = 0x1c2c28;
      } else if (t.x >= 32) {
        color = 0x202a44;
      }
      return { pos: [t.x, -0.04, t.y] as [number, number, number], scale: [0.98, 0.1, 0.98] as [number, number, number], color };
    }
  );
  void nonRoad;
  scene.add(tileMesh);

  // avenue center lines (gold studs)
  const avenueTiles = tilePositions.filter((t) => t.kind === 'road' && isAvenue(t.x, t.y));
  const lineMat = new THREE.MeshStandardMaterial({ color: 0xd4af37, emissive: 0x6a4d08, roughness: 0.4 });
  scene.add(
    instanced(boxGeo, lineMat, avenueTiles.length, (i) => ({
      pos: [avenueTiles[i].x, 0.03, avenueTiles[i].y] as [number, number, number],
      scale: [0.5, 0.03, 0.06] as [number, number, number],
    }))
  );
  // regular road dashes
  const plainRoad = tilePositions.filter((t) => t.kind === 'road' && !isAvenue(t.x, t.y));
  scene.add(
    instanced(boxGeo, new THREE.MeshStandardMaterial({ color: 0x39435c, roughness: 0.7 }), plainRoad.length, (i) => {
      const t = plainRoad[i];
      const horiz = OLD_ROADS.includes(t.y) || (t.y >= 17 && (t.y - 18) % 4 === 0);
      return {
        pos: [t.x, 0.03, t.y] as [number, number, number],
        scale: horiz ? ([0.4, 0.03, 0.05] as [number, number, number]) : ([0.05, 0.03, 0.4] as [number, number, number]),
      };
    })
  );

  // sidewalks: light rim around CBD plaza
  const plazaTiles = blocks.filter((t) => Math.abs(t.x - 24) + Math.abs(t.y - 24) <= 5);
  scene.add(
    instanced(boxGeo, new THREE.MeshStandardMaterial({ color: 0x39456a, roughness: 0.85 }), plazaTiles.length, (i) => ({
      pos: [plazaTiles[i].x, 0.02, plazaTiles[i].y] as [number, number, number],
      scale: [0.98, 0.06, 0.98] as [number, number, number],
    }))
  );

  // ---- buildings ----
  const buildable = properties.filter((p) => !isRoad(p.grid_x, p.grid_y) && !isPark(p.grid_x, p.grid_y));
  const bodyMat = new THREE.MeshStandardMaterial({
    map: makeWindowTexture(),
    emissiveMap: makeWindowTexture(),
    emissive: 0xffe9b0,
    emissiveIntensity: 0.5,
    roughness: 0.55,
    metalness: 0.15,
  });
  const bodies = new THREE.InstancedMesh(boxGeo, bodyMat, buildable.length);
  const roofs = new THREE.InstancedMesh(boxGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.35, roughness: 0.4 }), buildable.length);
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  const propByIndex: Property[] = [];
  const heights: number[] = [];

  buildable.forEach((prop, i) => {
    const meta = TYPE_BASE[prop.building_type];
    const centrality = 1 - (Math.abs(prop.grid_x - 24) + Math.abs(prop.grid_y - 24)) / 60;
    const h = (meta.h + rnd() * meta.variance + (prop.building_type === 'skyscraper' ? centrality * 1.6 : 0)) * (0.82 + prop.level * 0.1);
    heights.push(h);

    const w = prop.building_type === 'mall' ? 1.35 : prop.building_type === 'villa' ? 0.68 : 0.82;
    dummy.position.set(prop.grid_x, h / 2, prop.grid_y);
    dummy.scale.set(w, h, w);
    dummy.updateMatrix();
    bodies.setMatrixAt(i, dummy.matrix);
    // tint by type, dimmer for unowned (still for sale)
    const owned = prop.owner_id !== null;
    col.setHex(meta.color);
    if (!owned) col.multiplyScalar(0.45);
    bodies.setColorAt(i, col);
    propByIndex.push(prop);

    dummy.position.set(prop.grid_x, h + 0.06, prop.grid_y);
    dummy.scale.set(w * 1.06, 0.12, w * 1.06);
    dummy.updateMatrix();
    roofs.setMatrixAt(i, dummy.matrix);
    col.setHex(prop.owner_id === opts.myPlayerId ? 0xffd76a : owned ? 0xcdd6e8 : 0x2c3a60);
    roofs.setColorAt(i, col);
  });
  bodies.instanceMatrix.needsUpdate = true;
  if (bodies.instanceColor) bodies.instanceColor.needsUpdate = true;
  roofs.instanceMatrix.needsUpdate = true;
  if (roofs.instanceColor) roofs.instanceColor.needsUpdate = true;
  scene.add(bodies);
  scene.add(roofs);

  // crowns + antennas for tall buildings
  const tallIdx = buildable
    .map((p, i) => ({ p, i }))
    .filter(({ p }) => p.building_type === 'skyscraper' || p.building_type === 'business');
  scene.add(
    instanced(boxGeo, new THREE.MeshStandardMaterial({ color: 0x3a4a78, metalness: 0.5, roughness: 0.35 }), tallIdx.length, (i) => {
      const { p, i: bi } = tallIdx[i];
      const h = heights[bi];
      return {
        pos: [p.grid_x, h + 0.22, p.grid_y] as [number, number, number],
        scale: [0.4, 0.28, 0.4] as [number, number, number],
      };
    })
  );
  const antennaGeo = new THREE.CylinderGeometry(0.02, 0.02, 0.9, 6);
  const antennaMat = new THREE.MeshStandardMaterial({ color: 0xd4af37, emissive: 0x8a6a10, emissiveIntensity: 0.9 });
  scene.add(
    instanced(antennaGeo, antennaMat, tallIdx.length, (i) => {
      const { p, i: bi } = tallIdx[i];
      return {
        pos: [p.grid_x, heights[bi] + 0.75, p.grid_y] as [number, number, number],
        scale: [1, 1, 1] as [number, number, number],
      };
    })
  );

  // mall landmark: gold dome
  const mallProp = buildable.find((p) => p.custom_name === 'Galaxy Mall');
  if (mallProp) {
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(0.75, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0xf2d472, metalness: 0.85, roughness: 0.25, emissive: 0x5a3f06 })
    );
    dome.position.set(mallProp.grid_x, TYPE_BASE.mall.h * (0.82 + mallProp.level * 0.1) + 0.1, mallProp.grid_y);
    scene.add(dome);
  }

  // ---- park trees + fountain ----
  const parkTiles = tilePositions.filter((t) => t.kind === 'park');
  const treeSpots: Array<[number, number]> = [];
  for (const t of parkTiles) {
    treeSpots.push([t.x + (rnd() - 0.5) * 0.5, t.y + (rnd() - 0.5) * 0.5]);
    if (rnd() > 0.4) treeSpots.push([t.x + (rnd() - 0.5) * 0.6, t.y + (rnd() - 0.5) * 0.6]);
  }
  // trees along grand avenue sidewalks
  for (let k = 2; k < GRID - 2; k += 3) {
    treeSpots.push([15.4, k]);
    treeSpots.push([16.6, k]);
    treeSpots.push([k, 15.4]);
    treeSpots.push([k, 16.6]);
  }
  const trunkGeo = new THREE.CylinderGeometry(0.05, 0.07, 0.4, 6);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5a4228, roughness: 0.9 });
  const leafGeo = new THREE.SphereGeometry(0.26, 8, 6);
  const leafMat = new THREE.MeshStandardMaterial({ color: 0x3e7a4a, roughness: 0.85 });
  scene.add(
    instanced(trunkGeo, trunkMat, treeSpots.length, (i) => ({
      pos: [treeSpots[i][0], 0.2, treeSpots[i][1]] as [number, number, number],
      scale: [1, 1, 1] as [number, number, number],
    }))
  );
  scene.add(
    instanced(leafGeo, leafMat, treeSpots.length, (i) => {
      const s = 0.8 + rnd() * 0.5;
      return {
        pos: [treeSpots[i][0], 0.55, treeSpots[i][1]] as [number, number, number],
        scale: [s, s * 1.25, s] as [number, number, number],
        color: rnd() > 0.5 ? 0x3e7a4a : 0x4c8a52,
      };
    })
  );

  const fountainBase = new THREE.Mesh(
    new THREE.CylinderGeometry(0.85, 0.95, 0.22, 24),
    new THREE.MeshStandardMaterial({ color: 0x39456a, roughness: 0.6 })
  );
  fountainBase.position.set(20, 0.12, 20);
  scene.add(fountainBase);
  const water = new THREE.Mesh(
    new THREE.CylinderGeometry(0.72, 0.72, 0.1, 24),
    new THREE.MeshStandardMaterial({ color: 0x4a9fd8, emissive: 0x1a4a7a, roughness: 0.15, metalness: 0.4 })
  );
  water.position.set(20, 0.24, 20);
  scene.add(water);

  // ---- streetlights ----
  const lightSpots: Array<[number, number]> = [];
  for (const t of tilePositions) {
    if (t.kind !== 'road') continue;
    if ((t.x + t.y * 3) % 6 !== 0) continue;
    const offset = 0.42;
    if (isAvenue(t.x, t.y)) {
      if (t.x === 16) lightSpots.push([t.x - offset, t.y]);
      else lightSpots.push([t.x, t.y - offset]);
    } else {
      lightSpots.push([t.x + offset, t.y + offset]);
    }
  }
  const poleGeo = new THREE.CylinderGeometry(0.025, 0.035, 0.85, 5);
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x2a3450, roughness: 0.6, metalness: 0.4 });
  const headGeo = new THREE.SphereGeometry(0.07, 8, 6);
  const headMat = new THREE.MeshStandardMaterial({ color: 0xffe9b0, emissive: 0xffd76a, emissiveIntensity: 2.2 });
  scene.add(
    instanced(poleGeo, poleMat, lightSpots.length, (i) => ({
      pos: [lightSpots[i][0], 0.42, lightSpots[i][1]] as [number, number, number],
      scale: [1, 1, 1] as [number, number, number],
    }))
  );
  scene.add(
    instanced(headGeo, headMat, lightSpots.length, (i) => ({
      pos: [lightSpots[i][0], 0.88, lightSpots[i][1]] as [number, number, number],
      scale: [1, 1, 1] as [number, number, number],
    }))
  );

  // ---- traffic ----
  interface Car {
    axis: 'v' | 'h';
    coord: number;
    lane: number;
    dir: 1 | -1;
    speed: number;
    t: number;
    color: number;
  }
  const roadCoordsV: number[] = [16, ...OLD_ROADS];
  for (let k = 18; k < GRID; k += 4) roadCoordsV.push(k);
  const carColors = [0xd8dee9, 0xc7a24a, 0x6a8fd8, 0x8a5fd8, 0xd86a6a, 0x5abf9a];
  const cars: Car[] = [];
  for (let i = 0; i < 90; i++) {
    const axis: 'v' | 'h' = rnd() > 0.5 ? 'v' : 'h';
    const coords = roadCoordsV;
    const coord = coords[Math.floor(rnd() * coords.length)];
    cars.push({
      axis,
      coord,
      lane: rnd() > 0.5 ? 0.2 : -0.2,
      dir: rnd() > 0.5 ? 1 : -1,
      speed: 2.2 + rnd() * 2.5,
      t: rnd() * GRID,
      color: carColors[Math.floor(rnd() * carColors.length)],
    });
  }
  const carMesh = new THREE.InstancedMesh(
    boxGeo,
    new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.6, roughness: 0.3, emissive: 0x1a1a2a }),
    cars.length
  );
  cars.forEach((c, i) => {
    col.setHex(c.color);
    carMesh.setColorAt(i, col);
  });
  if (carMesh.instanceColor) carMesh.instanceColor.needsUpdate = true;
  scene.add(carMesh);

  function updateCars(dt: number): void {
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i];
      c.t += c.speed * c.dir * dt;
      if (c.t > GRID + 2) c.t = -2;
      if (c.t < -2) c.t = GRID + 2;
      if (c.axis === 'v') dummy.position.set(c.coord + c.lane, 0.14, c.t);
      else dummy.position.set(c.t, 0.14, c.coord + c.lane);
      dummy.rotation.y = c.axis === 'v' ? (c.dir === 1 ? 0 : Math.PI) : c.dir === 1 ? Math.PI / 2 : -Math.PI / 2;
      dummy.scale.set(0.16, 0.1, 0.3);
      dummy.updateMatrix();
      carMesh.setMatrixAt(i, dummy.matrix);
    }
    carMesh.instanceMatrix.needsUpdate = true;
  }

  // ---- owner labels ----
  const ownerName = new Map(players.map((p) => [p.id, p.custom_name || p.username] as const));
  buildable.forEach((prop, i) => {
    if (!prop.owner_id && !prop.custom_name) return;
    const mine = prop.owner_id === opts.myPlayerId;
    const label = prop.custom_name || `@${ownerName.get(prop.owner_id!) || 'player'}`;
    const sprite = makeLabel(label, mine);
    sprite.position.set(prop.grid_x, heights[i] + 0.65, prop.grid_y);
    scene.add(sprite);
  });

  // ---- smooth camera controls ----
  const desired = { tx: 24, tz: 24, dist: 34, yaw: Math.PI / 4, pitch: 0.95 };
  const current = { ...desired };
  const MIN_DIST = 7;
  const MAX_DIST = 70;

  function applyCamera(): void {
    const y = Math.sin(current.pitch) * current.dist;
    const r = Math.cos(current.pitch) * current.dist;
    camera.position.set(
      current.tx + Math.sin(current.yaw) * r,
      y,
      current.tz + Math.cos(current.yaw) * r
    );
    camera.lookAt(current.tx, 0, current.tz);
  }

  const pointers = new Map<number, { x: number; y: number }>();
  let pinchStartDist = 0;
  let pinchStartCam = 0;
  let downPos: { x: number; y: number } | null = null;
  let moved = false;

  function onPointerDown(e: PointerEvent): void {
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 1) downPos = { x: e.clientX, y: e.clientY };
    moved = false;
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      pinchStartDist = Math.hypot(a.x - b.x, a.y - b.y);
      pinchStartCam = desired.dist;
    }
  }

  function onPointerMove(e: PointerEvent): void {
    const prev = pointers.get(e.pointerId);
    if (!prev) return;
    const dx = e.clientX - prev.x;
    const dy = e.clientY - prev.y;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (Math.abs(dx) + Math.abs(dy) > 1) moved = true;

    if (pointers.size === 1) {
      const s = current.dist * 0.0011;
      const fx = -Math.sin(current.yaw);
      const fz = -Math.cos(current.yaw);
      const rx = Math.cos(current.yaw);
      const rz = -Math.sin(current.yaw);
      desired.tx += (-dx * rx + dy * fx) * s;
      desired.tz += (-dx * rz + dy * fz) * s;
      const lim = GRID + 6;
      desired.tx = Math.max(-6, Math.min(lim, desired.tx));
      desired.tz = Math.max(-6, Math.min(lim, desired.tz));
    } else if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinchStartDist > 0 && d > 0) {
        desired.dist = Math.max(MIN_DIST, Math.min(MAX_DIST, pinchStartCam * (pinchStartDist / d)));
      }
    }
  }

  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();

  function onPointerUp(e: PointerEvent): void {
    const had = pointers.delete(e.pointerId);
    if (pointers.size < 2) pinchStartDist = 0;
    if (had && !moved && downPos && pointers.size === 0) {
      const rect = renderer.domElement.getBoundingClientRect();
      ndc.x = ((downPos.x - rect.left) / rect.width) * 2 - 1;
      ndc.y = -((downPos.y - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(ndc, camera);
      const hits = raycaster.intersectObject(bodies, false);
      if (hits.length > 0 && hits[0].instanceId !== undefined) {
        const prop = propByIndex[hits[0].instanceId];
        if (prop) opts.onPropertyClick(prop);
      }
      downPos = null;
    }
  }

  function onWheel(e: WheelEvent): void {
    e.preventDefault();
    desired.dist = Math.max(MIN_DIST, Math.min(MAX_DIST, desired.dist + e.deltaY * 0.03));
  }

  const el = renderer.domElement;
  el.style.touchAction = 'none';
  el.addEventListener('pointerdown', onPointerDown);
  el.addEventListener('pointermove', onPointerMove);
  el.addEventListener('pointerup', onPointerUp);
  el.addEventListener('pointercancel', onPointerUp);
  el.addEventListener('wheel', onWheel, { passive: false });

  // ---- render loop ----
  let raf = 0;
  let last = performance.now();
  function animate(now: number): void {
    raf = requestAnimationFrame(animate);
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    const k = 1 - Math.pow(0.001, dt);
    current.tx += (desired.tx - current.tx) * k;
    current.tz += (desired.tz - current.tz) * k;
    current.dist += (desired.dist - current.dist) * k;
    current.yaw += (desired.yaw - current.yaw) * k;
    current.pitch += (desired.pitch - current.pitch) * k;
    applyCamera();
    updateCars(dt);
    renderer.render(scene, camera);
  }
  raf = requestAnimationFrame(animate);

  function focus(x: number, y: number): void {
    desired.tx = x;
    desired.tz = y;
    desired.dist = Math.min(desired.dist, 14);
  }

  function dispose(): void {
    cancelAnimationFrame(raf);
    el.removeEventListener('pointerdown', onPointerDown);
    el.removeEventListener('pointermove', onPointerMove);
    el.removeEventListener('pointerup', onPointerUp);
    el.removeEventListener('pointercancel', onPointerUp);
    el.removeEventListener('wheel', onWheel);
    scene.traverse((obj) => {
      const mesh = obj as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const mat = mesh.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
      else mat?.dispose();
    });
    renderer.dispose();
    if (el.parentElement === container) container.removeChild(el);
  }

  return { focus, dispose };
}
