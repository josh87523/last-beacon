import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Game, CONFIG, TYPES, BRANCHES, ENEMIES, stats, upgradeCost, waveSpec } from './game.js';
import { LEVELS, getLevel } from './levels.js';

function totalInvested(type, level, branch = null) {
  let sum = TYPES[type].cost;
  if (level >= 2) sum += upgradeCost({ type, level: 1 });
  if (level >= 3) sum += upgradeCost({ type, level: 2 }, branch);
  return sum;
}

/**
 * 1-3. Single-target DPS, effective AOE/chain DPS, and DPS per part invested.
 */
export function towerMetrics() {
  const rows = [];
  for (const type of ['gun', 'mortar', 'net', 'arc']) {
    const configs = [
      { level: 1, branch: null },
      { level: 2, branch: null },
      ...Object.keys(BRANCHES[type]).map((branch) => ({ level: 3, branch })),
    ];
    for (const cfg of configs) {
      const s = stats({ type, level: cfg.level, branch: cfg.branch });
      const cost = totalInvested(type, cfg.level, cfg.branch);
      const singleDps = s.interval > 0 ? +(s.damage / s.interval).toFixed(2) : 0;

      let effectiveMult = 1;
      let extraDps = 0;
      if (type === 'mortar') {
        effectiveMult = s.splash >= 2 ? 3.2 : 2.1;
        if (s.burnDps) extraDps = s.burnDps * 2.2;
      } else if (type === 'arc') {
        if ((s.chain || 3) > 1) {
          let sum = 0;
          for (let i = 0; i < s.chain; i++) sum += Math.pow(s.chainFalloff || 0.7, i);
          effectiveMult = sum;
        } else if (s.rampMax) {
          effectiveMult = 1 + s.rampMax * 0.6;
        }
      }
      const effectiveDps = +(singleDps * effectiveMult + extraDps).toFixed(2);
      rows.push({
        type,
        level: cfg.level,
        branch: cfg.branch,
        name: s.name,
        cost,
        load: s.load,
        range: +s.range.toFixed(2),
        singleDps,
        effectiveDps,
        dpsPerPart: cost > 0 ? +(effectiveDps / cost).toFixed(3) : 0,
        dpsPerLoad: s.load > 0 ? +(effectiveDps / s.load).toFixed(2) : 0,
      });
    }
  }
  return rows;
}

/**
 * 4. Per-wave total raw HP, effective HP (shield + healer factor), and enemy abilities.
 */
export function waveMetrics(levelId = 'stage-1') {
  const lvl = getLevel(levelId);
  const rows = [];
  let cumulativeReward = lvl.startParts;
  for (let w = 1; w <= CONFIG.waves; w++) {
    const spec = waveSpec(w, lvl, false);
    let rawHp = 0;
    let effectiveHp = 0;
    let killRewards = 0;
    const abilities = new Set();
    for (const [kind, count] of Object.entries(spec.counts)) {
      if (!count) continue;
      const def = ENEMIES[kind];
      const hp = def.hp * (kind === 'boss' ? lvl.bossHpMult || 1 : 1);
      const shield = def.shield || 0;
      rawHp += hp * count;
      effectiveHp += (hp + shield * 1.4) * count;
      killRewards += (def.reward || 2) * count;
      if (shield > 0) abilities.add('shield');
      if (def.healInterval) abilities.add('healer');
      if (def.jamRadius) abilities.add('jammer');
      if (def.slowVuln) abilities.add('raider');
      if (kind === 'boss') abilities.add('boss');
    }
    if ((spec.counts.healer || 0) > 0) effectiveHp *= 1 + Math.min(0.35, spec.counts.healer * 0.08);
    rows.push({
      wave: w,
      count: spec.count,
      rawHp: Math.round(rawHp),
      effectiveHp: Math.round(effectiveHp),
      waveReward: spec.reward,
      killRewards,
      startEconomy: cumulativeReward,
      night: lvl.nightFromWave !== null && w >= lvl.nightFromWave,
      abilities: [...abilities],
    });
    cumulativeReward += spec.reward + killRewards;
  }
  return rows;
}

/**
 * 6. Maximum sustainable effective DPS under a stage's grid capacity limit.
 */
export function gridCapacityAnalysis(levelId = 'stage-1') {
  const lvl = getLevel(levelId);
  const maxCapacity = lvl.capacity + lvl.maxExpands * CONFIG.gridGain;
  const metrics = towerMetrics().filter((m) => m.effectiveDps > 0 && !lvl.disabledTowers.includes(m.type));
  const bestRatio = [...metrics].sort((a, b) => b.dpsPerLoad - a.dpsPerLoad)[0];
  const greedyCap = lvl.capacity;
  const maxUnitsBase = Math.floor(greedyCap / bestRatio.load);
  const maxUnitsExpanded = Math.floor(maxCapacity / bestRatio.load);
  return {
    levelId: lvl.id,
    baseCapacity: lvl.capacity,
    maxCapacityWithExpands: maxCapacity,
    bestEfficiencyTower: `${bestRatio.type}:L${bestRatio.level}${bestRatio.branch ? ':' + bestRatio.branch : ''}`,
    dpsPerLoad: bestRatio.dpsPerLoad,
    baseCapSustainableDps: +(maxUnitsBase * bestRatio.effectiveDps).toFixed(2),
    expandedCapSustainableDps: +(maxUnitsExpanded * bestRatio.effectiveDps).toFixed(2),
  };
}

function tryBuildOrUpgrade(g, type, pad, branch = null, allowExpand = true) {
  if (g.isTowerDisabled(type)) return false;
  const existing = g.towers.find((t) => t.pad === pad);
  if (!existing) {
    if (g.load + TYPES[type].load > g.capacity && allowExpand) g.expand();
    return g.build(type, pad).ok;
  }
  if (existing.type === type && existing.level < 3) {
    if (existing.type !== 'relay' && g.load + 1 > g.capacity && allowExpand) g.expand();
    return g.upgrade(existing.id, branch).ok;
  }
  return false;
}

function planMixedAction(g) {
  const lvl = g.level;
  if (lvl.challengeKey === 'repairsMax1') {
    if (g.hp <= 45 && g.repairsUsed < 1) g.repair();
  } else if (g.hp <= 70) {
    g.repair();
  }

  g.beam = true;
  const allowExpand = lvl.challengeKey === 'expandsMax1' ? g.expandsUsed < 1 : true;

  if (lvl.id === 'stage-3') {
    if (g.wave >= 2) tryBuildOrUpgrade(g, 'relay', 3, null, allowExpand);
    if (g.wave >= 3) tryBuildOrUpgrade(g, 'relay', 7, null, allowExpand);
  }

  // Stage-specific tailored optimal build plan
  const steps =
    lvl.id === 'stage-4'
      ? [
          ['net', 1, 'freeze'],
          ['gun', 4, 'pierce'],
          ['arc', 6, 'chain'],
          ['gun', 8, 'rapid'],
          ['net', 7, 'deepSlow'],
          ['arc', 3, 'overload'],
          ['gun', 0, 'rapid'],
          ['gun', 2, 'pierce'],
          ['relay', 5, null],
        ]
      : lvl.id === 'stage-3'
        ? [
            ['gun', 4, 'rapid'],
            ['net', 1, 'freeze'],
            ['gun', 0, 'rapid'],
            ['mortar', 2, 'cluster'],
            ['arc', 6, 'chain'],
            ['gun', 8, 'pierce'],
            ['arc', 9, 'overload'],
          ]
        : lvl.id === 'stage-2'
          ? [
              ['net', 1, 'freeze'],
              ['gun', 4, 'pierce'],
              ['arc', 6, 'chain'],
              ['gun', 0, 'rapid'],
              ['mortar', 2, 'cluster'],
              ['relay', 5, null],
              ['relay', 7, null],
              ['gun', 8, 'rapid'],
            ]
          : [
              ['net', 1, 'freeze'],
              ['mortar', 2, 'cluster'],
              ['gun', 4, 'pierce'],
              ['arc', 6, 'chain'],
              ['gun', 8, 'rapid'],
              ['net', 7, 'deepSlow'],
              ['mortar', 3, 'heavy'],
              ['gun', 0, 'rapid'],
              ['relay', 5, null],
              ['arc', 9, 'overload'],
            ];

  for (const [type, pad, branch] of steps) {
    const expOk = lvl.challengeKey === 'expandsMax1' ? g.expandsUsed < 1 : true;
    tryBuildOrUpgrade(g, type, pad, branch, expOk);
  }
  for (const [type, pad, branch] of steps) {
    const expOk = lvl.challengeKey === 'expandsMax1' ? g.expandsUsed < 1 : true;
    const t = g.towers.find((x) => x.pad === pad && x.type === type);
    if (t && t.level < 3) tryBuildOrUpgrade(g, type, pad, branch, expOk);
  }
}

function planMonoAction(g, monoType) {
  // Sell starter gun if monoType isn't gun
  if (monoType !== 'gun') {
    const starter = g.towers.find((t) => t.pad === 0 && t.type === 'gun');
    if (starter) g.sell(starter.id);
  }
  if (g.hp <= 70) g.repair();
  const branch = monoType === 'gun' ? 'rapid' : monoType === 'mortar' ? 'cluster' : monoType === 'net' ? 'deepSlow' : 'chain';
  for (const pad of [1, 4, 2, 6, 8, 3, 7, 0, 5, 9]) {
    tryBuildOrUpgrade(g, monoType, pad, branch);
  }
  for (const t of [...g.towers]) {
    if (t.type === monoType && t.level < 3) tryBuildOrUpgrade(g, monoType, t.pad, branch);
  }
}

/**
 * 5 & 7. Deterministic combat simulation returning lighthouse share, pass status, HP, and stars.
 */
export function simulateStrategy(levelId = 'stage-1', strategy = 'mixed') {
  const g = new Game({ levelId });
  for (let w = 1; w <= CONFIG.waves; w++) {
    if (strategy === 'mixed') planMixedAction(g);
    else planMonoAction(g, strategy.replace('only-', ''));

    if (!g.start()) break;
    let time = 0;
    while (g.phase === 'wave' && time < 320) {
      if (strategy === 'mixed') {
        if (g.enemies.length >= 3) g.overdrive();
        if (g.enemies.length >= 2 && g.strikeCD === 0) {
          g.beginAim();
          const target = g.enemies.reduce((a, b) => (a.distance > b.distance ? a : b));
          g.strike(target.x, target.z);
        }
      }
      g.update(1 / 60);
      g.events = [];
      time += 1 / 60;
    }
    if (g.phase === 'lost') break;
  }

  const totalDamage = Object.values(g.damageLog).reduce((a, b) => a + b, 0);
  const res = g.evaluateResult();
  return {
    levelId,
    strategy,
    won: g.phase === 'won',
    reachedWave: g.wave,
    rewarded: g.rewarded,
    hp: g.hp,
    stars: res.stars,
    challengeMet: res.challengeMet,
    bossDefeated: g.bossDefeated,
    leaks: g.leaks,
    totalDamage: +totalDamage.toFixed(1),
    lighthouseDamage: +g.damageLog.strike.toFixed(1),
    lighthouseShare: totalDamage > 0 ? +(g.damageLog.strike / totalDamage).toFixed(3) : 0,
    damageLog: Object.fromEntries(Object.entries(g.damageLog).map(([k, v]) => [k, +v.toFixed(1)])),
  };
}

export function runFullAnalysis() {
  const strategies = ['mixed', 'only-gun', 'only-mortar', 'only-net', 'only-arc'];
  const simulations = [];
  for (const lvl of LEVELS) {
    for (const strategy of strategies) {
      simulations.push(simulateStrategy(lvl.id, strategy));
    }
  }

  const summaryByStrategy = {};
  for (const strategy of strategies) {
    const runs = simulations.filter((r) => r.strategy === strategy);
    const wins = runs.filter((r) => r.won).length;
    summaryByStrategy[strategy] = {
      clearRate: +(wins / runs.length).toFixed(2),
      wins,
      totalStages: runs.length,
      avgRemainingHp: +(runs.reduce((s, r) => s + r.hp, 0) / runs.length).toFixed(1),
      avgLighthouseShare: +(runs.reduce((s, r) => s + r.lighthouseShare, 0) / runs.length).toFixed(3),
    };
  }

  return {
    generatedAt: new Date().toISOString(),
    towerMetrics: towerMetrics(),
    waveMetricsByLevel: Object.fromEntries(LEVELS.map((l) => [l.id, waveMetrics(l.id)])),
    gridCapacityByLevel: LEVELS.map((l) => gridCapacityAnalysis(l.id)),
    simulations,
    summaryByStrategy,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const report = runFullAnalysis();
  const outPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../docs/balance-v2-report.json');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report.summaryByStrategy, null, 2));
  const mixedClear = report.summaryByStrategy.mixed.wins === LEVELS.length;
  const anyMonoClearedAll = ['only-gun', 'only-mortar', 'only-net', 'only-arc'].some(
    (s) => report.summaryByStrategy[s].wins === LEVELS.length,
  );
  if (!mixedClear || anyMonoClearedAll) {
    console.error('Balance invariant failed:', { mixedClear, anyMonoClearedAll });
    process.exitCode = 1;
  }
}
