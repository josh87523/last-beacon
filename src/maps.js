const catmull = (a, b, c, d, t) =>
  0.5 *
  (2 * b +
    (-a + c) * t +
    (2 * a - 5 * b + 4 * c - d) * t * t +
    (-a + 3 * b - 3 * c + d) * t * t * t);

export function sampleCatmullPath(knots, stepsPerSeg = 32) {
  const points = [];
  for (let i = 0; i < knots.length - 1; i++) {
    for (let j = 0; j < stepsPerSeg; j++) {
      const t = j / stepsPerSeg;
      const a = knots[Math.max(0, i - 1)];
      const b = knots[i];
      const c = knots[i + 1];
      const d = knots[Math.min(knots.length - 1, i + 2)];
      points.push({
        x: catmull(a[0], b[0], c[0], d[0], t),
        z: catmull(a[1], b[1], c[1], d[1], t),
      });
    }
  }
  const last = knots.at(-1);
  points.push({ x: last[0], z: last[1] });
  let total = 0;
  for (let i = 0; i < points.length; i++) {
    if (i) total += Math.hypot(points[i].x - points[i - 1].x, points[i].z - points[i - 1].z);
    points[i].d = total;
  }
  return Object.freeze({
    knots: Object.freeze(knots.map((k) => Object.freeze([...k]))),
    points: Object.freeze(points),
    length: total,
  });
}

export function pathPositionOn(pathObj, d) {
  const pts = pathObj.points;
  const total = pathObj.length;
  const clamped = Math.max(0, Math.min(d, total));
  let lo = 0;
  let hi = pts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (pts[mid].d < clamped) lo = mid + 1;
    else hi = mid;
  }
  const b = pts[lo];
  const a = pts[Math.max(0, lo - 1)];
  const t = b.d === a.d ? 0 : (clamped - a.d) / (b.d - a.d);
  return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t };
}

export function roadDistanceForPaths(paths, x, z) {
  let minD = Infinity;
  for (const path of paths) {
    const pts = path.points;
    for (let i = 0; i < pts.length; i++) {
      const d = Math.hypot(pts[i].x - x, pts[i].z - z);
      if (d < minD) minD = d;
    }
  }
  return minD;
}

export function isPointOnIsland(islands, x, z, margin = 0) {
  for (const isl of islands) {
    const rx = Math.max(0.5, isl.rx + margin);
    const rz = Math.max(0.5, isl.rz + margin);
    const dx = x - isl.cx;
    const dz = z - isl.cz;
    if ((dx * dx) / (rx * rx) + (dz * dz) / (rz * rz) <= 1) return true;
  }
  return false;
}

export function clampPointToMap(mapDef, x, z) {
  const margin = -0.8;
  // Valid if inside any landmass (with shore margin matching 9.8 / 8.7 on classic)
  if (isPointOnIsland(mapDef.islands, x, z, margin)) {
    return { x, z };
  }
  const hasBridges = (mapDef.bridges?.length || 0) > 0;
  let bestX = x;
  let bestZ = z;
  let bestDist = Infinity;
  if (hasBridges) {
    for (const path of mapDef.paths) {
      for (const p of path.points) {
        const d = Math.hypot(p.x - x, p.z - z);
        if (d < bestDist) {
          bestDist = d;
          bestX = p.x;
          bestZ = p.z;
        }
      }
    }
    if (bestDist <= 0.85) return { x, z };
  }

  // Project back toward nearest landmass edge or nearest bridge point
  let projX = bestX;
  let projZ = bestZ;
  let projDist = hasBridges ? bestDist : Infinity;
  for (const isl of mapDef.islands) {
    const rx = Math.max(0.6, isl.rx + margin);
    const rz = Math.max(0.6, isl.rz + margin);
    const dx = x - isl.cx;
    const dz = z - isl.cz;
    const q = Math.hypot(dx / rx, dz / rz) || 1;
    const cx = isl.cx + dx / q;
    const cz = isl.cz + dz / q;
    const d = Math.hypot(cx - x, cz - z);
    if (d < projDist) {
      projDist = d;
      projX = cx;
      projZ = cz;
    }
  }
  return { x: projX, z: projZ };
}

function freezePads(raw) {
  return Object.freeze(raw.map((p, id) => Object.freeze({ ...p, id })));
}

const classicPaths = Object.freeze([
  sampleCatmullPath(
    [
      [-7.7, 7.6],
      [-7.1, 4.6],
      [-6.4, 1.6],
      [-3.2, 0.4],
      [-0.3, 2.1],
      [2.7, 1.2],
      [3, -1.8],
      [0.5, -3.7],
      [1.8, -5.7],
      [5, -6.2],
    ],
    32,
  ),
]);

const fortressPaths = Object.freeze([
  sampleCatmullPath(
    [
      [8.6, -4.2],
      [6.8, -3.4],
      [5.0, -2.0],
      [2.1, -1.6],
      [-1.3, -1.3],
      [-2.8, -2.3],
      [-4.6, -3.8],
      [-6.4, -5.1],
    ],
    24,
  ),
  sampleCatmullPath(
    [
      [6.2, 6.4],
      [4.2, 5.6],
      [2.2, 4.6],
      [0.2, 2.4],
      [-1.3, -1.3],
      [-2.8, -2.3],
      [-4.6, -3.8],
      [-6.4, -5.1],
    ],
    24,
  ),
]);

const shipwreckPaths = Object.freeze([
  sampleCatmullPath(
    [
      [-8.6, 5.0],
      [-6.2, 4.0],
      [-3.7, 2.6],
      [-0.7, 1.3],
      [1.9, -0.4],
      [4.1, -2.3],
      [6.5, -4.3],
    ],
    24,
  ),
  sampleCatmullPath(
    [
      [-6.5, -4.6],
      [-4.1, -2.9],
      [-1.5, -1.0],
      [-0.7, 1.3],
      [1.9, -0.4],
      [4.1, -2.3],
      [6.5, -4.3],
    ],
    24,
  ),
]);

const ghostPaths = Object.freeze([
  sampleCatmullPath(
    [
      [-7.6, -5.2],
      [-5.1, -3.5],
      [-1.6, -5.5],
      [3.1, -5.0],
      [6.4, -1.8],
      [6.6, 2.0],
      [5.5, 4.1],
    ],
    24,
  ),
  sampleCatmullPath(
    [
      [-7.6, -5.2],
      [-5.1, -3.5],
      [-5.6, 0.8],
      [-3.3, 4.6],
      [0.8, 5.5],
      [3.6, 4.9],
      [5.0, 4.4],
    ],
    24,
  ),
]);

export const MAPS = Object.freeze({
  classic: Object.freeze({
    id: 'classic',
    name: '守望者浅滩',
    subtitle: '经典原岛 · 单路 S 弯',
    summary: '单一圆形绿岛与经典 S 形沙路，右上角守望者灯塔居中控场，稳健耐打。',
    archetype: '单路 S 弯',
    entryLabels: Object.freeze(['潮汐入口 ↗']),
    lighthouse: Object.freeze({ x: 5, z: -6.8, style: 'classic' }),
    islands: Object.freeze([
      Object.freeze({ cx: 0, cz: 0, rx: 10.6, rz: 9.5, biome: 'classic', y: 0, organic: true }),
    ]),
    paths: classicPaths,
    bridges: Object.freeze([]),
    gate: null,
    pads: freezePads([
      { x: -5.25, z: 3.7, kind: 'land' },
      { x: -8.3, z: 1.4, kind: 'land' },
      { x: -4.5, z: -1.25, kind: 'land' },
      { x: -2.1, z: 3.45, kind: 'land' },
      { x: 0.25, z: 0.1, kind: 'land' },
      { x: 4.65, z: 2.1, kind: 'land' },
      { x: 4.7, z: -1.6, kind: 'land' },
      { x: -1.25, z: -3.35, kind: 'land' },
      { x: 2.7, z: -4.1, kind: 'land' },
      { x: 4.3, z: -8.6, kind: 'land' },
    ]),
    spawnShips: Object.freeze([
      Object.freeze({ model: 'ship-pirate-large', x: -13.6, y: -0.28, z: 11.4, rotY: 2.35, scale: 0.46 }),
      Object.freeze({ model: 'ship-ghost', x: 13.8, y: -0.32, z: -10.8, rotY: -0.9, scale: 0.44, ghost: true }),
      Object.freeze({ model: 'ship-wreck', x: -11.4, y: -0.38, z: -3.6, rotY: 0.75, rotZ: 0.14, scale: 0.42, static: true }),
    ]),
    harborAnchors: Object.freeze([
      Object.freeze({ x: -10.8, z: 3.4, rotY: 0.6 }),
      Object.freeze({ x: -1.8, z: 11.2, rotY: 0.1 }),
      Object.freeze({ x: 10.2, z: 4.4, rotY: -0.8 }),
      Object.freeze({ x: 11.2, z: -3.8, rotY: -2.1 }),
    ]),
    escortLane: Object.freeze({
      from: Object.freeze({ x: -15.5, z: 12.6 }),
      to: Object.freeze({ x: 15.5, z: 10.2 }),
    }),
  }),

  'fortress-bay': Object.freeze({
    id: 'fortress-bay',
    name: '断礁要塞湾',
    subtitle: '三岛断礁 · 双路栈桥合围',
    summary: '三座断礁被浅海航道隔开，海盗船与幽灵船分进合击，经海上木栈桥汇入左上蓝顶石堡灯塔前的城门（13 座可建造基座）。',
    archetype: '双路汇流 · 13基座',
    entryLabels: Object.freeze(['北路 · 海盗船 ↙', '南路 · 幽灵船 ↖']),
    lighthouse: Object.freeze({ x: -6.8, z: -5.5, style: 'fortress' }),
    islands: Object.freeze([
      Object.freeze({ cx: -5.3, cz: -4.0, rx: 4.3, rz: 3.5, biome: 'rock', y: 0.12 }),
      Object.freeze({ cx: 5.8, cz: -3.0, rx: 3.8, rz: 3.0, biome: 'sand', y: 0 }),
      Object.freeze({ cx: 3.5, cz: 5.0, rx: 4.3, rz: 2.6, biome: 'sandRock', y: 0 }),
      Object.freeze({ cx: 0.9, cz: 0.65, rx: 1.35, rz: 1.25, biome: 'rock', y: 0.08 }),
    ]),
    paths: fortressPaths,
    bridges: Object.freeze([
      Object.freeze({ from: [3.2, -1.6], to: [-1.4, -1.3] }),
      Object.freeze({ from: [1.6, 3.8], to: [-1.3, -1.0] }),
    ]),
    gate: Object.freeze({ x: -2.8, z: -2.3, rotY: 0.72 }),
    pads: freezePads([
      { x: -3.8, z: -4.9, kind: 'stone' },
      { x: -4.6, z: -1.5, kind: 'stone' },
      { x: -1.9, z: -4.1, kind: 'stone' },
      { x: 0.9, z: 0.65, kind: 'islet' },
      { x: 1.2, z: -3.4, kind: 'stilt' },
      { x: -2.2, z: 1.2, kind: 'stilt' },
      { x: 2.7, z: 2.4, kind: 'stilt' },
      { x: 6.2, z: -5.0, kind: 'land' },
      { x: 4.5, z: 3.9, kind: 'land' },
      { x: 4.4, z: 0.1, kind: 'stilt' },
      { x: 7.5, z: -1.6, kind: 'land' },
      { x: 6.4, z: 4.4, kind: 'land' },
      { x: 1.0, z: 6.2, kind: 'land' },
    ]),
    spawnShips: Object.freeze([
      Object.freeze({ model: 'ship-pirate-large', x: 10.6, y: -0.26, z: -5.0, rotY: -1.9, scale: 0.45 }),
      Object.freeze({ model: 'ship-ghost', x: 8.4, y: -0.28, z: 8.2, rotY: -2.4, scale: 0.43, alwaysVisible: true }),
      Object.freeze({ model: 'boat-row-large', x: 6.8, y: -0.22, z: 7.2, rotY: 0.9, scale: 0.55 }),
    ]),
    harborAnchors: Object.freeze([
      Object.freeze({ x: -9.8, z: 1.4, rotY: 0.8 }),
      Object.freeze({ x: -4.8, z: 6.6, rotY: 0.3 }),
      Object.freeze({ x: 9.8, z: 1.8, rotY: -1.4 }),
      Object.freeze({ x: 0.4, z: -7.8, rotY: 0.1 }),
    ]),
    escortLane: Object.freeze({
      from: Object.freeze({ x: -15.0, z: 10.8 }),
      to: Object.freeze({ x: 15.0, z: 11.0 }),
    }),
  }),

  'shipwreck-reef': Object.freeze({
    id: 'shipwreck-reef',
    name: '沉船礁群',
    subtitle: '跳岛沙洲 · 木架瞭望塔',
    summary: '西北与西南两路海盗船冲上金色沙洲，沿水上木栈桥跳过中央浅滩，直扑东北角搁浅沉船旁的木质高脚灯塔。',
    archetype: '跳岛栈桥 + 离岸木台',
    entryLabels: Object.freeze(['南路 · 沙洲船 ↗', '北路 · 暗礁船 ↘']),
    lighthouse: Object.freeze({ x: 7.1, z: -4.8, style: 'stilt' }),
    islands: Object.freeze([
      Object.freeze({ cx: -6.6, cz: 4.0, rx: 3.3, rz: 2.7, biome: 'sand', y: 0 }),
      Object.freeze({ cx: -0.6, cz: 0.6, rx: 3.0, rz: 2.6, biome: 'sand', y: 0 }),
      Object.freeze({ cx: 5.8, cz: -3.4, rx: 4.0, rz: 3.5, biome: 'sandGrass', y: 0.08 }),
      Object.freeze({ cx: -6.4, cz: -4.4, rx: 2.5, rz: 2.2, biome: 'rock', y: 0.05 }),
    ]),
    paths: shipwreckPaths,
    bridges: Object.freeze([
      Object.freeze({ from: [-4.4, 3.0], to: [-2.1, 1.9] }),
      Object.freeze({ from: [-4.6, -3.2], to: [-2.2, -1.6] }),
      Object.freeze({ from: [1.1, 0.2], to: [3.2, -1.5] }),
    ]),
    gate: null,
    pads: freezePads([
      { x: 3.8, z: -4.5, kind: 'stilt' },
      { x: -5.2, z: 1.3, kind: 'stilt' },
      { x: -2.7, z: 4.1, kind: 'stilt' },
      { x: -3.3, z: -1.1, kind: 'stilt' },
      { x: 1.4, z: 2.1, kind: 'stilt' },
      { x: 1.6, z: -2.7, kind: 'stilt' },
      { x: 4.8, z: 0.2, kind: 'land' },
      { x: -0.9, z: -3.6, kind: 'stilt' },
      { x: 7.4, z: -1.4, kind: 'land' },
    ]),
    spawnShips: Object.freeze([
      Object.freeze({ model: 'ship-pirate-large', x: -11.0, y: -0.26, z: 6.4, rotY: 2.1, scale: 0.45 }),
      Object.freeze({ model: 'ship-pirate-medium', x: -8.8, y: -0.26, z: -6.8, rotY: 0.7, scale: 0.46 }),
      Object.freeze({ model: 'ship-wreck', x: 9.6, y: -0.25, z: -1.8, rotY: -1.2, rotZ: 0.14, scale: 0.42, static: true }),
    ]),
    harborAnchors: Object.freeze([
      Object.freeze({ x: 0.8, z: 6.6, rotY: 0.3 }),
      Object.freeze({ x: 10.2, z: 3.0, rotY: -1.2 }),
      Object.freeze({ x: -10.5, z: -0.4, rotY: 1.3 }),
      Object.freeze({ x: 2.4, z: -8.2, rotY: -0.5 }),
    ]),
    escortLane: Object.freeze({
      from: Object.freeze({ x: -15.0, z: 11.4 }),
      to: Object.freeze({ x: 15.0, z: 8.6 }),
    }),
  }),

  'ghost-atoll': Object.freeze({
    id: 'ghost-atoll',
    name: '幽灵雾湾',
    subtitle: '环岛分流 · 岛心双线控场',
    summary: '西北角幽灵船登岸后绕中央黑岩高地一分为二，从南北两侧包抄东南角残破古石灯塔；岛心高地基座可同时封锁双线。',
    archetype: '环岛分流 + 中央高地',
    entryLabels: Object.freeze(['北翼 · 幽灵船 ↘', '南翼 · 幽灵船 ↓']),
    lighthouse: Object.freeze({ x: 5.7, z: 4.8, style: 'ruin' }),
    islands: Object.freeze([
      Object.freeze({ cx: 0, cz: 0, rx: 9.8, rz: 8.6, biome: 'mist', y: 0, organic: true }),
      Object.freeze({ cx: -0.2, cz: -0.1, rx: 3.1, rz: 2.6, biome: 'rock', y: 0.22 }),
    ]),
    paths: ghostPaths,
    bridges: Object.freeze([]),
    gate: null,
    pads: freezePads([
      { x: 2.4, z: 2.3, kind: 'stone' },
      { x: -1.8, z: -2.6, kind: 'stone' },
      { x: 2.2, z: -2.4, kind: 'stone' },
      { x: -2.5, z: 1.9, kind: 'stone' },
      { x: -5.6, z: -6.3, kind: 'land' },
      { x: 1.0, z: -7.0, kind: 'land' },
      { x: 8.1, z: 0.2, kind: 'land' },
      { x: -6.8, z: 3.4, kind: 'land' },
      { x: 1.8, z: 7.4, kind: 'land' },
    ]),
    spawnShips: Object.freeze([
      Object.freeze({ model: 'ship-ghost', x: -10.2, y: -0.28, z: -7.2, rotY: 0.85, scale: 0.46, alwaysVisible: true }),
      Object.freeze({ model: 'boat-row-large', x: -8.8, y: -0.22, z: -6.0, rotY: 0.9, scale: 0.54 }),
      Object.freeze({ model: 'ship-wreck', x: 9.8, y: -0.35, z: -6.5, rotY: -0.7, rotZ: -0.12, scale: 0.4, static: true }),
    ]),
    harborAnchors: Object.freeze([
      Object.freeze({ x: 11.0, z: -3.2, rotY: -1.4 }),
      Object.freeze({ x: -10.8, z: 1.2, rotY: 1.4 }),
      Object.freeze({ x: -5.4, z: 9.8, rotY: 0.4 }),
      Object.freeze({ x: 10.0, z: 6.8, rotY: -2.2 }),
    ]),
    escortLane: Object.freeze({
      from: Object.freeze({ x: 15.0, z: -11.4 }),
      to: Object.freeze({ x: -15.0, z: -10.2 }),
    }),
  }),
});

export const MAP_LIST = Object.freeze(Object.values(MAPS));

export function getMap(id = 'classic') {
  return MAPS[id] || MAPS.classic;
}

/**
 * Bag randomizer ensuring all islands appear once per cycle with no back-to-back repeat across reshuffles.
 */
export class MapBag {
  constructor(ids = MAP_LIST.map((m) => m.id), storage = null, storageKey = 'last-beacon-map-bag-v1') {
    this.ids = [...ids];
    this.storage = storage;
    this.storageKey = storageKey;
    this.bag = [];
    this.last = null;
    this.#load();
  }

  #load() {
    if (!this.storage) return;
    try {
      const raw = this.storage.getItem(this.storageKey);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed?.bag)) {
        this.bag = parsed.bag.filter((id) => this.ids.includes(id));
      }
      if (typeof parsed?.last === 'string' && this.ids.includes(parsed.last)) {
        this.last = parsed.last;
      }
    } catch {
      this.bag = [];
    }
  }

  #save() {
    if (!this.storage) return;
    try {
      this.storage.setItem(this.storageKey, JSON.stringify({ bag: this.bag, last: this.last }));
    } catch {
      // Ignore storage quota errors
    }
  }

  #refill(rng) {
    const pool = [...this.ids];
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    // Avoid consecutive repeat across reshuffle boundary
    if (pool.length > 1 && pool[0] === this.last) {
      const swapIdx = 1 + Math.floor(rng() * (pool.length - 1));
      [pool[0], pool[swapIdx]] = [pool[swapIdx], pool[0]];
    }
    this.bag = pool;
  }

  next(rng = Math.random) {
    if (!this.bag.length) this.#refill(rng);
    const picked = this.bag.shift();
    this.last = picked;
    this.#save();
    return picked;
  }
}
