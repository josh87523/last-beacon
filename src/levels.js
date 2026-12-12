const CLASSIC_COUNTS = [
  { green: 4, red: 0, purple: 0, boss: 0 },
  { green: 4, red: 2, purple: 0, boss: 0 },
  { green: 6, red: 3, purple: 0, boss: 0 },
  { green: 8, red: 4, purple: 1, boss: 0 },
  { green: 10, red: 5, purple: 2, boss: 0 },
  { green: 12, red: 6, purple: 3, boss: 0 },
  { green: 14, red: 8, purple: 4, boss: 0 },
  { green: 16, red: 10, purple: 5, boss: 0 },
  { green: 20, red: 12, purple: 6, boss: 0 },
  { green: 24, red: 14, purple: 8, boss: 1 },
].map((c) => Object.freeze({ ...c }));

const makeCounts = (rows) =>
  rows.map(([green, red, purple, raider = 0, shield = 0, healer = 0, jammer = 0, boss = 0]) => {
    const row = { green, red, purple, boss };
    if (raider > 0) row.raider = raider;
    if (shield > 0) row.shield = shield;
    if (healer > 0) row.healer = healer;
    if (jammer > 0) row.jammer = jammer;
    return Object.freeze(row);
  });

export const WAVE_SKIES = Object.freeze([
  'dusk',
  'sunset',
  'gloaming',
  'blue',
  'night',
  'storm',
  'deep',
  'storm',
  'abyss',
  'abyss',
]);

export const LEVELS = Object.freeze([
  {
    id: 'stage-1',
    order: 1,
    name: '初夜守望',
    subtitle: '标准战役 · 守望者号灯塔',
    summary: '标准 10 波海潮战役，完整体验四类设施与灯塔技能。',
    tags: ['标准规则', '10波战役', '深海漩涡'],
    startParts: 220,
    capacity: 12,
    maxExpands: 4,
    disabledTowers: [],
    nightFromWave: null,
    overdriveDisabled: false,
    strikeCooldownMult: 1,
    bossHpMult: 1,
    rewardMult: 1,
    star2Hp: 70,
    star3Hp: 85,
    challengeKey: 'repairsMax1',
    challengeLabel: '整局修复灯塔不超过 1 次',
    waveCounts: CLASSIC_COUNTS,
  },
  {
    id: 'stage-2',
    order: 2,
    name: '紧缩电网',
    subtitle: '电力受限 · 突袭与晶盾初现',
    summary: '初始电网容量降为 9，扩容上限 2 次；掠浪飞艇与晶壳护卫登场。',
    tags: ['电力上限 9', '扩容限 2 次', '护卫/飞艇'],
    startParts: 230,
    capacity: 9,
    maxExpands: 2,
    disabledTowers: [],
    nightFromWave: null,
    overdriveDisabled: false,
    strikeCooldownMult: 1,
    bossHpMult: 1,
    rewardMult: 1.05,
    star2Hp: 70,
    star3Hp: 85,
    challengeKey: 'expandsMax1',
    challengeLabel: '整局电网扩容不超过 1 次',
    waveCounts: makeCounts([
      [4, 0, 0, 1, 0, 0, 0, 0],
      [4, 2, 0, 2, 0, 0, 0, 0],
      [6, 2, 0, 3, 0, 0, 0, 0],
      [7, 4, 1, 3, 0, 0, 0, 0],
      [8, 4, 2, 3, 1, 0, 0, 0],
      [10, 5, 2, 4, 2, 0, 0, 0],
      [12, 6, 3, 4, 2, 0, 0, 0],
      [14, 7, 4, 5, 3, 0, 0, 0],
      [16, 8, 5, 6, 4, 0, 0, 0],
      [18, 10, 6, 6, 4, 0, 0, 1],
    ]),
  },
  {
    id: 'stage-3',
    order: 3,
    name: '长夜提前',
    subtitle: '夜战视野 · 照明协同',
    summary: '第 2 波起进入夜战：未照明远距敌人不可锁敌，需依靠航灯与中继站照明。',
    tags: ['第2波夜战', '视野受限', '潮汐祭司'],
    startParts: 235,
    capacity: 12,
    maxExpands: 4,
    disabledTowers: [],
    nightFromWave: 2,
    overdriveDisabled: false,
    strikeCooldownMult: 1,
    bossHpMult: 1,
    rewardMult: 1.08,
    star2Hp: 65,
    star3Hp: 85,
    challengeKey: 'relaysMin2',
    challengeLabel: '同时拥有至少 2 座中继站照明',
    waveCounts: makeCounts([
      [4, 1, 0, 1, 0, 0, 0, 0],
      [5, 2, 0, 2, 0, 0, 0, 0],
      [6, 3, 0, 3, 0, 1, 0, 0],
      [8, 3, 1, 3, 0, 1, 0, 0],
      [10, 4, 2, 4, 1, 1, 0, 0],
      [11, 5, 3, 4, 1, 2, 0, 0],
      [13, 6, 3, 5, 2, 2, 0, 0],
      [14, 8, 4, 6, 2, 2, 0, 0],
      [16, 9, 5, 6, 3, 3, 0, 0],
      [18, 10, 6, 7, 3, 3, 0, 1],
    ]),
  },
  {
    id: 'stage-4',
    order: 4,
    name: '军械管制',
    subtitle: '特定设施禁用 · 迫击炮封禁',
    summary: '火炮弹药断供：本关禁用迫击炮，需靠弩炮分支、渔网控制与电弧清场。',
    tags: ['禁用迫击炮', '第7波夜战', '盾/疗混编'],
    startParts: 245,
    capacity: 12,
    maxExpands: 4,
    disabledTowers: ['mortar'],
    nightFromWave: 7,
    overdriveDisabled: false,
    strikeCooldownMult: 1,
    bossHpMult: 1,
    rewardMult: 1.12,
    star2Hp: 65,
    star3Hp: 80,
    challengeKey: 'branchesMin2',
    challengeLabel: '至少将 2 座器械升级至 Lv3 分支',
    waveCounts: makeCounts([
      [4, 1, 0, 1, 0, 0, 0, 0],
      [5, 2, 0, 2, 0, 0, 0, 0],
      [6, 3, 1, 2, 1, 0, 0, 0],
      [8, 4, 1, 3, 1, 1, 0, 0],
      [10, 5, 2, 3, 2, 1, 0, 0],
      [11, 6, 3, 4, 2, 2, 0, 0],
      [12, 7, 3, 5, 3, 2, 0, 0],
      [14, 8, 4, 5, 3, 2, 0, 0],
      [16, 9, 5, 6, 4, 3, 0, 0],
      [18, 10, 6, 6, 4, 3, 0, 1],
    ]),
  },
  {
    id: 'stage-5',
    order: 5,
    name: '孤塔微光',
    subtitle: '灯塔技能受限 · 脉冲水母来袭',
    summary: '守望超频失灵且聚光冷却延长 50%；脉冲水母会干扰周边器械攻速。',
    tags: ['禁用超频', '聚光CD+50%', '电网干扰怪'],
    startParts: 255,
    capacity: 13,
    maxExpands: 4,
    disabledTowers: [],
    nightFromWave: 6,
    overdriveDisabled: true,
    strikeCooldownMult: 1.5,
    bossHpMult: 1.1,
    rewardMult: 1.15,
    star2Hp: 60,
    star3Hp: 80,
    challengeKey: 'leaksMax2',
    challengeLabel: '整局漏怪不超过 2 次',
    waveCounts: makeCounts([
      [4, 1, 0, 1, 0, 0, 0, 0],
      [5, 2, 0, 2, 1, 0, 0, 0],
      [6, 3, 1, 2, 1, 0, 1, 0],
      [8, 4, 1, 3, 1, 1, 1, 0],
      [9, 5, 2, 3, 2, 1, 1, 0],
      [10, 6, 3, 4, 2, 2, 2, 0],
      [12, 7, 4, 4, 2, 2, 2, 0],
      [13, 8, 4, 5, 3, 2, 3, 0],
      [15, 9, 5, 5, 3, 3, 3, 0],
      [16, 10, 6, 6, 4, 3, 3, 1],
    ]),
  },
  {
    id: 'stage-6',
    order: 6,
    name: '深渊狂潮',
    subtitle: 'Boss 强化 · 全机制终极试炼',
    summary: '四类异变潮汐全员集结，第 5 波入夜且深海漩涡生命强化 25%。',
    tags: ['Boss HP+25%', '全机制敌人', '第5波夜战'],
    startParts: 270,
    capacity: 13,
    maxExpands: 5,
    disabledTowers: [],
    nightFromWave: 5,
    overdriveDisabled: false,
    strikeCooldownMult: 1,
    bossHpMult: 1.25,
    rewardMult: 1.2,
    star2Hp: 55,
    star3Hp: 80,
    challengeKey: 'repairsMax1',
    challengeLabel: '修复灯塔不超过 1 次且击败强化 Boss',
    waveCounts: makeCounts([
      [4, 2, 0, 2, 0, 0, 0, 0],
      [5, 3, 1, 2, 1, 0, 0, 0],
      [6, 3, 1, 3, 1, 1, 1, 0],
      [8, 4, 2, 3, 2, 1, 1, 0],
      [9, 5, 2, 4, 2, 2, 1, 0],
      [11, 6, 3, 4, 3, 2, 2, 0],
      [12, 7, 4, 5, 3, 2, 2, 0],
      [14, 8, 5, 5, 4, 3, 3, 0],
      [16, 10, 6, 6, 4, 3, 3, 0],
      [18, 11, 7, 6, 5, 4, 3, 1],
    ]),
  },
]);

export function getLevel(id = 'stage-1') {
  return LEVELS.find((l) => l.id === id) || LEVELS[0];
}

export function checkChallenge(level, summary) {
  const key = level?.challengeKey;
  if (!key) return true;
  if (key === 'repairsMax1') return (summary.repairsUsed ?? 0) <= 1;
  if (key === 'expandsMax1') return (summary.expandsUsed ?? 0) <= 1;
  if (key === 'relaysMin2') return (summary.maxRelaysBuilt ?? 0) >= 2;
  if (key === 'branchesMin2') return (summary.branchesBuilt ?? 0) >= 2;
  if (key === 'leaksMax2') return (summary.leaks ?? 0) <= 2;
  return true;
}

export function evaluateStars(level, summary) {
  const won = !!summary?.won && (summary?.hp ?? 0) > 0;
  if (!won) {
    return { stars: 0, challengeMet: false, reasons: ['未完成全部 10 波'] };
  }
  const hp = summary.hp ?? 0;
  const challengeMet = checkChallenge(level, summary);
  const reasons = ['1★ 完成全部 10 波并击败 Boss'];
  let stars = 1;

  if (hp >= level.star2Hp) {
    stars = 2;
    reasons.push(`2★ 灯塔完整度 ≥ ${level.star2Hp}%（剩余 ${hp}%）`);
  } else {
    reasons.push(`未达 2★：需完整度 ≥ ${level.star2Hp}%（当前 ${hp}%）`);
  }

  if (hp >= level.star3Hp && challengeMet) {
    stars = 3;
    reasons.push(`3★ 完整度 ≥ ${level.star3Hp}% 且达成「${level.challengeLabel}」`);
  } else if (stars >= 2) {
    const missing = [];
    if (hp < level.star3Hp) missing.push(`完整度 ≥ ${level.star3Hp}%`);
    if (!challengeMet) missing.push(level.challengeLabel);
    reasons.push(`未达 3★：还需 ${missing.join(' + ')}`);
  } else {
    reasons.push(`3★ 条件：完整度 ≥ ${level.star3Hp}% 且 ${level.challengeLabel}`);
  }

  return { stars, challengeMet, reasons };
}
