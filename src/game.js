import { getLevel, evaluateStars, WAVE_SKIES } from './levels.js';
import { getMap, pathPositionOn, roadDistanceForPaths, clampPointToMap } from './maps.js';
import {
  createRng,
  NIGHT_MUTATORS,
  WEATHER_EVENTS,
  BOAT_TYPES,
  DRAFT_CARDS,
  buildWaveWeatherPlan,
  rollDraftChoices,
} from './roguelite.js';

// All trial balance values live here. Simulation uses combat time only.
export const CONFIG = Object.freeze({
  startParts: 220,
  capacity: 12,
  waves: 10,
  impact: 15,
  repairCost: 30,
  repairAmount: 15,
  refund: 0.85,
  rewardBase: 35,
  rewardStep: 5,
  overdrive: { duration: 6, cooldown: 30, rate: 1.8 },
  strike: { damage: 60, radius: 2, cooldown: 35, charge: 0.6, travel: 0.22 },
  net: { linger: 1, slow: 0.4 },
  gridCost: 100,
  gridGain: 6,
  bossImpactInterval: 4,
});

export const DARK = Object.freeze({
  sightMult: 0.68,
  lighthouseRadius: 4.2,
  beamRadius: 5.4,
  relayRadius: 3.8,
});

export const ENDLESS = Object.freeze({
  hpGrowth: 1.12,
  skies: ['night', 'storm', 'abyss', 'deep', 'gloaming'],
});

export const KEEPER_CONFIG = Object.freeze({
  maxHp: 50,
  lowHp: 15,
  speed: 4.5,
  meleeRange: 1.15,
  meleeDamage: 8,
  meleeInterval: 0.7,
  furyDamageBonus: 5,
  staggerSlow: 0.2,
  staggerDuration: 0.5,
  furyStaggerDuration: 0.8,
  knockback: 0,
  bossKnockback: 0,
  contactRange: 1.05,
  bossContactRange: 1.35,
  pushRange: 0.95,
  bossPushRange: 1.35,
  pushSpeed: Object.freeze({
    green: 5.4,
    raider: 5.8,
    healer: 5.4,
    red: 5.8,
    jammer: 5.8,
    shield: 6.8,
    purple: 6.8,
    boss: 8.5,
    normal: 5.4,
  }),
  invulnDuration: 0.6,
  healRate: 10,
  shelterRadius: 1.75,
  deathPenalty: 20,
  respawnTime: 2.0,
  enemyDamage: Object.freeze({
    green: 10,
    raider: 11,
    healer: 13,
    red: 13,
    jammer: 14,
    shield: 17,
    purple: 20,
    boss: 25,
    normal: 10,
  }),
});

export const FACTORY_TIERS = Object.freeze([
  Object.freeze({ level: 1, name: '简易作坊', cost: 16, load: 2, output: 8 }),
  Object.freeze({ level: 2, name: '冲压工坊', cost: 48, load: 3, output: 24 }),
  Object.freeze({ level: 3, name: '精工车间', cost: 88, load: 5, output: 48 }),
  Object.freeze({ level: 4, name: '潮汐铸造厂', cost: 136, load: 7, output: 80 }),
]);

export const TYPES = {
  gun: { name: '海岸弩炮', tag: '单体 · 优先前敌', cost: 65, load: 3, range: 3.4, damage: 18, interval: 0.62, color: 0xe8c57a, icon: '↗' },
  net: { name: '潮汐渔网', tag: '减速40% · 无伤害', cost: 40, load: 2, range: 2.8, damage: 0, interval: 0, color: 0x81d6c5, icon: '⌗' },
  mortar: { name: '迫击炮', tag: '爆破 · 范围攻击', cost: 100, load: 5, range: 4.3, damage: 36, interval: 1.7, splash: 1.5, color: 0xe7946f, icon: '◉' },
  arc: { name: '电弧塔', tag: '连锁 · 最多3个', cost: 110, load: 4, range: 3.4, damage: 20, interval: 0.9, color: 0xb7b6ee, icon: 'ϟ' },
  relay: { name: '中继站', tag: '扩容 · 电力+3 / 夜战照明', cost: 30, load: 0, range: 0, damage: 0, interval: 0, color: 0xbad29b, icon: '⌁' },
  factory: { name: '零件厂', tag: '每波产零件 · 限建1座', cost: 16, load: 2, range: 0, damage: 0, interval: 0, color: 0xe5b869, icon: '⚙' },
};

export const BRANCHES = Object.freeze({
  gun: Object.freeze({
    rapid: Object.freeze({
      key: 'rapid',
      name: '速射火炮',
      tag: '极速连射 · 0.30s 间隔',
      cost: 95,
      damage: 28,
      range: 3.9,
      interval: 0.30,
      color: 0xf4cf76,
    }),
    pierce: Object.freeze({
      key: 'pierce',
      name: '穿甲重炮',
      tag: '破盾200% · 厚甲/Boss +35%',
      cost: 105,
      damage: 54,
      range: 4.35,
      interval: 0.62,
      shieldMult: 2.0,
      armorBonus: 1.35,
      color: 0xeba065,
    }),
  }),
  mortar: Object.freeze({
    cluster: Object.freeze({
      key: 'cluster',
      name: '爆裂散弹',
      tag: '大范围 2.35 · 灼烧持续伤害',
      cost: 140,
      damage: 66,
      range: 4.85,
      interval: 1.55,
      splash: 2.35,
      burnDps: 12,
      burnDuration: 2.5,
      color: 0xf2875e,
    }),
    heavy: Object.freeze({
      key: 'heavy',
      name: '重型攻城弹',
      tag: '中心重伤 118 · 震荡减速',
      cost: 150,
      damage: 118,
      range: 4.95,
      interval: 1.75,
      splash: 1.35,
      concussSlow: 0.35,
      concussDuration: 1.2,
      color: 0xd96b54,
    }),
  }),
  net: Object.freeze({
    deepSlow: Object.freeze({
      key: 'deepSlow',
      name: '深海重网',
      tag: '减速55% · 滞留1.8s · 无伤害',
      cost: 65,
      damage: 0,
      range: 3.45,
      interval: 0,
      slow: 0.55,
      linger: 1.8,
      color: 0x57d6c1,
    }),
    freeze: Object.freeze({
      key: 'freeze',
      name: '寒潮冰网',
      tag: '周期冰冻1.15s · 打断治疗 · 无伤害',
      cost: 75,
      damage: 0,
      range: 3.25,
      interval: 0,
      slow: 0.42,
      linger: 1.2,
      freezeInterval: 3.4,
      freezeDuration: 1.15,
      bossFreezeDuration: 0.35,
      color: 0x8de8ff,
    }),
  }),
  arc: Object.freeze({
    chain: Object.freeze({
      key: 'chain',
      name: '雷暴连锁',
      tag: '5目标连锁 · 220%破盾',
      cost: 155,
      damage: 38,
      range: 4.0,
      interval: 0.78,
      chain: 5,
      chainFalloff: 0.82,
      shieldMult: 2.2,
      color: 0x99b8ff,
    }),
    overload: Object.freeze({
      key: 'overload',
      name: '高压聚焦',
      tag: '单体锁定 · 连击最高+90%',
      cost: 160,
      damage: 44,
      range: 4.15,
      interval: 0.65,
      chain: 1,
      rampPerHit: 0.18,
      rampMax: 0.9,
      color: 0xf1a7ff,
    }),
  }),
});

const CLASSIC_MAP = getMap('classic');
export const LIGHTHOUSE = CLASSIC_MAP.lighthouse;
export const PATH = CLASSIC_MAP.paths[0].points;
export const PATH_LENGTH = CLASSIC_MAP.paths[0].length;

export function pathPosition(d) {
  return pathPositionOn(CLASSIC_MAP.paths[0], d);
}

export const roadDistance = (x, z) => roadDistanceForPaths(CLASSIC_MAP.paths, x, z);

export const PADS = CLASSIC_MAP.pads;

export const maxLevel = (type) => (type === 'factory' ? FACTORY_TIERS.length : 3);

export const factoryTier = (level = 1) =>
  FACTORY_TIERS[Math.max(0, Math.min(FACTORY_TIERS.length - 1, (level || 1) - 1))];

export const upgradeLoadDelta = (t) => {
  if (t.type === 'relay') return 0;
  if (t.type === 'factory') {
    if (t.level >= FACTORY_TIERS.length) return 0;
    return FACTORY_TIERS[t.level].load - FACTORY_TIERS[t.level - 1].load;
  }
  return 1;
};

export function stats(t) {
  const c = TYPES[t.type];
  if (t.type === 'factory') {
    const tier = factoryTier(t.level);
    return {
      ...c,
      name: tier.name,
      tierName: tier.name,
      load: tier.load,
      output: tier.output,
      range: 0,
      damage: 0,
      interval: 0,
      slow: 0,
      linger: 0,
      chain: 1,
      chainFalloff: 0.7,
    };
  }
  const n = (t.level || 1) - 1;
  const branchMap = BRANCHES[t.type];
  if (t.level >= 3 && branchMap) {
    const branchKey = t.branch && branchMap[t.branch] ? t.branch : Object.keys(branchMap)[0];
    const b = branchMap[branchKey];
    return {
      ...c,
      ...b,
      branch: branchKey,
      load: c.load + (t.type === 'relay' ? 0 : 2),
      slow: b.slow ?? CONFIG.net.slow,
      linger: b.linger ?? CONFIG.net.linger,
      chain: b.chain ?? 3,
      chainFalloff: b.chainFalloff ?? 0.7,
    };
  }
  return {
    ...c,
    damage: c.damage * (1 + 0.6 * n),
    range: c.range + (t.type === 'net' ? 0.2 : 0.25) * n,
    interval: c.interval / (1 + 0.13 * n),
    load: c.load + (t.type === 'relay' ? 0 : n),
    slow: t.type === 'net' ? CONFIG.net.slow : 0,
    linger: t.type === 'net' ? CONFIG.net.linger : 0,
    chain: t.type === 'arc' ? 3 : 1,
    chainFalloff: 0.7,
  };
}

export const upgradeCost = (t, branch = null) => {
  if (t.type === 'factory') {
    return FACTORY_TIERS[t.level]?.cost ?? 0;
  }
  if (t.level === 2 && BRANCHES[t.type]) {
    const map = BRANCHES[t.type];
    const key = branch && map[branch] ? branch : Object.keys(map)[0];
    return map[key].cost;
  }
  return Math.floor(TYPES[t.type].cost * (0.75 + 0.35 * (t.level - 1)));
};

export const sellValue = (t) => Math.floor(t.invested * CONFIG.refund);

export const BASE_ENEMY = { hp: 60, speed: 0.95 };
export const ENEMIES = {
  green: { name: '潮苔爬虫', hp: BASE_ENEMY.hp, speed: BASE_ENEMY.speed, slowFactor: 1, color: '#83bf68', traits: '基础 · 短肢圆壳', reward: 2 },
  red: { name: '赤鳍猎手', hp: BASE_ENEMY.hp * 2.5, speed: BASE_ENEMY.speed * 1.2, slowFactor: 1, color: '#e47762', traits: '快速 · 鳍刺猎手', reward: 2 },
  purple: { name: '紫甲深潜者', hp: BASE_ENEMY.hp * 5, speed: BASE_ENEMY.speed * 0.9, slowFactor: 0.5, color: '#b292e2', traits: '厚甲 · 抗缠绕50%', reward: 2 },
  raider: { name: '掠浪飞艇', hp: 95, speed: 1.52, slowFactor: 1, slowVuln: 1.25, color: '#f0b868', traits: '极速突袭 · 受减速/航灯照射时承伤+25%', reward: 3 },
  shield: { name: '晶壳护卫', hp: 150, shield: 120, speed: 0.85, slowFactor: 0.75, color: '#77c8e6', traits: '护盾120 · 普攻打盾减半 · 电弧/穿甲200%破盾', reward: 4 },
  healer: { name: '潮汐祭司', hp: 165, speed: 0.82, slowFactor: 0.85, healAmount: 28, healInterval: 2.6, healRadius: 2.4, color: '#65d6a4', traits: '周期治疗2.4格内友军 · 冰冻/聚光可封印4s', reward: 4 },
  jammer: { name: '脉冲水母', hp: 190, speed: 0.88, slowFactor: 0.7, jamRadius: 2.6, jamSlowRate: 0.65, color: '#df88d1', traits: '干扰2.6格内器械攻速-35% · 宜远程点杀', reward: 5 },
  boss: { name: '深海漩涡', hp: BASE_ENEMY.hp * 5 * 8, speed: BASE_ENEMY.speed * 0.75, slowFactor: 0.25, color: '#92bccc', traits: '最终Boss · 八头十腿 · 抗缠绕75% · 抵塔每4秒冲击15点', reward: 15 },
};

export const WAVE_COUNTS = getLevel('stage-1').waveCounts;

export function skyMoodForWave(wave, endless = false) {
  if (wave <= 0) return 'dusk';
  if (!endless && wave <= WAVE_SKIES.length) return WAVE_SKIES[wave - 1];
  const k = Math.max(0, wave - CONFIG.waves - 1);
  return ENDLESS.skies[k % ENDLESS.skies.length];
}

function buildEndlessCounts(w) {
  const k = Math.max(1, w - CONFIG.waves);
  const counts = {
    green: 20 + k * 3,
    red: 12 + k * 2,
    purple: 7 + k,
    raider: 6 + Math.floor(k * 1.2),
    shield: 4 + Math.floor(k * 0.8),
    healer: 2 + Math.floor(k * 0.6),
    jammer: 2 + Math.floor(k * 0.5),
    boss: k % 5 === 0 ? 1 : 0,
  };
  return Object.freeze(counts);
}

export function waveSpec(w, level = null, endless = false) {
  const lvl = level ? (typeof level === 'string' ? getLevel(level) : level) : getLevel('stage-1');
  const isEndlessWave = endless && w > CONFIG.waves;
  const counts = isEndlessWave
    ? buildEndlessCounts(w)
    : lvl.waveCounts[Math.max(0, Math.min(CONFIG.waves - 1, w - 1))];
  const left = { ...counts };
  const units = [];
  const pattern = ['green', 'green', 'red', 'raider', 'purple', 'shield', 'healer', 'jammer'];
  while (Object.entries(left).some(([k, v]) => k !== 'boss' && v > 0)) {
    const squad = [];
    for (const kind of pattern) {
      if ((left[kind] || 0) > 0) {
        squad.push(kind);
        left[kind]--;
      }
    }
    if (squad.length) units.push(squad);
  }

  const schedule = [];
  let at = 0;
  let inserted = false;
  let emitted = 0;
  const ordinary = Object.entries(counts).reduce((sum, [k, v]) => sum + (k === 'boss' ? 0 : v || 0), 0);
  const squadGap = isEndlessWave ? Math.max(0.58, 0.85 - 0.02 * (w - CONFIG.waves)) : 0.85;
  for (const squad of units) {
    for (const kind of squad) {
      schedule.push({ kind, at });
      at += squadGap;
      emitted++;
    }
    at += isEndlessWave ? 1.2 : 1.6;
    if (counts.boss && !inserted && emitted >= ordinary * 0.55) {
      at += 2;
      schedule.push({ kind: 'boss', at });
      at += 3.5;
      inserted = true;
    }
  }
  if (counts.boss && !inserted) {
    schedule.push({ kind: 'boss', at });
  }

  const reward = Math.round((CONFIG.rewardBase + Math.min(18, w) * CONFIG.rewardStep) * (lvl.rewardMult || 1));
  return {
    counts,
    schedule,
    count: schedule.length,
    hp: ENEMIES.green.hp,
    speed: ENEMIES.green.speed,
    reward,
    sky: skyMoodForWave(w, isEndlessWave),
  };
}

export class Game {
  constructor(options = {}) {
    this.reset(options);
  }

  reset(options = {}) {
    const levelId = options.levelId ?? this.levelId ?? 'stage-1';
    this.level = getLevel(levelId);
    this.levelId = this.level.id;
    const mapId = options.mapId ?? this.mapId ?? 'classic';
    this.map = getMap(mapId);
    this.mapId = this.map.id;
    this.pads = this.map.pads;
    this.lighthouse = this.map.lighthouse;
    this.paths = this.map.paths;
    this.bonusParts = options.bonusParts ?? this.bonusParts ?? 0;

    this.randomGameplay = options.randomGameplay ?? this.randomGameplay ?? false;
    this.seed = options.seed ?? (Math.floor(Math.random() * 0xffffffff) >>> 0);
    this.rng = createRng(this.seed);

    if (this.randomGameplay) {
      if (options.mutatorId) {
        this.mutator = NIGHT_MUTATORS.find((m) => m.id === options.mutatorId) || NIGHT_MUTATORS[0];
      } else {
        this.mutator = NIGHT_MUTATORS[Math.floor(this.rng() * NIGHT_MUTATORS.length)];
      }
      this.weatherPlan = Array.isArray(options.weatherPlan)
        ? [...options.weatherPlan]
        : buildWaveWeatherPlan(CONFIG.waves, this.rng);
    } else {
      this.mutator = null;
      this.weatherPlan = Array.from({ length: CONFIG.waves }, () => 'calm');
    }

    this.phase = 'build';
    this.transitioning = false;
    this.wave = 0;
    this.hp = 100;
    const baseParts = this.level.startParts + (this.level.id === 'stage-1' ? 0 : this.bonusParts);
    this.parts = this.mutator?.startPartsMult ? Math.round(baseParts * this.mutator.startPartsMult) : baseParts;
    this.baseCapacity = this.level.capacity + (this.mutator?.bonusCapacity || 0);
    this.towers = [{ id: 1, pad: 0, type: 'gun', level: 1, invested: 0, cooldown: 0, shots: 0 }];
    this.nextId = 2;
    this.enemies = [];
    this.events = [];
    this.elapsed = 0;
    this.waveTime = 0;
    this.spawned = 0;
    this.schedule = [];
    this.kills = 0;
    this.impacts = 0;
    this.leaks = 0;
    this.od = 0;
    this.odCD = 0;
    this.strikeCD = 0;
    this.casts = [];
    this.rewarded = 0;
    this.beam = false;
    this.aiming = false;
    this.paused = false;
    this.lastReward = 0;
    this.lastFactoryOutput = 0;
    this.totalFactoryParts = 0;
    this.factoryBuilt = false;
    this.bossSpawned = false;
    this.bossDefeated = false;
    this.endless = false;
    this.repairsUsed = 0;
    this.expandsUsed = 0;
    this.branchesBuilt = 0;
    this.maxRelaysBuilt = 0;
    this.damageLog = { gun: 0, net: 0, mortar: 0, arc: 0, strike: 0, keeper: 0, boat: 0, lightning: 0 };
    this.towerDamage = {};
    this.waveRecords = [];
    this.supportBoats = [];
    this.perks = {};
    this.pendingDraft = null;
    this.activeWeather = WEATHER_EVENTS.calm;
    this.escortShip = null;
    this.lightningCD = 0;
    this.tideLevel = 0.25;
    if (this.mutator?.starterBoat) {
      this.#addSupportBoat(this.mutator.starterBoat);
    }
    this.keeperInput = { x: 0, z: 0 };
    this.keeper = {
      x: this.lighthouse.x,
      z: this.lighthouse.z,
      facing: Math.PI * 0.75,
      hp: KEEPER_CONFIG.maxHp,
      maxHp: KEEPER_CONFIG.maxHp,
      inLighthouse: true,
      dead: false,
      respawnTimer: 0,
      invuln: 0,
      swingCD: 0,
      swingAnim: 0,
      hitFlash: 0,
      moving: false,
    };
  }

  pathPosition(d, lane = 0) {
    const p = this.paths[lane] || this.paths[0];
    return pathPositionOn(p, d);
  }

  laneLength(lane = 0) {
    return (this.paths[lane] || this.paths[0]).length;
  }

  roadDistance(x, z) {
    return roadDistanceForPaths(this.paths, x, z);
  }

  getWaveWeather(w = this.phase === 'build' ? this.wave + 1 : this.wave || 1) {
    if (!this.randomGameplay) return WEATHER_EVENTS.calm;
    const idx = Math.max(0, w - 1);
    let key = this.weatherPlan[idx];
    if (!key) {
      const cycle = ['springTide', 'thickFog', 'thunderstorm', 'escortMerchant', 'escortTreasure'];
      key = cycle[idx % cycle.length];
    }
    return WEATHER_EVENTS[key] || WEATHER_EVENTS.calm;
  }

  #addSupportBoat(boatType) {
    const anchors = this.map.harborAnchors || [];
    const idx = this.supportBoats.length;
    const anchor = anchors[idx % Math.max(1, anchors.length)] || { x: this.lighthouse.x + 3, z: this.lighthouse.z + 3, rotY: 0 };
    const boat = {
      id: this.nextId++,
      type: boatType,
      slot: idx,
      x: anchor.x,
      z: anchor.z,
      rotY: anchor.rotY || 0,
      cooldown: 0.4,
    };
    this.supportBoats.push(boat);
    return boat;
  }

  pickDraft(cardId) {
    if (!this.pendingDraft || this.phase !== 'build') {
      return { ok: false, error: '当前没有可选强化' };
    }
    const card = this.pendingDraft.choices.find((c) => c.id === cardId);
    if (!card) return { ok: false, error: '无效的选择卡片' };
    if (card.kind === 'boat') {
      this.#addSupportBoat(card.boatType);
    } else if (card.kind === 'perk') {
      this.perks[card.perkKey] = (this.perks[card.perkKey] || 0) + 1;
      if (card.bonusParts > 0) this.parts += card.bonusParts;
    } else if (card.kind === 'supply') {
      this.parts += 45;
      this.hp = Math.min(100, this.hp + 10);
    }
    this.pendingDraft = null;
    this.emit('draftPick', { card });
    return { ok: true, card };
  }

  rerollDraft() {
    if (!this.pendingDraft || this.phase !== 'build') return { ok: false, error: '当前不可刷新' };
    if (this.pendingDraft.rerolled) return { ok: false, error: '本轮已刷新过一次' };
    if (this.parts < 15) return { ok: false, error: '零件不足（需15）' };
    this.parts -= 15;
    this.pendingDraft = {
      ...this.pendingDraft,
      choices: rollDraftChoices(this, this.rng, 3),
      rerolled: true,
    };
    this.emit('draftReady', { draft: this.pendingDraft });
    return { ok: true, draft: this.pendingDraft };
  }

  skipDraft() {
    if (!this.pendingDraft) return false;
    this.pendingDraft = null;
    return true;
  }

  setKeeperInput(dx, dz) {
    this.keeperInput = {
      x: Number.isFinite(dx) ? Math.max(-1, Math.min(1, dx)) : 0,
      z: Number.isFinite(dz) ? Math.max(-1, Math.min(1, dz)) : 0,
    };
  }

  updateKeeper(dt, inCombat = this.phase === 'wave') {
    if (this.paused || this.phase === 'lost' || this.phase === 'won' || !Number.isFinite(dt) || dt <= 0) return;
    const k = this.keeper;
    if (!k) return;

    if (k.dead) {
      k.respawnTimer = Math.max(0, k.respawnTimer - dt);
      if (k.respawnTimer <= 1e-9) {
      k.dead = false;
      k.hp = k.maxHp;
      k.inLighthouse = true;
      k.x = this.lighthouse.x;
      k.z = this.lighthouse.z;
      k.invuln = 0.6;
      this.emit('keeperRespawn', { x: k.x, z: k.z });
      }
      return;
    }

    k.invuln = Math.max(0, k.invuln - dt);
    k.swingCD = Math.max(0, k.swingCD - dt);
    k.swingAnim = Math.max(0, k.swingAnim - dt);
    k.hitFlash = Math.max(0, k.hitFlash - dt);

    const ix = this.keeperInput?.x || 0;
    const iz = this.keeperInput?.z || 0;
    const len = Math.hypot(ix, iz);
    if (len > 1e-4) {
      const nx = ix / len;
      const nz = iz / len;
      k.x += nx * KEEPER_CONFIG.speed * dt;
      k.z += nz * KEEPER_CONFIG.speed * dt;
      const clamped = clampPointToMap(this.map, k.x, k.z);
      k.x = clamped.x;
      k.z = clamped.z;
      k.facing = Math.atan2(nx, nz);
      k.moving = true;
    } else {
      k.moving = false;
    }

    const distLh = Math.hypot(k.x - this.lighthouse.x, k.z - this.lighthouse.z);
    k.inLighthouse = distLh <= KEEPER_CONFIG.shelterRadius;
    if (k.inLighthouse) {
      const healMult = 1 + 0.5 * this.supportBoats.filter((b) => b.type === 'repairship').length;
      k.hp = Math.min(k.maxHp, k.hp + KEEPER_CONFIG.healRate * healMult * dt);
      return;
    }

    if (!inCombat) return;

    // Auto-swing wooden stick with brief stagger slow (no backward knockback)
    if (k.swingCD <= 0) {
      let closest = null;
      let bestDist = Infinity;
      for (const e of this.enemies) {
        if (e.resolved || e.hp <= 0) continue;
        const d = Math.hypot(e.x - k.x, e.z - k.z);
        if (d <= KEEPER_CONFIG.meleeRange && d < bestDist) {
          bestDist = d;
          closest = e;
        }
      }
      if (closest) {
        const fury = (this.perks?.keeperFury || 0) > 0;
        const dmg = KEEPER_CONFIG.meleeDamage + (fury ? KEEPER_CONFIG.furyDamageBonus : 0);
        k.facing = Math.atan2(closest.x - k.x, closest.z - k.z);
        k.swingCD = KEEPER_CONFIG.meleeInterval;
        k.swingAnim = 0.24;
        this.damage(closest, dmg, 'keeper');
        if (!closest.resolved && !closest.atTower) {
          const resistance = closest.slowFactor ?? ENEMIES[closest.kind]?.slowFactor ?? 1;
          closest.slowSources ??= {};
          closest.slowSources['keeper-stagger'] = {
            strength: KEEPER_CONFIG.staggerSlow * resistance,
            until: this.elapsed + (fury ? KEEPER_CONFIG.furyStaggerDuration : KEEPER_CONFIG.staggerDuration),
          };
          this.refreshSlow(closest);
        }
        if (fury) {
          for (const other of this.enemies) {
            if (other.id !== closest.id && !other.resolved && Math.hypot(other.x - closest.x, other.z - closest.z) <= 1.65) {
              this.damage(other, dmg * 0.6, 'keeper');
            }
          }
        }
        this.emit('keeperSwing', { x: k.x, z: k.z, tx: closest.x, tz: closest.z });
      }
    }

    // Monsters push the keeper backward/aside rather than being blocked
    let totalPushX = 0;
    let totalPushZ = 0;
    for (const e of this.enemies) {
      if (e.resolved || e.hp <= 0) continue;
      const pReach = e.kind === 'boss' ? KEEPER_CONFIG.bossPushRange : KEEPER_CONFIG.pushRange;
      const rx = k.x - e.x;
      const rz = k.z - e.z;
      const dist = Math.hypot(rx, rz);
      if (dist <= pReach) {
        let fx = 0;
        let fz = 0;
        if (!e.atTower) {
          const ahead = this.pathPosition(e.distance + 0.35, e.lane || 0);
          const tx = ahead.x - e.x;
          const tz = ahead.z - e.z;
          const tLen = Math.hypot(tx, tz);
          if (tLen > 1e-4) {
            fx = tx / tLen;
            fz = tz / tLen;
          }
        }
        if (Math.hypot(fx, fz) < 1e-4) {
          if (dist > 1e-4) {
            fx = rx / dist;
            fz = rz / dist;
          } else {
            fx = 1;
            fz = 0;
          }
        }
        const px = fx + (dist > 1e-4 ? (rx / dist) * 0.35 : 0);
        const pz = fz + (dist > 1e-4 ? (rz / dist) * 0.35 : 0);
        const pLen = Math.hypot(px, pz) || 1;
        const speed = KEEPER_CONFIG.pushSpeed[e.kind] ?? KEEPER_CONFIG.pushSpeed.normal;
        totalPushX += (px / pLen) * speed;
        totalPushZ += (pz / pLen) * speed;
      }
    }
    const pushMag = Math.hypot(totalPushX, totalPushZ);
    if (pushMag > 1e-4) {
      const capped = Math.min(pushMag, 10.0);
      const scale = capped / pushMag;
      k.x += totalPushX * scale * dt;
      k.z += totalPushZ * scale * dt;
      const clamped = clampPointToMap(this.map, k.x, k.z);
      k.x = clamped.x;
      k.z = clamped.z;
      k.inLighthouse = Math.hypot(k.x - this.lighthouse.x, k.z - this.lighthouse.z) <= KEEPER_CONFIG.shelterRadius;
    }

    // Enemy contact/retaliation damage with brief invulnerability frames
    if (!k.inLighthouse && k.invuln <= 0) {
      let attacker = null;
      for (const e of this.enemies) {
        if (e.resolved || e.hp <= 0) continue;
        const reach = e.kind === 'boss' ? KEEPER_CONFIG.bossContactRange : KEEPER_CONFIG.contactRange;
        if (Math.hypot(e.x - k.x, e.z - k.z) <= reach) {
          attacker = e;
          break;
        }
      }
      if (attacker) {
        const dmg = KEEPER_CONFIG.enemyDamage[attacker.kind] ?? 10;
        k.hp = Math.max(0, k.hp - dmg);
        k.invuln = KEEPER_CONFIG.invulnDuration;
        k.hitFlash = 0.28;
        if (k.hp <= 0) {
          const lostParts = Math.min(this.parts, KEEPER_CONFIG.deathPenalty);
          this.parts = Math.max(0, this.parts - lostParts);
          k.dead = true;
          k.respawnTimer = KEEPER_CONFIG.respawnTime;
          k.inLighthouse = true;
          k.x = this.lighthouse.x;
          k.z = this.lighthouse.z;
          k.moving = false;
          this.emit('keeperDown', { lostParts });
        } else {
          this.emit('keeperHurt', { dmg, hp: k.hp, lowHp: k.hp <= KEEPER_CONFIG.lowHp });
        }
      }
    }
  }

  get canManage() {
    return !this.transitioning && this.hp > 0 && (this.phase === 'build' || this.phase === 'wave');
  }

  get maxExpands() {
    return this.level?.maxExpands ?? 4;
  }

  isTowerDisabled(type) {
    return !!this.level?.disabledTowers?.includes(type);
  }

  isNight(w = this.wave || 1) {
    if (this.endless && w > CONFIG.waves) return true;
    if (this.randomGameplay && this.getWaveWeather(w)?.forcesFog) return true;
    const mutNight = this.mutator?.nightFromWave;
    const effNightFrom =
      mutNight && this.level.nightFromWave !== null
        ? Math.min(mutNight, this.level.nightFromWave)
        : mutNight ?? this.level.nightFromWave;
    return effNightFrom !== null && w >= effNightFrom;
  }

  skyMood() {
    if (this.phase === 'won') return 'dawn';
    const w = this.phase === 'build' ? this.wave + 1 : this.wave || 1;
    return skyMoodForWave(w, this.endless);
  }

  repairReason() {
    return !this.canManage
      ? '本局已结束或正在重新开始'
      : this.hp >= 100
        ? '已完好'
        : this.parts < CONFIG.repairCost
          ? `零件不足 · 需要${CONFIG.repairCost}`
          : '';
  }

  expandReason() {
    if (!this.canManage) return '本局已结束或正在重新开始';
    if (this.expandsUsed >= this.maxExpands) return `已达本关扩容上限（${this.maxExpands}次）`;
    if (this.parts < CONFIG.gridCost) return `零件不足 · 需要${CONFIG.gridCost}`;
    return '';
  }

  get load() {
    return this.towers.reduce((n, t) => n + stats(t).load, 0);
  }

  get capacity() {
    return this.baseCapacity + this.towers.filter((t) => t.type === 'relay').reduce((n, t) => n + 3 * t.level, 0);
  }

  get unspawned() {
    return Math.max(0, this.schedule.length - this.spawned);
  }

  get hour() {
    if (!this.wave) return 0;
    if (this.phase === 'build' || this.phase === 'won') return this.wave;
    return Math.min(this.wave - 0.01, this.wave - 1 + Math.min(0.99, this.waveTime / Math.max(45, (this.schedule.at(-1)?.at || 0) + 30)));
  }

  emit(type, data = {}) {
    this.events.push({ type, ...data });
  }

  reason(type, pad) {
    type = type === 'frost' ? 'net' : type;
    if (!this.canManage) return '本局已结束或正在重新开始';
    if (!TYPES[type] || !this.pads[pad]) return '请选择有效器械和基座';
    if (this.isTowerDisabled(type)) return `本关「${this.level.name}」禁用${TYPES[type].name}`;
    if (type === 'factory' && this.factoryBuilt) {
      return this.towers.some((t) => t.type === 'factory') ? '每局仅可建造一座零件厂' : '本局零件厂已建造过，无法重建';
    }
    if (this.towers.some((t) => t.pad === pad)) return '基座已安装器械';
    if (this.parts < TYPES[type].cost) return '零件不足';
    if (this.load + TYPES[type].load > this.capacity) return '电网负载不足，请扩容';
    return '';
  }

  build(type, pad) {
    type = type === 'frost' ? 'net' : type;
    const error = this.reason(type, pad);
    if (error) return { ok: false, error };
    this.parts -= TYPES[type].cost;
    const t = { id: this.nextId++, pad, type, level: 1, invested: TYPES[type].cost, cooldown: 0, shots: 0, freezeCD: 0 };
    if (type === 'factory') {
      this.factoryBuilt = true;
      t.produced = 0;
      t.waveActiveLevel = this.phase === 'wave' ? 0 : 1;
    }
    this.towers.push(t);
    if (type === 'relay') {
      this.maxRelaysBuilt = Math.max(this.maxRelaysBuilt, this.towers.filter((x) => x.type === 'relay').length);
    }
    this.emit('build', { pad, tower: t });
    return { ok: true, tower: t };
  }

  getFactoryOutput(level, weather = this.activeWeather) {
    if (!level || level <= 0) return 0;
    const base = factoryTier(level).output;
    let mult = 1;
    if ((this.perks?.factoryOverclock || 0) > 0) mult *= 1.25;
    if (this.mutator?.factoryOutputMult) mult *= this.mutator.factoryOutputMult;
    if (weather?.factoryMult) mult *= weather.factoryMult;
    const boatBonus = (this.perks?.portLogistics || 0) > 0 ? this.supportBoats.length * 6 : 0;
    return Math.ceil(base * mult) + boatBonus;
  }

  getUpgradeCost(t, branch = null) {
    const base = upgradeCost(t, branch);
    if (t.type !== 'factory') return base;
    const discount = ((this.perks?.factoryOverclock || 0) > 0 ? 0.2 : 0) + (this.mutator?.factoryUpgradeDiscount || 0);
    return Math.max(1, Math.floor(base * Math.max(0.5, 1 - discount)));
  }

  upgrade(id, branch = null) {
    const t = this.towers.find((t) => t.id === id);
    if (!t || !this.canManage) return { ok: false, error: '器械不存在或当前不可操作' };
    if (t.level >= maxLevel(t.type)) return { ok: false, error: '已达最高等级' };
    const branchMap = BRANCHES[t.type];
    let chosenBranch = null;
    if (t.level === 2 && branchMap) {
      if (branch !== null) {
        if (!branchMap[branch]) return { ok: false, error: '无效的专精分支' };
        chosenBranch = branch;
      } else {
        chosenBranch = Object.keys(branchMap)[0];
      }
    }
    const cost = this.getUpgradeCost(t, chosenBranch);
    if (this.parts < cost) return { ok: false, error: '升级零件不足' };
    const loadDelta = upgradeLoadDelta(t);
    if (loadDelta > 0 && this.load + loadDelta > this.capacity) return { ok: false, error: '升级负载不足' };
    this.parts -= cost;
    t.invested += cost;
    t.level++;
    if (t.type === 'factory' && this.phase === 'build') {
      t.waveActiveLevel = t.level;
    }
    if (chosenBranch) {
      t.branch = chosenBranch;
      this.branchesBuilt++;
    }
    this.emit('upgrade', { id: t.id, level: t.level, branch: t.branch || null });
    return { ok: true, branch: t.branch || null };
  }

  sell(id) {
    const t = this.towers.find((t) => t.id === id);
    if (!t || !this.canManage) return false;
    if (t.type === 'relay' && this.load > this.capacity - 3 * t.level) return false;
    this.parts += sellValue(t);
    this.towers = this.towers.filter((x) => x !== t);
    if (t.type === 'net') {
      for (const e of this.enemies) {
        if (e.slowSources) delete e.slowSources[t.id];
        this.refreshSlow(e);
      }
    }
    return true;
  }

  repair() {
    if (this.repairReason()) return false;
    this.parts -= CONFIG.repairCost;
    this.hp = Math.min(100, this.hp + CONFIG.repairAmount);
    this.repairsUsed++;
    return true;
  }

  expand() {
    if (this.expandReason()) return false;
    this.parts -= CONFIG.gridCost;
    this.baseCapacity += CONFIG.gridGain;
    this.expandsUsed++;
    return true;
  }

  continueEndless() {
    if (this.phase !== 'won' || this.endless) return false;
    this.endless = true;
    this.phase = 'build';
    this.od = 0;
    this.odCD = 0;
    this.strikeCD = 0;
    this.aiming = false;
    this.casts = [];
    this.emit('endless', { wave: this.wave });
    return true;
  }

  start() {
    if (this.transitioning || this.phase !== 'build') return false;
    if (!this.endless && this.wave >= CONFIG.waves) return false;
    this.wave++;
    this.phase = 'wave';
    this.pendingDraft = null;
    this.waveTime = 0;
    this.spawned = 0;
    this.lastFactoryOutput = 0;
    for (const t of this.towers) {
      if (t.type === 'factory') t.waveActiveLevel = t.level;
    }
    this.schedule = waveSpec(this.wave, this.level, this.endless).schedule;
    this.activeWeather = this.getWaveWeather(this.wave);
    this.tideLevel = this.activeWeather.tideHeight || 0.35;
    this.lightningCD = this.activeWeather.lightningInterval ? 2.2 : 0;
    this.escortShip = this.activeWeather.escort
      ? {
          kind: this.activeWeather.escort,
          progress: 0,
          duration: 24,
          active: true,
          rewarded: false,
          failed: false,
        }
      : null;
    this.aiming = false;
    this.casts = [];
    this.waveStart = {
      damage: { ...this.damageLog },
      leaks: this.leaks,
      impacts: this.impacts,
      kills: this.kills,
    };
    this.emit('start', { wave: this.wave, night: this.isNight(this.wave), weather: this.activeWeather });
    return true;
  }

  overdrive() {
    if (this.level.overdriveDisabled || this.phase !== 'wave' || this.paused || this.odCD > 0) return false;
    const cdMult = (this.perks?.rapidLight || 0) > 0 ? 0.8 : 1;
    this.od = CONFIG.overdrive.duration;
    this.odCD = CONFIG.overdrive.cooldown * cdMult;
    this.emit('overdrive', { targets: this.towers.map((t) => ({ pad: t.pad, attack: stats(t).damage > 0 })) });
    return true;
  }

  beginAim() {
    if (this.phase !== 'wave' || this.paused || this.strikeCD > 0) return false;
    this.aiming = !this.aiming;
    return true;
  }

  cancelAim() {
    this.aiming = false;
  }

  strike(x, z) {
    if (!this.aiming || this.phase !== 'wave' || this.paused || this.strikeCD > 0 || !Number.isFinite(x) || !Number.isFinite(z) || this.roadDistance(x, z) > 0.85) {
      return false;
    }
    const cdMult = (this.perks?.rapidLight || 0) > 0 ? 0.8 : 1;
    this.aiming = false;
    this.strikeCD = CONFIG.strike.cooldown * (this.level.strikeCooldownMult || 1) * cdMult;
    const cast = { id: this.nextId++, x, z, age: 0 };
    this.casts.push(cast);
    this.emit('strikeCharge', { ...cast });
    return true;
  }

  spawn(kind = this.schedule[this.spawned]?.kind) {
    if (!ENEMIES[kind]) return null;
    const def = ENEMIES[kind];
    const endlessScale = this.endless && this.wave > CONFIG.waves ? Math.pow(ENDLESS.hpGrowth, this.wave - CONFIG.waves) : 1;
    const bossScale = kind === 'boss' ? (this.level.bossHpMult || 1) : 1;
    const mutHpScale = this.mutator?.enemyHpMult || 1;
    const hp = Math.round(def.hp * endlessScale * bossScale * mutHpScale);
    const shield = Math.round((def.shield || 0) * endlessScale);
    const lane = kind === 'boss' ? 0 : this.spawned % this.paths.length;
    const e = {
      id: this.nextId++,
      lane,
      distance: 0,
      ...this.pathPosition(0, lane),
      hp,
      maxHp: hp,
      shield,
      maxShield: shield,
      speed: def.speed,
      kind,
      slowFactor: def.slowFactor,
      slow: 0,
      slowUntil: 0,
      freeze: 0,
      healCD: def.healInterval ? def.healInterval * 0.6 : 0,
      healSilence: 0,
      burnDps: 0,
      burnUntil: 0,
      beamLit: false,
      searchLit: false,
      lit: true,
      resolved: false,
      hit: 0,
      atTower: false,
      impactCD: 0,
    };
    this.enemies.push(e);
    this.spawned++;
    if (kind === 'boss') {
      this.bossSpawned = true;
      this.emit('bossSpawn', { id: e.id });
    }
    return e;
  }

  damage(e, n, source = 'strike', towerId = null, opts = {}) {
    if (e.resolved || e.hp <= 0 || !Number.isFinite(n) || n <= 0) return;
    let amount = n;
    if (opts.armorBonus && (e.kind === 'purple' || e.kind === 'boss' || e.kind === 'shield')) {
      amount *= opts.armorBonus;
    }
    if (e.kind === 'raider' && (e.slow > 0 || e.beamLit || e.searchLit)) {
      amount *= ENEMIES.raider.slowVuln || 1.25;
    }
    if ((this.perks?.beamVuln || 0) > 0 && (e.beamLit || e.searchLit)) {
      amount *= 1.22;
    }
    if (this.mutator?.litDamageBonus && (e.beamLit || e.searchLit)) {
      amount *= 1 + this.mutator.litDamageBonus;
    }
    if (source === 'arc') {
      if (this.activeWeather?.arcMult && this.activeWeather.arcMult !== 1) {
        amount *= this.activeWeather.arcMult;
      }
      if ((this.perks?.netShock || 0) > 0 && (e.slow > 0 || e.freeze > 0)) {
        amount *= 1.3;
      }
    }

    let actual = 0;
    if ((e.shield || 0) > 0) {
      const shieldMult = opts.shieldMult ?? (source === 'arc' ? 1.6 : source === 'strike' ? 1.5 : 0.5);
      const shieldPower = amount * shieldMult;
      const absorbed = Math.min(e.shield, shieldPower);
      e.shield -= absorbed;
      actual += absorbed;
      this.emit('shieldHit', { id: e.id, x: e.x, z: e.z });
      const overflowRatio = shieldPower > 0 ? Math.max(0, (shieldPower - absorbed) / shieldPower) : 0;
      amount *= overflowRatio;
    }

    if (amount > 0) {
      const hpLoss = Math.min(e.hp, amount);
      e.hp = Math.max(0, e.hp - amount);
      actual += hpLoss;
    }

    this.damageLog[source] = (this.damageLog[source] || 0) + actual;
    if (towerId !== null) this.towerDamage[towerId] = (this.towerDamage[towerId] || 0) + actual;
    e.hit = 0.2;
    this.emit('hurt', { id: e.id, x: e.x, z: e.z, damage: actual, source });
    if (e.hp <= 0) {
      e.resolved = true;
      this.parts += ENEMIES[e.kind]?.reward ?? 2;
      this.kills++;
      if (e.kind === 'boss') this.bossDefeated = true;
      this.emit('kill', { x: e.x, z: e.z, kind: e.kind });
    }
  }

  impact(e) {
    this.impacts++;
    this.hp = Math.max(0, this.hp - CONFIG.impact);
    this.emit('impact', { boss: e.kind === 'boss' });
    if (this.hp === 0) this.fail();
  }

  fail() {
    this.phase = 'lost';
    this.aiming = false;
    this.casts = [];
    this.od = 0;
    this.recordWave();
    this.emit('lost', { summary: this.summary() });
  }

  summary() {
    return {
      levelId: this.levelId,
      won: this.phase === 'won' || (this.endless && this.rewarded >= CONFIG.waves),
      wave: this.wave,
      rewarded: this.rewarded,
      hp: this.hp,
      kills: this.kills,
      leaks: this.leaks,
      impacts: this.impacts,
      repairsUsed: this.repairsUsed,
      expandsUsed: this.expandsUsed,
      branchesBuilt: this.branchesBuilt,
      maxRelaysBuilt: this.maxRelaysBuilt,
      factoryBuilt: this.factoryBuilt,
      totalFactoryParts: this.totalFactoryParts,
      damageLog: { ...this.damageLog },
    };
  }

  evaluateResult() {
    return evaluateStars(this.level, this.summary());
  }

  recordWave() {
    if (!this.waveStart) return;
    this.waveRecords.push({
      wave: this.wave,
      phase: this.phase,
      hp: this.hp,
      parts: this.parts,
      seconds: +this.waveTime.toFixed(2),
      leaks: this.leaks - this.waveStart.leaks,
      impacts: this.impacts - this.waveStart.impacts,
      kills: this.kills - this.waveStart.kills,
      damage: Object.fromEntries(Object.entries(this.damageLog).map(([k, v]) => [k, +(v - this.waveStart.damage[k]).toFixed(2)])),
    });
    this.waveStart = null;
  }

  finishWave() {
    if (this.hp <= 0) {
      if (this.phase === 'wave') this.fail();
      return false;
    }
    const bossNeeded = waveSpec(this.wave, this.level, this.endless).counts.boss > 0;
    if (
      this.rewarded >= this.wave ||
      this.phase !== 'wave' ||
      this.spawned !== this.schedule.length ||
      this.enemies.some((e) => !e.resolved) ||
      (bossNeeded && (!this.bossSpawned || !this.bossDefeated))
    ) {
      return false;
    }
    this.rewarded = this.wave;
    const baseSpecReward = waveSpec(this.wave, this.level, this.endless).reward;
    const weatherMult = this.activeWeather?.rewardMult || 1;
    const mutRewardMult = this.mutator?.rewardMult || 1;
    this.lastReward = Math.round(baseSpecReward * weatherMult * mutRewardMult);
    const factory = this.towers.find((t) => t.type === 'factory');
    const activeFactoryLevel = factory ? (factory.waveActiveLevel ?? factory.level) : 0;
    this.lastFactoryOutput = activeFactoryLevel > 0 ? this.getFactoryOutput(activeFactoryLevel, this.activeWeather) : 0;

    // Coastal support boat wave-clear settlement (trawler parts + repairship HP)
    const trawlerCount = this.supportBoats.filter((b) => b.type === 'trawler').length;
    const repairCount = this.supportBoats.filter((b) => b.type === 'repairship').length;
    const boatParts = trawlerCount * BOAT_TYPES.trawler.partsPerWave;
    const boatHeal = repairCount > 0 ? Math.min(100 - this.hp, repairCount * BOAT_TYPES.repairship.healPerWave) : 0;
    if (boatHeal > 0) this.hp = Math.min(100, this.hp + boatHeal);

    this.parts += this.lastReward + this.lastFactoryOutput + boatParts;
    this.totalFactoryParts += this.lastFactoryOutput;
    if (factory) {
      if (this.lastFactoryOutput > 0) {
        factory.produced = (factory.produced || 0) + this.lastFactoryOutput;
      }
      factory.waveActiveLevel = factory.level;
    }
    this.od = 0;
    this.odCD = 0;
    this.strikeCD = 0;
    this.aiming = false;
    this.casts = [];
    this.escortShip = null;
    this.tideLevel = 0.25;
    this.phase = !this.endless && this.wave === CONFIG.waves ? 'won' : 'build';
    this.recordWave();
    this.emit(this.phase === 'won' ? 'won' : 'clear', {
      wave: this.wave,
      endless: this.endless,
      baseReward: this.lastReward,
      factoryOutput: this.lastFactoryOutput,
      boatParts,
      boatHeal,
      summary: this.summary(),
    });
    if (boatParts > 0 || boatHeal > 0) {
      this.emit('boatSupport', { parts: boatParts, heal: boatHeal });
    }
    if (factory && this.lastFactoryOutput > 0) {
      this.emit('factoryProduce', { pad: factory.pad, amount: this.lastFactoryOutput, level: activeFactoryLevel });
    }
    if (this.randomGameplay && this.phase === 'build') {
      this.pendingDraft = {
        wave: this.wave,
        choices: rollDraftChoices(this, this.rng, 3),
        rerolled: false,
      };
      this.emit('draftReady', { draft: this.pendingDraft });
    }
    return true;
  }

  refreshSlow(e) {
    const sources = e.slowSources || {};
    for (const [id, source] of Object.entries(sources)) {
      if (source.until <= this.elapsed) delete sources[id];
    }
    e.slow = Math.max(0, ...Object.values(sources).map((s) => s.strength));
    e.slowUntil = Math.max(0, ...Object.values(sources).map((s) => s.until));
  }

  refreshIllumination() {
    const night = this.isNight(this.wave);
    const relays = night ? this.towers.filter((t) => t.type === 'relay') : [];
    const searchBoats = this.supportBoats.filter((b) => b.type === 'searchboat');
    const lightRadius = this.beam ? DARK.beamRadius : DARK.lighthouseRadius;
    for (const e of this.enemies) {
      if (e.resolved) continue;
      const distLh = Math.hypot(e.x - this.lighthouse.x, e.z - this.lighthouse.z);
      e.beamLit = this.beam && distLh < 4;
      e.searchLit = searchBoats.some((b) => Math.hypot(e.x - b.x, e.z - b.z) <= BOAT_TYPES.searchboat.radius);
      if (!night) {
        e.lit = true;
      } else {
        e.lit =
          e.kind === 'boss' ||
          distLh <= lightRadius ||
          e.searchLit ||
          relays.some((r) => {
            const p = this.pads[r.pad];
            return Math.hypot(e.x - p.x, e.z - p.z) <= DARK.relayRadius + (r.level - 1) * 0.4;
          }) ||
          this.casts.some((c) => Math.hypot(e.x - c.x, e.z - c.z) <= CONFIG.strike.radius + 0.8);
      }
    }
  }

  update(dt) {
    if (this.phase !== 'wave' || this.paused) return;
    for (let remaining = Math.max(0, Math.min(dt, 0.25)); remaining > 1e-9 && this.phase === 'wave'; ) {
      const step = Math.min(1 / 60, remaining);
      this.step(step);
      remaining -= step;
    }
  }

  step(dt) {
    this.elapsed += dt;
    this.waveTime += dt;
    this.od = Math.max(0, this.od - dt);
    this.odCD = Math.max(0, this.odCD - dt);
    this.strikeCD = Math.max(0, this.strikeCD - dt);

    while (this.spawned < this.schedule.length && this.schedule[this.spawned].at <= this.waveTime) {
      this.spawn();
    }

    // Periodic freeze pulse from frost-branch nets
    for (const t of this.towers) {
      if (t.type !== 'net') continue;
      const s = stats(t);
      if (!s.freezeInterval) continue;
      t.freezeCD = (t.freezeCD ?? 0) - dt;
      const p = this.pads[t.pad];
      if (t.freezeCD <= 0) {
        const victims = this.enemies.filter((e) => !e.resolved && Math.hypot(e.x - p.x, e.z - p.z) <= s.range);
        if (victims.length) {
          t.freezeCD = s.freezeInterval;
          for (const e of victims) {
            const dur = e.kind === 'boss' ? s.bossFreezeDuration : s.freezeDuration;
            e.freeze = Math.max(e.freeze || 0, dur);
            e.healSilence = Math.max(e.healSilence || 0, 4);
          }
          this.emit('freezePulse', { pad: t.pad, x: p.x, z: p.z, range: s.range });
        } else {
          t.freezeCD = 0;
        }
      }
    }

    const searchBoats = this.supportBoats.filter((b) => b.type === 'searchboat');
    for (const e of this.enemies) {
      if (e.resolved) continue;
      e.hit = Math.max(0, e.hit - dt);
      e.freeze = Math.max(0, (e.freeze || 0) - dt);
      e.healSilence = Math.max(0, (e.healSilence || 0) - dt);
      const resistance = e.slowFactor ?? ENEMIES[e.kind]?.slowFactor ?? 1;
      e.slowSources ??= {};

      for (const t of this.towers) {
        if (t.type !== 'net') continue;
        const p = this.pads[t.pad];
        const s = stats(t);
        if (Math.hypot(e.x - p.x, e.z - p.z) <= s.range) {
          e.slowSources[t.id] = {
            strength: s.slow * resistance,
            until: this.elapsed + s.linger,
          };
        }
      }
      for (const sb of searchBoats) {
        if (Math.hypot(e.x - sb.x, e.z - sb.z) <= BOAT_TYPES.searchboat.radius) {
          e.slowSources[`boat-${sb.id}`] = {
            strength: BOAT_TYPES.searchboat.slow * resistance,
            until: this.elapsed + 0.35,
          };
        }
      }
      this.refreshSlow(e);

      // Mortar cluster burn DoT
      if ((e.burnUntil || 0) > this.elapsed && (e.burnDps || 0) > 0) {
        this.damage(e, e.burnDps * dt, 'mortar', e.burnTowerId ?? null);
        if (e.resolved) continue;
      }

      // Healer ability
      const def = ENEMIES[e.kind];
      if (def?.healInterval) {
        e.healCD = (e.healCD ?? def.healInterval) - dt;
        if (e.healCD <= 0) {
          if (e.freeze <= 0 && e.healSilence <= 0) {
            let healedAny = false;
            for (const ally of this.enemies) {
              if (ally.resolved || ally.hp <= 0 || ally.hp >= ally.maxHp) continue;
              if (Math.hypot(ally.x - e.x, ally.z - e.z) <= def.healRadius) {
                ally.hp = Math.min(ally.maxHp, ally.hp + def.healAmount);
                healedAny = true;
              }
            }
            if (healedAny) this.emit('heal', { x: e.x, z: e.z, radius: def.healRadius });
            e.healCD = def.healInterval;
          } else {
            e.healCD = 0.5;
          }
        }
      }

      const beamSlow = this.beam && Math.hypot(e.x - this.lighthouse.x, e.z - this.lighthouse.z) < 4 ? 0.15 * resistance : 0;
      const weatherSpeedMult = (this.activeWeather?.speedMult || 1) * (this.mutator?.enemySpeedMult || 1);
      const laneLen = this.laneLength(e.lane || 0);
      if (e.freeze <= 0) {
        if (e.atTower) {
          e.impactCD -= dt;
          if (e.impactCD <= 1e-9) {
            this.impact(e);
            e.impactCD += CONFIG.bossImpactInterval;
          }
        } else {
          e.distance = Math.min(laneLen, e.distance + e.speed * weatherSpeedMult * (1 - Math.max(e.slow, beamSlow)) * dt);
          Object.assign(e, this.pathPosition(e.distance, e.lane || 0));
          if (e.distance >= laneLen) {
            if (e.kind === 'boss') {
              e.atTower = true;
              e.impactCD = CONFIG.bossImpactInterval;
            } else {
              e.resolved = true;
              this.leaks++;
            }
            this.impact(e);
          }
        }
      }
      if (this.phase !== 'wave') return;
    }

    this.refreshIllumination();

    // Weather thunderstorm lightning strikes
    if (this.activeWeather?.lightningInterval > 0) {
      this.lightningCD -= dt;
      if (this.lightningCD <= 0) {
        this.lightningCD += this.activeWeather.lightningInterval;
        const live = this.enemies.filter((e) => !e.resolved && e.hp > 0);
        if (live.length) {
          const idx = Math.floor(this.rng() * live.length);
          const target = live[idx];
          for (const v of live) {
            if (!v.resolved && Math.hypot(v.x - target.x, v.z - target.z) <= 1.65) {
              this.damage(v, 55, 'lightning');
            }
          }
          this.emit('weatherLightning', { x: target.x, z: target.z });
        }
      }
    }

    // Escort ship progress & completion reward
    if (this.escortShip && this.escortShip.active && !this.escortShip.rewarded) {
      this.escortShip.progress = Math.min(1, this.escortShip.progress + dt / this.escortShip.duration);
      if (this.escortShip.progress >= 1 && this.hp > 0) {
        this.escortShip.rewarded = true;
        this.escortShip.active = false;
        if (this.escortShip.kind === 'treasure') {
          const bonusBoatPool = ['gunboat', 'searchboat', 'trawler', 'repairship'];
          const pickedBoat = bonusBoatPool[Math.floor(this.rng() * bonusBoatPool.length)];
          this.parts += 65;
          this.#addSupportBoat(pickedBoat);
          this.emit('escortSuccess', { kind: 'treasure', parts: 65, bonusBoat: pickedBoat });
        } else {
          this.parts += 40;
          this.emit('escortSuccess', { kind: 'merchant', parts: 40, bonusBoat: null });
        }
      }
    }

    // Coastal patrol gunboat fire
    for (const b of this.supportBoats) {
      if (b.type !== 'gunboat') continue;
      b.cooldown -= dt;
      if (b.cooldown <= 0) {
        const visible = this.enemies
          .filter((e) => !e.resolved && e.hp > 0 && (!this.isNight(this.wave) || e.lit))
          .sort((a, c) => c.distance - a.distance);
        if (visible.length) {
          const target = visible[0];
          b.cooldown += BOAT_TYPES.gunboat.interval;
          this.damage(target, BOAT_TYPES.gunboat.damage, 'boat');
          this.emit('boatShot', { from: { x: b.x, z: b.z }, to: { x: target.x, z: target.z } });
        } else {
          b.cooldown = 0;
        }
      }
    }

    // A cast owns a single damage event. Particle meshes are never combat entities.
    const landed = [];
    for (const cast of this.casts) {
      cast.age += dt;
      if (cast.age + 1e-9 >= CONFIG.strike.charge + CONFIG.strike.travel) {
        let hits = 0;
        for (const e of this.enemies) {
          if (!e.resolved && Math.hypot(e.x - cast.x, e.z - cast.z) <= CONFIG.strike.radius) {
            e.healSilence = Math.max(e.healSilence || 0, 4);
            this.damage(e, CONFIG.strike.damage, 'strike');
            hits++;
          }
        }
        this.emit('strikeImpact', { x: cast.x, z: cast.z, id: cast.id, hits });
        landed.push(cast.id);
      }
    }
    this.casts = this.casts.filter((c) => !landed.includes(c.id));

    const night = this.isNight(this.wave);
    const jammers = this.enemies.filter((e) => !e.resolved && e.kind === 'jammer');
    const towerRateMult = this.mutator?.towerRateMult || 1;

    for (const t of this.towers) {
      const s = stats(t);
      const p = this.pads[t.pad];
      t.jammed = jammers.some((j) => Math.hypot(j.x - p.x, j.z - p.z) <= ENEMIES.jammer.jamRadius);
      if (!s.damage) continue;

      const jamRate = t.jammed ? ENEMIES.jammer.jamSlowRate : 1;
      t.cooldown -= dt * (this.od > 0 ? CONFIG.overdrive.rate : 1) * jamRate * towerRateMult;

      const targets = this.enemies
        .filter((e) => {
          if (e.resolved) return false;
          const d = Math.hypot(e.x - p.x, e.z - p.z);
          if (d > s.range) return false;
          if (night && !e.lit && d > s.range * DARK.sightMult) return false;
          return true;
        })
        .sort((a, b) => b.distance - a.distance);

      if (t.cooldown <= 0 && targets.length) {
        const e = targets[0];
        t.cooldown += s.interval;
        t.shots++;
        this.emit('shot', { pad: t.pad, kind: t.type, branch: s.branch || null, x: e.x, z: e.z, id: e.id });

        if (t.type === 'mortar') {
          for (const victim of this.enemies) {
            if (victim.resolved || Math.hypot(victim.x - e.x, victim.z - e.z) > s.splash) continue;
            this.damage(victim, s.damage, t.type, t.id);
            if (!victim.resolved && s.burnDps) {
              victim.burnDps = Math.max(victim.burnDps || 0, s.burnDps);
              victim.burnUntil = Math.max(victim.burnUntil || 0, this.elapsed + s.burnDuration);
              victim.burnTowerId = t.id;
            }
            if (!victim.resolved && s.concussSlow) {
              const res = victim.slowFactor ?? ENEMIES[victim.kind]?.slowFactor ?? 1;
              victim.slowSources ??= {};
              victim.slowSources[`concuss-${t.id}`] = {
                strength: s.concussSlow * res,
                until: this.elapsed + s.concussDuration,
              };
              this.refreshSlow(victim);
            }
          }
        } else if (t.type === 'arc') {
          if (s.chain === 1 && s.rampPerHit) {
            if (t.lastTargetId === e.id) {
              t.rampStacks = Math.min(Math.round(s.rampMax / s.rampPerHit), (t.rampStacks || 0) + 1);
            } else {
              t.lastTargetId = e.id;
              t.rampStacks = 0;
            }
            const mult = 1 + (t.rampStacks || 0) * s.rampPerHit;
            this.emit('arc', { from: { x: p.x, z: p.z }, to: { x: e.x, z: e.z }, branch: 'overload' });
            this.damage(e, s.damage * mult, t.type, t.id, { shieldMult: s.shieldMult });
          } else {
            let previous = e;
            const hit = new Set();
            const maxChain = s.chain || 3;
            const falloff = s.chainFalloff || 0.7;
            for (let i = 0; i < maxChain; i++) {
              const victim =
                i === 0
                  ? e
                  : this.enemies
                      .filter((v) => !v.resolved && !hit.has(v.id) && Math.hypot(v.x - previous.x, v.z - previous.z) < 2.45)
                      .sort((a, b) => Math.hypot(a.x - previous.x, a.z - previous.z) - Math.hypot(b.x - previous.x, b.z - previous.z))[0];
              if (!victim) break;
              hit.add(victim.id);
              this.emit('arc', { from: { x: previous.x, z: previous.z }, to: { x: victim.x, z: victim.z }, branch: s.branch || null });
              this.damage(victim, s.damage * Math.pow(falloff, i), t.type, t.id, { shieldMult: s.shieldMult });
              previous = victim;
            }
          }
        } else {
          this.damage(e, s.damage, t.type, t.id, {
            shieldMult: s.shieldMult,
            armorBonus: s.armorBonus,
          });
        }
      } else {
        t.cooldown = Math.max(0, t.cooldown);
      }
    }

    this.updateKeeper(dt, true);
    this.enemies = this.enemies.filter((e) => !e.resolved);
    this.finishWave();
  }
}
