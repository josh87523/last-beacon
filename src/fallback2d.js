import { TYPES, stats, CONFIG, ENEMIES, DARK } from './game.js';
import { getMap, roadDistanceForPaths, isPointOnIsland } from './maps.js';
import { BOAT_TYPES } from './roguelite.js';

const HEX = (n) => '#' + n.toString(16).padStart(6, '0');

/**
 * Lightweight 2D Canvas fallback renderer matching World's public API.
 * Activated automatically when WebGL fails or when ?view=2d is requested.
 */
export class World2D {
  constructor(canvas) {
    this.kind = '2d';
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.zoomLevel = 1;
    this.renderZoom = 1;
    this.focus = { x: 0, z: 0 };
    this.renderFocus = { x: 0, z: 0 };
    this.focusEnemyId = null;
    this.towerMeshes = new Map();
    this.enemyMeshes = new Map();
    this.towerAnim = new Map();
    this.prevTowerIds = new Set();
    this.prevTowerCoords = new Map();
    this.lastHp = null;
    this.models = { loadedCount: 0, failed: [], has: () => false };
    this.fx = [];
    this.visualTime = 0;
    this.lastCombatTime = 0;
    this.beamAngle = 0;
    this.rangeState = null;
    this.targetState = { point: null, active: false };
    this.highlightPads = new Set();
    this.quality = 'high';
    this.onImpact = null;
    this.onCue = null;
    this.currentMap = getMap('classic');
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  setMap(mapDef) {
    this.currentMap = typeof mapDef === 'string' ? getMap(mapDef) : (mapDef || getMap('classic'));
    this.clearCombatEffects();
    this.towerAnim.clear();
    this.prevTowerIds.clear();
    this.prevTowerCoords.clear();
  }

  resize() {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    this.canvas.width = Math.max(1, Math.floor(innerWidth * dpr));
    this.canvas.height = Math.max(1, Math.floor(innerHeight * dpr));
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  scaleFactor() {
    return (Math.min(innerWidth, innerHeight) / 25) * (this.renderZoom || this.zoomLevel);
  }

  project(x, y, z) {
    const s = this.scaleFactor();
    return {
      x: innerWidth / 2 + (x - this.renderFocus.x) * s,
      y: innerHeight / 2 + (z - this.renderFocus.z) * s - (y || 0) * s * 0.25,
    };
  }

  point(clientX, clientY) {
    const rect = this.canvas.getBoundingClientRect();
    const s = this.scaleFactor();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    return {
      x: (sx - innerWidth / 2) / s + this.renderFocus.x,
      z: (sy - innerHeight / 2) / s + this.renderFocus.z,
    };
  }

  padAt(x, z) {
    const p = this.currentMap.pads.find((pad) => Math.hypot(pad.x - x, pad.z - z) < 0.85);
    return p?.id ?? null;
  }

  zoomTo(value) {
    this.zoomLevel = Math.max(1, Math.min(2.5, value));
    if (this.zoomLevel === 1) this.focus = { x: 0, z: 0 };
    return this.zoomLevel;
  }

  pan(dx, dz) {
    if (this.zoomLevel === 1) return;
    this.focus.x = Math.max(-7, Math.min(7, this.focus.x + dx));
    this.focus.z = Math.max(-7, Math.min(7, this.focus.z + dz));
    this.renderFocus.x = this.focus.x;
    this.renderFocus.z = this.focus.z;
    this.renderZoom = this.zoomLevel;
  }

  locate(x, z) {
    this.focus = { x: Math.max(-7, Math.min(7, x)), z: Math.max(-7, Math.min(7, z)) };
    this.zoomLevel = Math.max(this.zoomLevel, 1.8);
  }

  overview() {
    this.zoomLevel = 1;
    this.focus = { x: 0, z: 0 };
    this.focusEnemyId = null;
  }

  showRange(pad, type, level = 1, branch = null) {
    if (pad === null || pad === undefined || !TYPES[type]?.range) {
      this.rangeState = null;
      return;
    }
    this.rangeState = { pad, range: stats({ type, level, branch }).range };
  }

  setTarget(p, active) {
    this.targetState = { point: p, active: !!p && active };
  }

  setHighlightPads(padIds = []) {
    this.highlightPads = new Set(padIds);
  }

  screenMoveDir(ix, iy) {
    return { x: ix, z: -iy };
  }

  setQuality(low) {
    this.quality = low ? 'low' : 'high';
  }

  clearCombatEffects() {
    this.fx = [];
  }

  effect(ev) {
    const pads = this.currentMap.pads;
    const lh = this.currentMap.lighthouse;
    if (ev.type === 'shot') {
      const p = pads[ev.pad];
      if (!p) return;
      if (ev.kind === 'mortar') {
        const r = ev.branch === 'cluster' ? 2.35 : ev.branch === 'heavy' ? 1.35 : 1.5;
        const col = ev.branch === 'heavy' ? '#f2715a' : '#ffba77';
        this.fx.push({ kind: 'mortarShell', x1: p.x, z1: p.z, x2: ev.x, z2: ev.z, r, color: col, age: 0, life: 0.24 });
      } else {
        const col = ev.branch === 'pierce' ? '#ff9a5c' : '#f4dc9a';
        this.fx.push({ kind: 'line', x1: p.x, z1: p.z, x2: ev.x, z2: ev.z, color: col, age: 0, life: 0.12 });
      }
    } else if (ev.type === 'arc') {
      const col = ev.branch === 'overload' ? '#f4a8ff' : ev.branch === 'chain' ? '#99ccff' : '#cfbdff';
      this.fx.push({ kind: 'bolt', x1: ev.from.x, z1: ev.from.z, x2: ev.to.x, z2: ev.to.z, color: col, age: 0, life: 0.22, seed: Math.random() * 10 });
    } else if (ev.type === 'kill') {
      const def = ENEMIES[ev.kind] || ENEMIES.green;
      this.fx.push({ kind: 'ring', x: ev.x, z: ev.z, r: ev.kind === 'boss' ? 2.0 : 0.75, color: def.color, age: 0, life: ev.kind === 'boss' ? 0.65 : 0.3, expand: true });
      if (ev.kind === 'boss') {
        this.onCue?.({ text: '深海漩涡击破 +15', x: ev.x, y: 2.2, z: ev.z, color: '#9ee8ff' });
      }
    } else if (ev.type === 'freezePulse') {
      this.fx.push({ kind: 'ring', x: ev.x, z: ev.z, r: ev.range, color: '#8de8ff', age: 0, life: 0.5, expand: true });
    } else if (ev.type === 'heal') {
      this.fx.push({ kind: 'ring', x: ev.x, z: ev.z, r: ev.radius || 2.4, color: '#65e5a8', age: 0, life: 0.5, expand: true });
    } else if (ev.type === 'shieldHit') {
      this.fx.push({ kind: 'ring', x: ev.x, z: ev.z, r: 0.6, color: '#74dcff', age: 0, life: 0.22, expand: true });
    } else if (ev.type === 'strikeCharge') {
      this.fx.push({
        kind: 'strikeCharge',
        x1: lh.x,
        z1: lh.z,
        x2: ev.x,
        z2: ev.z,
        r: CONFIG.strike.radius,
        age: 0,
        life: CONFIG.strike.charge + CONFIG.strike.travel,
      });
    } else if (ev.type === 'strikeImpact') {
      this.fx.push({
        kind: 'strikeBeam',
        x1: lh.x,
        z1: lh.z,
        x2: ev.x,
        z2: ev.z,
        r: CONFIG.strike.radius,
        age: 0,
        life: 2.2,
      });
      this.fx.push({ kind: 'ring', x: ev.x, z: ev.z, r: CONFIG.strike.radius * 0.65, color: '#fff6d8', age: 0, life: 0.3, expand: true });
      this.fx.push({ kind: 'ring', x: ev.x, z: ev.z, r: CONFIG.strike.radius * 1.15, color: '#ffd699', age: 0, life: 0.65, expand: true });
    } else if (ev.type === 'factoryProduce') {
      const p = pads[ev.pad];
      if (p) {
        this.fx.push({ kind: 'ring', x: p.x, z: p.z, r: 1.05, color: '#f2c96b', age: 0, life: 0.75, expand: true });
        this.onCue?.({ text: `+${ev.amount} 零件`, x: p.x, y: 1.65, z: p.z, color: '#ffe08a' });
      }
    } else if (ev.type === 'boatShot') {
      this.fx.push({ kind: 'line', x1: ev.from.x, z1: ev.from.z, x2: ev.to.x, z2: ev.to.z, color: '#ffe49c', age: 0, life: 0.16 });
    } else if (ev.type === 'weatherLightning') {
      this.fx.push({ kind: 'ring', x: ev.x, z: ev.z, r: 1.65, color: '#99e2ff', age: 0, life: 0.45, expand: true });
    } else if (ev.type === 'escortSuccess') {
      this.onCue?.({
        text: ev.bonusBoat ? `珍宝护航 +${ev.parts} 零件 +援船` : `商船过境 +${ev.parts} 零件`,
        x: lh.x,
        y: 5.4,
        z: lh.z,
        color: '#ffe48a',
      });
    } else if (ev.type === 'impact') {
      this.onImpact?.();
      this.onCue?.({ text: `-${CONFIG.impact}%`, x: lh.x, y: 5.6, z: lh.z, color: '#ff9e8a' });
    } else if (ev.type === 'start' || ev.type === 'lost') {
      this.clearCombatEffects();
    }
  }

  dispose() {}

  update(game, dt) {
    const realDt = Math.max(0, Math.min(dt, 0.1));
    const combatDt = Math.max(0, Math.min(0.25, game.elapsed - this.lastCombatTime));
    if (game.elapsed < this.lastCombatTime) {
      this.clearCombatEffects();
      this.lastHp = game.hp;
      this.prevTowerIds.clear();
      this.prevTowerCoords.clear();
    }
    this.lastCombatTime = game.elapsed;
    this.visualTime += realDt;
    const fxDt = game.phase === 'wave' ? combatDt : game.phase === 'build' || game.phase === 'won' ? realDt : 0;

    // Smooth camera damping
    const camK = 1 - Math.exp(-10 * realDt);
    this.renderZoom += (this.zoomLevel - this.renderZoom) * camK;
    this.renderFocus.x += (this.focus.x - this.renderFocus.x) * camK;
    this.renderFocus.z += (this.focus.z - this.renderFocus.z) * camK;
    if (Math.abs(this.zoomLevel - this.renderZoom) < 0.001) this.renderZoom = this.zoomLevel;

    const map = game.map || this.currentMap;
    this.currentMap = map;
    const pads = map.pads;
    const lhPos = map.lighthouse;

    if (this.lastHp === null) this.lastHp = game.hp;
    if (game.hp > this.lastHp) {
      const gained = game.hp - this.lastHp;
      this.fx.push({ kind: 'ring', x: lhPos.x, z: lhPos.z, r: 1.8, color: '#8fe898', age: 0, life: 0.65, expand: true });
      this.onCue?.({ text: `+${gained}% 修复`, x: lhPos.x, y: 5.6, z: lhPos.z, color: '#a6e8a0' });
    }
    this.lastHp = game.hp;

    const ctx = this.ctx;
    const s = this.scaleFactor();
    const night = !!game.isNight?.();
    const weather = game.activeWeather;

    // Sea backdrop
    ctx.fillStyle = weather?.id === 'springTide' ? '#0d3f4f' : night ? '#081826' : '#113847';
    ctx.fillRect(0, 0, innerWidth, innerHeight);

    // Subtle sea ripples / shallow lagoons for split islands
    if (map.islands.length === 1) {
      ctx.strokeStyle = weather?.id === 'springTide' ? 'rgba(135, 232, 224, 0.24)' : 'rgba(130, 210, 200, 0.12)';
      ctx.lineWidth = 1.5;
      for (let i = 0; i < 3; i++) {
        const phase = (this.visualTime * 0.15 + i / 3) % 1;
        ctx.beginPath();
        const c = this.project(0, 0, 0);
        ctx.ellipse(c.x, c.y, (11.2 - phase * 0.5) * s, (9.9 - phase * 0.5) * s, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else {
      ctx.fillStyle = weather?.id === 'springTide' ? 'rgba(46, 214, 210, 0.22)' : 'rgba(42, 210, 207, 0.16)';
      for (const isl of map.islands) {
        ctx.beginPath();
        const c = this.project(isl.cx, 0, isl.cz);
        ctx.ellipse(c.x, c.y, (isl.rx + 1.1) * s, (isl.rz + 0.9) * s, 0, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Multi-island beaches & landmasses
    const biomeFill = {
      classic: night ? '#485940' : '#71855a',
      rock: night ? '#474f4c' : '#6c7571',
      sand: night ? '#827757' : '#d1bd8a',
      sandRock: night ? '#736a4e' : '#b7a77b',
      sandGrass: night ? '#576442' : '#889962',
      mist: night ? '#2d3d37' : '#4b6359',
    };
    const drawEllipseIsland = (isl, expand, fill) => {
      ctx.beginPath();
      for (let i = 0; i <= 48; i++) {
        const a = (i / 48) * Math.PI * 2;
        const wobble = isl.organic ? 1 + 0.018 * Math.sin(a * 7) + 0.013 * Math.cos(a * 11) : 1 + 0.025 * Math.sin(a * 5 + isl.cx);
        const pt = this.project(isl.cx + Math.cos(a) * (isl.rx + expand) * wobble, 0, isl.cz + Math.sin(a) * (isl.rz + expand) * wobble);
        if (i === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      }
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
    };
    for (const isl of map.islands) {
      drawEllipseIsland(isl, 0.45, isl.biome === 'rock' ? '#8e938a' : '#c5b68a');
      drawEllipseIsland(isl, 0, biomeFill[isl.biome] || biomeFill.classic);
    }

    // Paths (road vs wooden sea bridges)
    for (const pathObj of map.paths) {
      const pts = pathObj.points;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        const onWater = !isPointOnIsland(map.islands, (a.x + b.x) * 0.5, (a.z + b.z) * 0.5, 0.1);
        const pa = this.project(a.x, 0, a.z);
        const pb = this.project(b.x, 0, b.z);
        ctx.beginPath();
        ctx.moveTo(pa.x, pa.y);
        ctx.lineTo(pb.x, pb.y);
        ctx.strokeStyle = onWater ? '#8c6239' : '#b4a379';
        ctx.lineWidth = (onWater ? 1.05 : 1.25) * s;
        ctx.stroke();
      }
    }

    // Gate marker if present
    if (map.gate) {
      const gp = this.project(map.gate.x, 0, map.gate.z);
      ctx.fillStyle = '#7e8784';
      ctx.fillRect(gp.x - 0.55 * s, gp.y - 0.35 * s, 1.1 * s, 0.7 * s);
    }

    // Pads
    for (const p of pads) {
      const pt = this.project(p.x, 0, p.z);
      const highlighted = this.highlightPads.has(p.id) && !game.towers.some((t) => t.pad === p.id);
      if (highlighted) {
        const pulse = 0.5 + 0.5 * Math.sin(this.visualTime * 5.5);
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, (0.72 + pulse * 0.12) * s, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(255, 233, 133, ${0.45 + pulse * 0.4})`;
        ctx.lineWidth = 3;
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 0.52 * s, 0, Math.PI * 2);
      ctx.fillStyle = p.kind === 'stilt' ? '#a67b4b' : p.kind === 'islet' ? '#c2b27c' : '#878e7d';
      ctx.fill();
      ctx.strokeStyle = highlighted ? '#ffe985' : '#eed694';
      ctx.lineWidth = highlighted ? 2.5 : 1.5;
      ctx.stroke();
    }

    // Range preview
    if (this.rangeState) {
      const p = pads[this.rangeState.pad];
      if (p) {
        const pt = this.project(p.x, 0, p.z);
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, this.rangeState.range * s, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(200, 222, 180, 0.16)';
        ctx.fill();
        ctx.strokeStyle = 'rgba(200, 222, 180, 0.75)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }

    // Lighthouse, rotating searchlight & beam circle
    const lh = this.project(lhPos.x, 0, lhPos.z);
    if (game.phase === 'won' || game.beam || night) {
      this.beamAngle += realDt * (game.beam ? 0.45 : 0.28);
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(lh.x, lh.y);
      ctx.arc(lh.x, lh.y, 11 * s, this.beamAngle - 0.22, this.beamAngle + 0.22);
      ctx.closePath();
      ctx.fillStyle = game.phase === 'won' ? 'rgba(255, 232, 165, 0.18)' : game.beam ? 'rgba(255, 223, 140, 0.14)' : 'rgba(255, 223, 140, 0.08)';
      ctx.fill();
      ctx.restore();
    }
    if (game.beam) {
      ctx.beginPath();
      ctx.arc(lh.x, lh.y, 4 * s, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 223, 140, 0.14)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 223, 140, 0.55)';
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(lh.x, lh.y, 0.9 * s, 0, Math.PI * 2);
    ctx.fillStyle = lhPos.style === 'fortress' ? '#d0d6db' : lhPos.style === 'stilt' ? '#c6a36e' : lhPos.style === 'ruin' ? '#7e8783' : '#e9e0c4';
    ctx.fill();
    ctx.strokeStyle = lhPos.style === 'fortress' ? '#2c63b8' : lhPos.style === 'ruin' ? '#8ef2ea' : '#d8b86a';
    ctx.lineWidth = 3;
    ctx.stroke();

    // Coastal support boats in 2D
    for (const b of game.supportBoats || []) {
      const bp = this.project(b.x, 0, b.z);
      if (b.type === 'searchboat') {
        ctx.beginPath();
        ctx.arc(bp.x, bp.y, BOAT_TYPES.searchboat.radius * s, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255, 228, 156, 0.08)';
        ctx.fill();
      }
      ctx.beginPath();
      ctx.arc(bp.x, bp.y, 0.42 * s, 0, Math.PI * 2);
      ctx.fillStyle = b.type === 'gunboat' ? '#e59d6c' : b.type === 'searchboat' ? '#ffe49c' : b.type === 'repairship' ? '#8be6a2' : '#8ad6c5';
      ctx.fill();
      ctx.fillStyle = '#0c2024';
      ctx.font = `bold ${Math.max(10, Math.round(s * 0.4))}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(BOAT_TYPES[b.type]?.icon || '⛵', bp.x, bp.y);
    }

    // Escort ship in 2D
    if (game.escortShip?.active && map.escortLane) {
      const lane = map.escortLane;
      const ex = lane.from.x + (lane.to.x - lane.from.x) * game.escortShip.progress;
      const ez = lane.from.z + (lane.to.z - lane.from.z) * game.escortShip.progress;
      const ep = this.project(ex, 0, ez);
      ctx.beginPath();
      ctx.arc(ep.x, ep.y, 0.55 * s, 0, Math.PI * 2);
      ctx.fillStyle = game.escortShip.kind === 'treasure' ? '#ffd76b' : '#ebd9b8';
      ctx.fill();
    }

    // Towers & build/upgrade pop
    const currentTowerIds = new Set(game.towers.map((t) => t.id));
    for (const oldId of this.prevTowerIds) {
      if (!currentTowerIds.has(oldId)) {
        const old = this.prevTowerCoords.get(oldId);
        if (old) this.fx.push({ kind: 'ring', x: old.x, z: old.z, r: 0.85, color: '#e9cb84', age: 0, life: 0.35, expand: true });
        this.towerAnim.delete(oldId);
        this.prevTowerCoords.delete(oldId);
      }
    }
    this.prevTowerIds = currentTowerIds;

    this.towerMeshes.clear();
    for (const t of game.towers) {
      this.towerMeshes.set(t.id, t);
      const p = pads[t.pad];
      if (!p) continue;
      const sig = `${t.level}:${t.branch || ''}`;
      const prevAnim = this.towerAnim.get(t.id);
      if (!prevAnim || prevAnim.sig !== sig) {
        this.towerAnim.set(t.id, { sig, pop: game.elapsed > 0 || t.id > 1 ? 1 : 0 });
        if (prevAnim) {
          this.fx.push({ kind: 'ring', x: p.x, z: p.z, r: 0.95, color: '#ffe08a', age: 0, life: 0.45, expand: true });
        }
      }
      this.prevTowerCoords.set(t.id, { x: p.x, z: p.z });
      const anim = this.towerAnim.get(t.id);
      if (anim.pop > 0) anim.pop = Math.max(0, anim.pop - realDt / 0.25);
      const popScale = anim.pop > 0 ? 1 + Math.sin((1 - anim.pop) * Math.PI * 1.4) * 0.25 * anim.pop : 1;

      const pt = this.project(p.x, 0, p.z);
      const st = stats(t);
      if (night && t.type === 'relay') {
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, (DARK.relayRadius + (t.level - 1) * 0.4) * s, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(255, 224, 156, 0.1)';
        ctx.fill();
      }
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 0.44 * s * popScale, 0, Math.PI * 2);
      ctx.fillStyle = HEX(st.color);
      ctx.fill();
      if (t.jammed) {
        ctx.strokeStyle = '#df88d1';
        ctx.lineWidth = 2.5;
        ctx.stroke();
      }
      ctx.fillStyle = '#0c2024';
      ctx.font = `bold ${Math.max(11, Math.round(s * 0.45))}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(`${TYPES[t.type].icon}${t.level}`, pt.x, pt.y);
    }

    // Enemies
    this.enemyMeshes.clear();
    for (const e of game.enemies) {
      this.enemyMeshes.set(e.id, e);
      const pt = this.project(e.x, 0, e.z);
      const def = ENEMIES[e.kind] || ENEMIES.green;
      const r = (e.kind === 'boss' ? 0.52 : e.kind === 'purple' ? 0.34 : 0.25) * s * (e.hit > 0 ? 1.12 : 1);
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, r, 0, Math.PI * 2);
      ctx.fillStyle = def.color;
      ctx.fill();
      if ((e.shield || 0) > 0) {
        ctx.strokeStyle = '#74dcff';
        ctx.lineWidth = 2.5;
        ctx.stroke();
      }
      if ((e.freeze || 0) > 0) {
        ctx.strokeStyle = '#a6f3ff';
        ctx.lineWidth = 2;
        ctx.strokeRect(pt.x - r, pt.y - r, r * 2, r * 2);
      }
      const bw = Math.max(18, r * 2.1);
      ctx.fillStyle = '#173337';
      ctx.fillRect(pt.x - bw / 2, pt.y - r - 8, bw, 4);
      ctx.fillStyle = def.color;
      ctx.fillRect(pt.x - bw / 2, pt.y - r - 8, bw * Math.max(0, e.hp / e.maxHp), 4);
      if (e.maxShield > 0 && e.shield > 0) {
        ctx.fillStyle = '#74dcff';
        ctx.fillRect(pt.x - bw / 2, pt.y - r - 12, bw * Math.max(0, e.shield / e.maxShield), 3);
      }
    }

    // Combat FX
    const nextFx = [];
    for (const f of this.fx) {
      f.age += fxDt;
      if (f.age >= f.life) {
        if (f.kind === 'mortarShell') {
          nextFx.push({ kind: 'ring', x: f.x2, z: f.z2, r: f.r, color: f.color, age: 0, life: 0.42, expand: true });
        }
        continue;
      }
      const k = f.age / f.life;
      ctx.globalAlpha = Math.max(0, 1 - k);
      if (f.kind === 'line') {
        const a = this.project(f.x1, 0, f.z1);
        const b = this.project(f.x2, 0, f.z2);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.strokeStyle = f.color;
        ctx.lineWidth = 2;
        ctx.stroke();
      } else if (f.kind === 'mortarShell') {
        const a = this.project(f.x1, 0, f.z1);
        const b = this.project(f.x2, 0, f.z2);
        const mx = a.x + (b.x - a.x) * k;
        const my = a.y + (b.y - a.y) * k - Math.sin(k * Math.PI) * s * 1.4;
        ctx.globalAlpha = 0.95;
        ctx.beginPath();
        ctx.arc(mx, my, Math.max(3, s * 0.12), 0, Math.PI * 2);
        ctx.fillStyle = f.color;
        ctx.fill();
      } else if (f.kind === 'bolt') {
        const a = this.project(f.x1, 0, f.z1);
        const b = this.project(f.x2, 0, f.z2);
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const len = Math.hypot(dx, dy) || 1;
        const nx = -dy / len;
        const ny = dx / len;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        for (let i = 1; i < 6; i++) {
          const t = i / 6;
          const jit = Math.sin(f.seed + i * 7 + this.visualTime * 45) * 6;
          ctx.lineTo(a.x + dx * t + nx * jit, a.y + dy * t + ny * jit);
        }
        ctx.lineTo(b.x, b.y);
        ctx.strokeStyle = f.color;
        ctx.lineWidth = 2;
        ctx.stroke();
      } else if (f.kind === 'strikeCharge') {
        const a = this.project(f.x1, 4.2, f.z1);
        const b = this.project(f.x2, 0, f.z2);
        ctx.globalAlpha = 0.35 + 0.45 * k;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.strokeStyle = '#fff0b8';
        ctx.lineWidth = 2 + k * 2;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(b.x, b.y, f.r * s * Math.max(0.18, 1 - k * 0.8), 0, Math.PI * 2);
        ctx.strokeStyle = '#ffe49c';
        ctx.lineWidth = 2;
        ctx.stroke();
      } else if (f.kind === 'strikeBeam') {
        const a = this.project(f.x1, 4.2, f.z1);
        const b = this.project(f.x2, 0, f.z2);
        const t = f.age;
        const env = t < 0.16 ? t / 0.16 : t < 1.45 ? 0.92 + 0.08 * Math.sin(t * 22) : Math.max(0, 1 - (t - 1.45) / (f.life - 1.45));
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const len = Math.hypot(dx, dy) || 1;
        const nx = -dy / len;
        const ny = dx / len;
        const rPx = f.r * s * (t > 1.45 ? Math.max(0.2, env) : 1);
        ctx.save();
        ctx.globalAlpha = 0.26 * env;
        ctx.beginPath();
        ctx.moveTo(a.x + nx * s * 0.16, a.y + ny * s * 0.16);
        ctx.lineTo(a.x - nx * s * 0.16, a.y - ny * s * 0.16);
        ctx.lineTo(b.x - nx * rPx * 0.85, b.y - ny * rPx * 0.85);
        ctx.lineTo(b.x + nx * rPx * 0.85, b.y + ny * rPx * 0.85);
        ctx.closePath();
        ctx.fillStyle = '#ffd97e';
        ctx.fill();
        ctx.globalAlpha = 0.72 * env;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.strokeStyle = '#fff9df';
        ctx.lineWidth = Math.max(2, s * 0.22 * env);
        ctx.stroke();
        ctx.globalAlpha = 0.34 * env;
        ctx.beginPath();
        ctx.arc(b.x, b.y, rPx, 0, Math.PI * 2);
        ctx.fillStyle = '#ffe59c';
        ctx.fill();
        ctx.restore();
      } else if (f.kind === 'ring') {
        const a = this.project(f.x, 0, f.z);
        const rad = f.expand ? f.r * s * (0.55 + 0.55 * k) : f.r * s;
        ctx.beginPath();
        ctx.arc(a.x, a.y, rad, 0, Math.PI * 2);
        ctx.strokeStyle = f.color;
        ctx.lineWidth = 2;
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      nextFx.push(f);
    }
    this.fx = nextFx;

    // Keeper character in 2D
    if (game.keeper) {
      const k = game.keeper;
      const healing = k.inLighthouse && !k.dead && k.hp < k.maxHp;
      const beckon = !k.inLighthouse && !k.dead && k.hp <= 15;
      if (healing || beckon) {
        const speed = beckon ? 8 : 4;
        const amp = beckon ? 0.16 : 0.1;
        ctx.beginPath();
        ctx.arc(lh.x, lh.y, ((beckon ? 1.55 : 1.45) + Math.sin(this.visualTime * speed) * amp) * s, 0, Math.PI * 2);
        ctx.strokeStyle = beckon ? 'rgba(139, 230, 162, 0.85)' : 'rgba(139, 230, 162, 0.65)';
        ctx.lineWidth = beckon ? 3 : 2.5;
        ctx.stroke();
      }
      if (!k.inLighthouse && !k.dead) {
        const kp = this.project(k.x, 0, k.z);
        ctx.beginPath();
        ctx.arc(kp.x, kp.y, 0.34 * s, 0, Math.PI * 2);
        ctx.fillStyle = '#43b37a';
        ctx.fill();
        ctx.strokeStyle = '#e88c52';
        ctx.lineWidth = 2;
        ctx.stroke();
        // Stick
        ctx.beginPath();
        ctx.moveTo(kp.x, kp.y);
        ctx.lineTo(kp.x + Math.sin(k.facing) * 0.55 * s, kp.y + Math.cos(k.facing) * 0.55 * s);
        ctx.strokeStyle = '#8a5b32';
        ctx.lineWidth = 3;
        ctx.stroke();
        if (k.swingAnim > 0) {
          ctx.beginPath();
          ctx.arc(kp.x, kp.y, 0.72 * s, 0, Math.PI * 2);
          ctx.strokeStyle = 'rgba(255, 228, 156, 0.65)';
          ctx.lineWidth = 2;
          ctx.stroke();
        }
        const bw = Math.max(24, 0.85 * s);
        ctx.fillStyle = '#173337';
        ctx.fillRect(kp.x - bw / 2, kp.y - 0.58 * s, bw, 4);
        const low = k.hp <= 15;
        ctx.fillStyle = low ? (Math.sin(this.visualTime * 16) > 0 ? '#ff4f45' : '#ffb3a7') : '#9be392';
        ctx.fillRect(kp.x - bw / 2, kp.y - 0.58 * s, bw * Math.max(0, k.hp / k.maxHp), 4);
      }
    }

    // Strike target preview
    if (this.targetState.active && this.targetState.point) {
      const tp = this.targetState.point;
      const pt = this.project(tp.x, 0, tp.z);
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, CONFIG.strike.radius * s, 0, Math.PI * 2);
      ctx.strokeStyle = roadDistanceForPaths(map.paths, tp.x, tp.z) <= 0.85 ? '#f2d58d' : '#c57e70';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }
}
