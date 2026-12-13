export function createRng(seed = 1337) {
  let a = (Number(seed) >>> 0) || 1;
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const NIGHT_MUTATORS = Object.freeze([
  Object.freeze({
    id: 'bountyTide',
    name: '丰饶狂潮',
    tag: '开局零件+20% · 波次赏金+15% · 敌生命+12%',
    startPartsMult: 1.2,
    rewardMult: 1.15,
    enemyHpMult: 1.12,
  }),
  Object.freeze({
    id: 'earlyNight',
    name: '永夜提前',
    tag: '第3波提前入夜 · 照明增伤与光环增益提升',
    nightFromWave: 3,
    litDamageBonus: 0.12,
  }),
  Object.freeze({
    id: 'fleetSupport',
    name: '先遣护航',
    tag: '开局获赠1艘海岸炮艇 · 初始电网容量+2',
    starterBoat: 'gunboat',
    bonusCapacity: 2,
  }),
  Object.freeze({
    id: 'swiftCurrent',
    name: '疾风顺流',
    tag: '器械攻速+12% · 海怪移速+8%',
    towerRateMult: 1.12,
    enemySpeedMult: 1.08,
  }),
  Object.freeze({
    id: 'industrialBoom',
    name: '工业热潮',
    tag: '零件厂产出+25% · 升级费-15% · 开局电网+2',
    factoryOutputMult: 1.25,
    factoryUpgradeDiscount: 0.15,
    bonusCapacity: 2,
  }),
]);

export const WEATHER_EVENTS = Object.freeze({
  calm: Object.freeze({
    id: 'calm',
    name: '平潮微风',
    icon: '〰',
    badge: '平潮 · 标准海况',
    summary: '常规海面潮汐，适合稳健调整防线。',
    tideHeight: 0.35,
    speedMult: 1,
    rewardMult: 1,
    arcMult: 1,
    forcesFog: false,
    lightningInterval: 0,
    escort: null,
  }),
  springTide: Object.freeze({
    id: 'springTide',
    name: '天文大潮',
    icon: '🌊',
    badge: '大潮 · 敌速+14% · 赏金+25% · 工厂+20%',
    summary: '海水显著涨高，海怪借潮水加速涌入，但波次赏金提升 25%，零件厂打捞产出 +20%。',
    tideHeight: 1.0,
    speedMult: 1.14,
    rewardMult: 1.25,
    factoryMult: 1.2,
    arcMult: 1,
    forcesFog: false,
    lightningInterval: 0,
    escort: null,
  }),
  thickFog: Object.freeze({
    id: 'thickFog',
    name: '浓雾锁海',
    icon: '🌫',
    badge: '浓雾 · 视野受限 · 赏金+15%',
    summary: '厚重海雾遮蔽视线（视同夜战视野），请开启航灯、建中继站或招探照艇。',
    tideHeight: 0.45,
    speedMult: 0.96,
    rewardMult: 1.15,
    arcMult: 1,
    forcesFog: true,
    lightningInterval: 0,
    escort: null,
  }),
  thunderstorm: Object.freeze({
    id: 'thunderstorm',
    name: '雷暴骤雨',
    icon: '⚡',
    badge: '雷暴 · 天雷劈怪 · 电弧+20%',
    summary: '海面周期落雷轰击海怪（55 范围伤），并使所有电弧塔伤害提高 20%。',
    tideHeight: 0.72,
    speedMult: 1.04,
    rewardMult: 1.1,
    arcMult: 1.2,
    forcesFog: false,
    lightningInterval: 4.5,
    escort: null,
  }),
  escortMerchant: Object.freeze({
    id: 'escortMerchant',
    name: '商船过境',
    icon: '⛵',
    badge: '护航商船 · 安全通过 +40零件',
    summary: '一艘商船正沿外海航道驶过！只要护航期间灯塔不失守，过境立刻奖励 40 零件。',
    tideHeight: 0.4,
    speedMult: 1.02,
    rewardMult: 1.05,
    arcMult: 1,
    forcesFog: false,
    lightningInterval: 0,
    escort: 'merchant',
  }),
  escortTreasure: Object.freeze({
    id: 'escortTreasure',
    name: '珍宝船队',
    icon: '🏴‍☠️',
    badge: '珍宝护航 · 敌速+10% · +65零件+援船',
    summary: '满载零件的珍宝船吸引海怪疯狂加速（+10%），护送通过奖励 65 零件与 1 艘随机援船！',
    tideHeight: 0.65,
    speedMult: 1.1,
    rewardMult: 1.15,
    arcMult: 1,
    forcesFog: false,
    lightningInterval: 0,
    escort: 'treasure',
  }),
});

export const BOAT_TYPES = Object.freeze({
  gunboat: Object.freeze({
    id: 'gunboat',
    name: '巡逻炮艇',
    icon: '🚢',
    tag: '近海援船',
    desc: '停泊在海岸旁，每 1.4 秒自动向最前排海怪发射 26 点炮击。',
    interval: 1.4,
    damage: 26,
  }),
  searchboat: Object.freeze({
    id: 'searchboat',
    name: '探照护航艇',
    icon: '🔦',
    tag: '近海援船',
    desc: '点亮周围 5.5 格夜战/浓雾视野，并使附近海怪额外减速 12%。',
    radius: 5.5,
    slow: 0.12,
  }),
  trawler: Object.freeze({
    id: 'trawler',
    name: '打捞渔船',
    icon: '🎣',
    tag: '近海援船',
    desc: '每守过 1 波潮水，在近海额外打捞 +20 零件（可叠加多艘）。',
    partsPerWave: 20,
  }),
  repairship: Object.freeze({
    id: 'repairship',
    name: '维修补给船',
    icon: '⚓',
    tag: '近海援船',
    desc: '每波结束为灯塔恢复 +8% 完整度，并使守塔小人回塔补血加快 50%。',
    healPerWave: 8,
  }),
});

export const DRAFT_CARDS = Object.freeze([
  Object.freeze({
    id: 'boat-gunboat',
    kind: 'boat',
    boatType: 'gunboat',
    name: '增设 · 巡逻炮艇',
    tag: '海岸援船',
    icon: '🚢',
    desc: '在近海部署 1 艘巡逻炮艇，每 1.4 秒自动轰击最前排海怪（26 伤）。',
    maxStacks: 2,
  }),
  Object.freeze({
    id: 'boat-searchboat',
    kind: 'boat',
    boatType: 'searchboat',
    name: '增设 · 探照护航艇',
    tag: '海岸援船',
    icon: '🔦',
    desc: '停泊近岸照射 5.5 格范围破除浓雾/夜幕，并附加 12% 减速。',
    maxStacks: 2,
  }),
  Object.freeze({
    id: 'boat-trawler',
    kind: 'boat',
    boatType: 'trawler',
    name: '增设 · 打捞渔船',
    tag: '海岸援船',
    icon: '🎣',
    desc: '每波潮水退去后额外打捞 +20 零件，持续滚大后期经济。',
    maxStacks: 2,
  }),
  Object.freeze({
    id: 'boat-repairship',
    kind: 'boat',
    boatType: 'repairship',
    name: '增设 · 维修补给船',
    tag: '海岸援船',
    icon: '⚓',
    desc: '每波结算回复 +8% 灯塔完整度，并使小人回塔治疗速度 +50%。',
    maxStacks: 2,
  }),
  Object.freeze({
    id: 'perk-beamVuln',
    kind: 'perk',
    perkKey: 'beamVuln',
    name: '词条 · 强光易伤',
    tag: '灯塔联动',
    icon: '☀',
    desc: '被航灯或探照艇照到的海怪承受伤害 +22%。',
    maxStacks: 1,
  }),
  Object.freeze({
    id: 'perk-netShock',
    kind: 'perk',
    perkKey: 'netShock',
    name: '词条 · 潮网导电',
    tag: '器械联动',
    icon: '⚡',
    desc: '电弧塔命中已被减速或冰冻的海怪时，伤害额外 +30%。',
    maxStacks: 1,
  }),
  Object.freeze({
    id: 'perk-keeperFury',
    kind: 'perk',
    perkKey: 'keeperFury',
    name: '词条 · 守塔猛击',
    tag: '小人强化',
    icon: '🪵',
    desc: '守塔小人木棍伤害 +5、踉跄减速延长至 0.8 秒，并附带 60% 横扫溅射。',
    maxStacks: 1,
  }),
  Object.freeze({
    id: 'perk-rapidLight',
    kind: 'perk',
    perkKey: 'rapidLight',
    name: '词条 · 高效聚能',
    tag: '技能冷却',
    icon: '✧',
    desc: '守望超频与守望聚光的冷却时间缩短 20%。',
    maxStacks: 1,
  }),
  Object.freeze({
    id: 'perk-factoryOverclock',
    kind: 'perk',
    perkKey: 'factoryOverclock',
    name: '词条 · 产能超频',
    tag: '工厂联动',
    icon: '⚙',
    desc: '零件厂每波产出 +25%，且后续升级零件厂费用降低 20%。',
    maxStacks: 1,
    requiresFactoryAvailable: true,
  }),
  Object.freeze({
    id: 'perk-portLogistics',
    kind: 'perk',
    perkKey: 'portLogistics',
    name: '词条 · 港口贸易网',
    tag: '援船联动',
    icon: '🚢',
    desc: '每拥有 1 艘海岸援船，零件厂每波额外产出 +6 零件；并立刻获得 +20 零件。',
    bonusParts: 20,
    maxStacks: 1,
    requiresFactoryAvailable: true,
  }),
  Object.freeze({
    id: 'supply-parts',
    kind: 'supply',
    name: '应急补给箱',
    tag: '即时补给',
    icon: '📦',
    desc: '立刻获得 +45 零件，并免费为灯塔修复 +10% 完整度。',
    maxStacks: 99,
  }),
]);

export function buildWaveWeatherPlan(totalWaves = 10, rng = Math.random) {
  const pool = ['springTide', 'thickFog', 'thunderstorm', 'escortMerchant', 'escortTreasure', 'calm'];
  const plan = ['calm']; // Wave 1 always calm for fair start
  const bag = [];
  const refill = () => {
    const items = [...pool];
    for (let i = items.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [items[i], items[j]] = [items[j], items[i]];
    }
    bag.push(...items);
  };
  for (let w = 2; w <= totalWaves; w++) {
    if (!bag.length) refill();
    let pick = bag.shift();
    if (pick === plan.at(-1) && pick !== 'calm') {
      if (!bag.length) refill();
      bag.push(pick);
      pick = bag.shift();
    }
    plan.push(pick);
  }
  // Guarantee at least 1 escort and 1 tide/weather event in a standard 10-wave run
  if (totalWaves >= 5 && !plan.some((id) => id.startsWith('escort'))) {
    plan[Math.min(3, totalWaves - 1)] = 'escortMerchant';
  }
  if (totalWaves >= 5 && !plan.some((id) => id === 'springTide' || id === 'thickFog' || id === 'thunderstorm')) {
    plan[Math.min(2, totalWaves - 1)] = 'springTide';
  }
  return plan;
}

export function rollDraftChoices(state, rng = Math.random, count = 3) {
  const boatCount = (type) => (state.supportBoats || []).filter((b) => b.type === type).length;
  const perkCount = (key) => state.perks?.[key] || 0;
  const factoryAvailable = !state.factoryBuilt || (state.towers || []).some((t) => t.type === 'factory');

  const eligible = DRAFT_CARDS.filter((c) => {
    if (c.requiresFactoryAvailable && !factoryAvailable) return false;
    if (c.kind === 'boat') return boatCount(c.boatType) < c.maxStacks;
    if (c.kind === 'perk') return perkCount(c.perkKey) < c.maxStacks;
    return true;
  });

  const boats = eligible.filter((c) => c.kind === 'boat');
  const others = eligible.filter((c) => c.kind !== 'boat');
  const shuffle = (arr) => {
    const copy = [...arr];
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  };

  const chosen = [];
  const totalBoats = (state.supportBoats || []).length;
  const sBoats = shuffle(boats);
  const sAll = shuffle(eligible);

  // Guarantee at least 1 coastal boat option early so players experience coastal reinforcement
  if (totalBoats < 2 && sBoats.length > 0) {
    chosen.push(sBoats[0]);
  }
  for (const card of sAll) {
    if (chosen.length >= count) break;
    if (!chosen.some((x) => x.id === card.id)) chosen.push(card);
  }
  if (chosen.length < count) {
    for (const card of shuffle(others)) {
      if (chosen.length >= count) break;
      if (!chosen.some((x) => x.id === card.id)) chosen.push(card);
    }
  }
  return chosen;
}
