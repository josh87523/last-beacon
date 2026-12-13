import {
  Game,
  CONFIG,
  TYPES,
  BRANCHES,
  FACTORY_TIERS,
  PADS,
  PATH,
  PATH_LENGTH,
  LIGHTHOUSE,
  DARK,
  stats,
  maxLevel,
  factoryTier,
  upgradeLoadDelta,
  upgradeCost,
  sellValue,
  waveSpec,
  ENEMIES,
  pathPosition,
  roadDistance,
} from './game.js';
import { LEVELS, getLevel, checkChallenge } from './levels.js';
import { MAPS, MAP_LIST, MapBag } from './maps.js';
import { BOAT_TYPES } from './roguelite.js';
import { SaveManager } from './save.js';
import { World } from './world.js';
import { World2D } from './fallback2d.js';
import { SceneGestures } from './gestures.js';
import { AudioEngine } from './audio.js';
import { TutorialController } from './tutorial.js';

const $ = (id) => document.getElementById(id);
const urlParams = new URLSearchParams(location.search);
const MAP_MODE_KEY = 'last-beacon-map-mode-v1';
const isQA = ['localhost', '127.0.0.1'].includes(location.hostname) && urlParams.has('qa');
const mapParam = urlParams.get('map');
let randomMode = isQA ? urlParams.get('random') === '1' : urlParams.get('classic') !== '1';
const loadSavedMapMode = () => {
  if (isQA || mapParam || urlParams.get('classic') === '1') return null;
  try {
    const v = localStorage.getItem(MAP_MODE_KEY);
    if (v === 'random' || (v && MAPS[v])) return v;
  } catch {
    // ignore storage errors
  }
  return null;
};
const saveMapMode = (mode) => {
  if (isQA) return;
  try {
    localStorage.setItem(MAP_MODE_KEY, mode);
  } catch {
    // ignore storage errors
  }
};
let selectedMapMode = mapParam || loadSavedMapMode() || (isQA ? 'classic' : randomMode ? 'random' : 'classic');
const mapBag = new MapBag(
  MAP_LIST.map((m) => m.id),
  typeof localStorage !== 'undefined' ? localStorage : null,
);

const resolveMapId = () => (selectedMapMode === 'random' ? mapBag.next() : selectedMapMode);

const initMapSelector = () => {
  const sel = $('map-selector');
  if (!sel) return;
  sel.innerHTML = [
    '<option value="random">🎲 随机匹配海岛</option>',
    ...MAP_LIST.map((m) => `<option value="${m.id}">${m.name} · ${m.archetype}</option>`),
  ].join('');
  sel.value = selectedMapMode;
};
initMapSelector();

const save = new SaveManager();
const tutorialStorage = !isQA && typeof localStorage !== 'undefined' ? localStorage : null;
const tutorial = new TutorialController(tutorialStorage);
const game = new Game({
  levelId: save.currentLevel,
  mapId: resolveMapId(),
  randomGameplay: randomMode,
  bonusParts: save.getChallengeSupplyBonus(save.currentLevel),
});
tutorial.reset(game.levelId, { game });

let world;
const use2D = urlParams.get('view') === '2d';
if (use2D) {
  world = new World2D($('world'));
} else {
  try {
    world = new World($('world'));
  } catch (error) {
    console.warn('WebGL unavailable, switching to 2D fallback view.', error);
    world = new World2D($('world'));
  }
}
world.setMap(game.map);

const audio = new AudioEngine();
const gestures = new SceneGestures(world, $('world'), $('pad-controls'));

let impactVignetteTimer;
world.onImpact = () => {
  const vig = $('damage-vignette');
  if (!vig) return;
  vig.classList.add('hit');
  clearTimeout(impactVignetteTimer);
  requestAnimationFrame(() => {
    impactVignetteTimer = setTimeout(() => vig.classList.remove('hit'), 40);
  });
};
world.onCue = ({ text, x, y, z, color }) => {
  const layer = $('world-cues');
  if (!layer) return;
  while (layer.childElementCount >= 6) layer.firstElementChild.remove();
  const pos = world.project(x, y, z);
  const el = document.createElement('span');
  el.className = 'world-cue';
  el.textContent = text;
  el.style.left = Math.max(48, Math.min(innerWidth - 48, pos.x)) + 'px';
  el.style.top = Math.max(64, Math.min(innerHeight - 64, pos.y)) + 'px';
  el.style.color = color || '#ffe08a';
  el.addEventListener('animationend', () => el.remove(), { once: true });
  layer.append(el);
};

let selected = null;
let buildType = null;
let hover = null;
let speed = 1;
let last = performance.now();
let hudTime = 0;
let selectionSignature = '';
let toastTimer;
let qualityLow = false;
let dialogPaused = false;
let resetSaveConfirmAt = 0;
let dockExpanded = false;
let hoverBuildType = null;
let controlsHintDismissed = false;
let prevKeeperInLighthouse = game.keeper?.inLighthouse ?? true;
const pressedKeys = new Set();
let highlightedEl = null;

function hideHoverTip() {
  const tip = $('hover-tip');
  if (tip) tip.hidden = true;
}

function showHoverTip(text, clientX, clientY) {
  const tip = $('hover-tip');
  if (!tip || !text) {
    hideHoverTip();
    return;
  }
  tip.textContent = text;
  tip.style.left = Math.max(120, Math.min(innerWidth - 120, clientX)) + 'px';
  tip.style.top = Math.max(70, Math.min(innerHeight - 80, clientY)) + 'px';
  tip.hidden = false;
}

function showPadHoverTip(padId, clientX, clientY) {
  if (padId === null || padId === undefined || game.aiming || document.querySelector('dialog[open]')) {
    hideHoverTip();
    return;
  }
  const tower = game.towers.find((t) => t.pad === padId);
  showHoverTip(
    tower
      ? `${TYPES[tower.type].name} Lv${tower.level} · 点击查看 / 升级 / 拆除`
      : `空基座 #${padId + 1} · 点击选中并安装器械（Shift 展开建造栏）`,
    clientX,
    clientY,
  );
}

function setDockExpanded(open) {
  dockExpanded = !!open;
  $('build-dock').classList.toggle('collapsed', !dockExpanded);
  $('dock-toggle').hidden = dockExpanded;
  document.body.classList.toggle('dock-open', dockExpanded);
}
setDockExpanded(false);

const names = [
  '海风尚且温柔',
  '潮线向岸靠近',
  '浪中疾影',
  '弯道上的交锋',
  '重甲踏上海岸',
  '守望不曾熄灭',
  '深海正在苏醒',
  '最后一道防线',
  '黎明前的浪潮',
  '为归航者点灯',
];

function toast(message) {
  $('toast').textContent = message;
  $('toast').classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('toast').classList.remove('show'), 3200);
}

if (world.kind === '2d') {
  toast('已切换 2D 兼容视图');
}

function rebuildPadControls() {
  $('pad-controls').innerHTML = game.pads
    .map((p) => `<button data-pad="${p.id}" aria-label="安装基座 ${p.id + 1}"></button>`)
    .join('');
}
rebuildPadControls();
$('pad-controls').addEventListener('click', (e) => {
  const b = e.target.closest('[data-pad]');
  if (!b || gestures.blocked() || document.querySelector('dialog[open]')) return;
  if (game.aiming) {
    game.cancelAim();
    world.setTarget(null, false);
  }
  selectPad(Number(b.dataset.pad));
});
$('pad-controls').addEventListener('pointermove', (e) => {
  const b = e.target.closest('[data-pad]');
  if (!b) {
    hideHoverTip();
    return;
  }
  const padId = Number(b.dataset.pad);
  hover = padId;
  if (buildType && !game.towers.some((t) => t.pad === padId)) {
    world.showRange(padId, buildType);
  }
  showPadHoverTip(padId, e.clientX, e.clientY);
});
$('pad-controls').addEventListener('pointerleave', hideHoverTip);

for (const el of document.querySelectorAll('header,footer,#selection,#dock-toggle,#guide-banner,#controls-hint,#next,#open-draft-btn')) {
  el.addEventListener('click', (e) => e.stopPropagation());
}

function renderDraftModal() {
  const draft = game.pendingDraft;
  if (!draft) return;
  $('draft-title').textContent = `第 ${draft.wave} 波退潮 · 选择海岸增援`;
  $('draft-parts').textContent = `◇ ${game.parts}`;
  $('draft-boats').textContent = `当前援船 ${game.supportBoats.length} 艘`;
  $('draft-reroll').disabled = draft.rerolled || game.parts < 15;
  $('draft-reroll').textContent = draft.rerolled ? '本轮已刷新' : '刷新选项 ◇ 15';
  $('draft-cards').innerHTML = draft.choices
    .map(
      (c, i) => `<button class="draft-card" data-draft-id="${c.id}"><div class="draft-head"><span class="draft-icon">${c.icon}</span><span class="draft-tag">${i + 1} · ${c.tag}</span></div><strong>${c.name}</strong><small>${c.desc}</small></button>`,
    )
    .join('');
}

function openDraftModal() {
  if (!game.pendingDraft || document.querySelector('dialog[open]')) return;
  renderDraftModal();
  openDialog('draft-dialog');
}

$('open-draft-btn').onclick = openDraftModal;
$('draft-cards').addEventListener('click', (e) => {
  const cardBtn = e.target.closest('[data-draft-id]');
  if (!cardBtn) return;
  const r = game.pickDraft(cardBtn.dataset.draftId);
  if (r.ok) {
    closeDialog('draft-dialog');
    toast(`已部署「${r.card.name}」`);
    refresh();
  }
});
$('draft-reroll').onclick = () => {
  const r = game.rerollDraft();
  if (r.ok) renderDraftModal();
  else toast(r.error);
  refresh();
};
$('draft-skip').onclick = () => {
  closeDialog('draft-dialog');
  refresh();
};

$('dock-toggle').onclick = () => setDockExpanded(true);
$('dock-collapse').onclick = () => setDockExpanded(false);
$('guide-close').onclick = () => {
  tutorial.dismissGuide();
  syncTutorialUI();
};
$('controls-hint-close').onclick = () => {
  controlsHintDismissed = true;
  syncTutorialUI();
};

$('segments').innerHTML = Array.from({ length: 10 }, () => '<i></i>').join('');
$('build-list').innerHTML = Object.entries(TYPES)
  .map(
    ([id, t], i) =>
      `<button class="build-card" data-type="${id}" title="${t.name}：${t.tag}；价格${t.cost}；${id === 'relay' ? '供电 +3（不耗电）' : `负载 ${t.load}`}"><span class="key">${i + 1}</span><span class="glyph">${t.icon}</span><strong>${t.name}</strong><small>${t.tag}</small><small class="cost">◇ ${t.cost}　${id === 'relay' ? '供电 +3' : `ϟ ${t.load}`}</small></button>`,
  )
  .join('');

$('load-box').onclick = () => {
  tutorial.onAction('gridAck', game);
  toast(`当前电网 ${game.load}/${game.capacity}：攻击塔消耗电力，中继站不耗电并每级扩容 +3 电力上限`);
  syncTutorialUI();
};

function choose(type) {
  if (!game.canManage) {
    toast('本局已结束或正在重新开始');
    return;
  }
  if (game.isTowerDisabled(type)) {
    toast(`本关「${game.level.name}」禁用${TYPES[type].name}`);
    return;
  }
  if (type === 'factory' && game.factoryBuilt) {
    const active = game.towers.some((t) => t.type === 'factory');
    toast(active ? '每局仅可建造一座零件厂' : '本局零件厂已建造过，无法重建');
    return;
  }
  game.cancelAim();
  buildType = type;
  if (selected !== null && game.towers.some((t) => t.pad === selected)) selected = null;
  tutorial.checkTips(game, 'inspect', { type });
  syncTutorialUI();
  refresh();
  toast(`${TYPES[type].name}：选择沿路空基座`);
}

$('build-list').addEventListener('click', (e) => {
  const b = e.target.closest('[data-type]');
  if (b) choose(b.dataset.type);
});
$('build-list').addEventListener('mouseover', (e) => {
  const b = e.target.closest('[data-type]');
  const nextType = b?.dataset.type || null;
  if (nextType !== hoverBuildType) {
    hoverBuildType = nextType;
    if (!buildType) {
      $('build-hint').textContent = hoverBuildType && TYPES[hoverBuildType]
        ? `${TYPES[hoverBuildType].name} · ${TYPES[hoverBuildType].tag}`
        : '先选器械，再点空基座';
    }
    refreshLoadPreview();
  }
});
$('build-list').addEventListener('mouseout', (e) => {
  if (!$('build-list').contains(e.relatedTarget)) {
    hoverBuildType = null;
    if (!buildType) $('build-hint').textContent = '先选器械，再点空基座';
    refreshLoadPreview();
  }
});

function selectPad(pad) {
  selected = pad;
  const tower = game.towers.find((t) => t.pad === pad);
  if (tower) {
    buildType = null;
    tutorial.checkTips(game, 'inspect', { type: tower.type });
    syncTutorialUI();
  } else if (!dockExpanded) {
    setDockExpanded(true);
  }
  refresh();
}

$('world').addEventListener('pointermove', (e) => {
  const p = world.point(e.clientX, e.clientY);
  if (!p) {
    hideHoverTip();
    return;
  }
  hover = world.padAt(p.x, p.z);
  world.setTarget(p, game.aiming);
  if (buildType && hover !== null && !game.towers.some((t) => t.pad === hover)) {
    world.showRange(hover, buildType);
  } else {
    refreshRange();
  }
  $('world').style.cursor = game.aiming ? 'crosshair' : hover !== null ? 'pointer' : 'default';

  if (!game.aiming && !document.querySelector('dialog[open]')) {
    if (hover !== null) {
      showPadHoverTip(hover, e.clientX, e.clientY);
    } else if (Math.hypot(p.x - game.lighthouse.x, p.z - game.lighthouse.z) <= 1.7) {
      showHoverTip('守望灯塔 · 小人躲入可快速补血；受损可点顶部修复', e.clientX, e.clientY);
    } else {
      hideHoverTip();
    }
  } else {
    hideHoverTip();
  }
});
$('world').addEventListener('pointerleave', hideHoverTip);

$('world').addEventListener('click', (e) => {
  hideHoverTip();
  if (gestures.blocked() || document.querySelector('dialog[open]')) return;
  const p = world.point(e.clientX, e.clientY);
  if (!p) return;
  if (game.aiming) {
    if (!game.strike(p.x, p.z)) {
      toast('请选择有道路的区域，尚未消耗冷却');
    } else {
      toast('守望聚光 · 蓄力中，光能抵达时造成60点范围伤害');
    }
    refresh();
    return;
  }
  const pad = world.padAt(p.x, p.z);
  if (pad !== null) selectPad(pad);
  else {
    selected = null;
    refresh();
  }
});

$('world').addEventListener('contextmenu', (e) => {
  e.preventDefault();
  cancel();
});

function cancel() {
  game.cancelAim();
  buildType = null;
  selected = null;
  world.setTarget(null, false);
  setDockExpanded(false);
  refresh();
}

function refreshRange() {
  const t = game.towers.find((x) => x.pad === selected);
  world.showRange(selected, t?.type || buildType, t?.level || 1, t?.branch || null);
}

function selection() {
  const panel = $('selection');
  const t = game.towers.find((x) => x.pad === selected);
  panel.hidden = selected === null;
  if (selected === null) return;

  const type = t?.type || buildType;
  if (!type) {
    panel.innerHTML = `<button class="selection-close" data-action="close">×</button><span class="eyebrow">BUILD POINT ${String(selected + 1).padStart(2, '0')}</span><h2>空置的安装基座</h2><p>从下方选择器械，在这里建立你的防线。</p>`;
    return;
  }

  const s = t ? stats(t) : TYPES[type];
  const error = t ? '' : game.reason(type, selected);
  const branchMap = BRANCHES[type];
  const canBranch = t && t.level === 2 && branchMap;

  let upgradeHtml = '';
  if (t) {
    const limit = maxLevel(t.type);
    const loadDelta = upgradeLoadDelta(t);
    if (canBranch) {
      const loadFull = game.load + 1 > game.capacity;
      const cards = Object.values(branchMap)
        .map((b) => {
          const disabled = !game.canManage || game.parts < b.cost || loadFull;
          const note = loadFull ? '负载已满' : game.parts < b.cost ? `缺 ${b.cost - game.parts} 零件` : '负荷 +1';
          return `<button class="branch-btn" data-action="upgrade-branch" data-branch="${b.key}" ${disabled ? 'disabled' : ''}><strong>${b.name}</strong><small>${b.tag}</small><small class="branch-cost">◇ ${b.cost} · ${note}</small></button>`;
        })
        .join('');
      upgradeHtml = `<div class="branch-heading">LV3 专精分支（二选一互斥）</div><div class="branch-grid">${cards}</div><div class="actions"><button data-action="sell" ${!game.canManage ? 'disabled' : ''}>拆除 +${sellValue(t)}</button></div>`;
    } else {
      const upgCost = game.getUpgradeCost(t);
      const nextDisabled = !game.canManage || t.level >= limit || game.parts < upgCost || (loadDelta > 0 && game.load + loadDelta > game.capacity);
      const branchBadge = t.level >= 3 && t.branch && branchMap?.[t.branch] ? `<span class="branch-badge">专精 · ${branchMap[t.branch].name}</span>` : '';
      let upgradeLabel = t.level >= limit ? '已满级专精' : '升级 ◇ ' + upgCost;
      if (t.type === 'factory') {
        const previewWeather = game.phase === 'wave' ? game.activeWeather : game.getWaveWeather(game.wave + 1);
        const currentOut = game.getFactoryOutput(t.level, previewWeather);
        if (t.level >= limit) {
          upgradeLabel = `已满级（+${currentOut}/波）`;
        } else {
          const nextOutput = game.getFactoryOutput(t.level + 1, previewWeather);
          upgradeLabel = `升级 ◇ ${upgCost} · ϟ+${loadDelta}（→+${nextOutput}）`;
        }
      }
      upgradeHtml = `${branchBadge}<div class="actions"><button data-action="upgrade" ${nextDisabled ? 'disabled' : ''}>${upgradeLabel}</button><button data-action="sell" ${!game.canManage ? 'disabled' : ''}>拆除 +${sellValue(t)}</button></div>`;
    }
  }

  if (type === 'factory') {
    const fStats = t ? s : stats({ type: 'factory', level: 1 });
    const limit = maxLevel('factory');
    const title = `零件厂 · ${fStats.name}`;
    const desc = '每守完 1 波自动产出零件（基础 8→24→48→80，受海况/词条联动加成）；每局限建 1 座，拆除返还 85% 但本局不可重建。';
    const previewWeather = game.phase === 'wave' ? game.activeWeather : game.getWaveWeather(game.wave + 1);
    const displayOutput = game.getFactoryOutput(t ? t.level : 1, previewWeather);
    const bonusSources = [];
    if (game.mutator?.factoryOutputMult) bonusSources.push(game.mutator.name);
    if ((game.perks?.factoryOverclock || 0) > 0) bonusSources.push('产能超频');
    if ((game.perks?.portLogistics || 0) > 0 && game.supportBoats.length > 0) bonusSources.push(`港口贸易网+${game.supportBoats.length * 6}`);
    if (previewWeather?.factoryMult > 1) bonusSources.push(`${previewWeather.name}+20%`);
    const bonusSuffix = bonusSources.length ? ` · 含联动加成（${bonusSources.join(' / ')}）` : '';

    let detailLine = `当前每波结算 +${displayOutput} 零件${bonusSuffix}`;
    if (t) {
      const activeLv = t.waveActiveLevel ?? t.level;
      if (activeLv === 0) {
        detailLine = `波中新建：下波结算起产出 +${displayOutput} 零件${bonusSuffix}`;
      } else if (activeLv < t.level) {
        const activeOut = game.getFactoryOutput(activeLv, previewWeather);
        detailLine = `波中升级：本波仍按 Lv${activeLv}（+${activeOut}）结算，下波起 +${displayOutput}${bonusSuffix}`;
      }
    }
    panel.innerHTML = `<button class="selection-close" data-action="close" aria-label="关闭器械信息">×</button><span class="eyebrow">${t ? `LEVEL ${t.level} / ${limit}` : 'BUILD POINT ' + String(selected + 1).padStart(2, '0')}</span><h2>${title}</h2><p>${desc}</p><div class="stats"><span>每波产出<b>+${displayOutput}</b></span><span>负载<b>${fStats.load}</b></span><span>${t ? '累计产出' : '价格'}<b>${t ? '+' + (t.produced || 0) : fStats.cost}</b></span></div><div class="tower-callout">每局限建 1 座，拆除返还 85% 但本局不可重建；建在后排安全位收益最高。</div>${t ? `<p>累计付费 ${t.invested} 零件 · 回收 ${sellValue(t)}<br>${detailLine}</p>${upgradeHtml}` : `<p class="${error ? 'error' : ''}">${error || '安装后不参与战斗，每守完一波自动发放零件。'}</p><button class="primary install" data-action="install" ${error ? 'disabled' : ''}>安装${title}<span>◇ ${fStats.cost}</span></button>`}`;
    return;
  }

  let statsHtml = `<span>射程<b>${s.range.toFixed(1)}</b></span><span>负载<b>${s.load}</b></span><span>${s.damage ? '伤害' : '价格'}<b>${Math.round(s.damage || s.cost)}</b></span>`;
  let calloutHtml = '';
  if (type === 'relay') {
    statsHtml = `<span>供电<b>+${3 * (t ? t.level : 1)}</b></span><span>耗电<b>0</b></span><span>${t ? '夜战照明' : '价格'}<b>${t ? (DARK.relayRadius + (t.level - 1) * 0.4).toFixed(1) : s.cost}</b></span>`;
    calloutHtml = '<div class="tower-callout gain">不耗电，反而为全岛电网扩容 +3 电力上限（升级再 +3），供高耗电的电弧塔/迫击炮使用；夜战还可照亮周围敌人。</div>';
  } else if (type === 'arc') {
    statsHtml = `<span>射程<b>${s.range.toFixed(1)}</b></span><span>耗电<b>${s.load}</b></span><span>伤害<b>${Math.round(s.damage)}</b></span>`;
    calloutHtml = `<div class="tower-callout">高耗电连锁主力（占 ${s.load} 电力）：电弧可连锁弹射最多 3 个目标，对护盾敌人效果显著；电力吃紧时请先建中继站扩容。</div>`;
  } else if (type === 'net') {
    statsHtml = `<span>射程<b>${s.range.toFixed(1)}</b></span><span>耗电<b>${s.load}</b></span><span>减速<b>${Math.round((s.slow ?? CONFIG.net.slow) * 100)}%</b></span>`;
    calloutHtml = '<div class="tower-callout warn">0 伤害纯减速控场：自己不打血，请摆在弩炮或电弧塔射程内拖慢敌人；多个减速取最强值且不受超频影响。</div>';
  }

  panel.innerHTML = `<button class="selection-close" data-action="close" aria-label="关闭器械信息">×</button><span class="eyebrow">${t ? 'LEVEL ' + t.level : 'BUILD POINT ' + String(selected + 1).padStart(2, '0')}</span><h2>${s.name}</h2><p>${s.tag}${type === 'net' ? ' · 离开范围按分支滞留；多个减速取最强值。' : type === 'relay' ? ' · 每级+3电力，并在夜战提供照明视野。' : ''}</p><div class="stats">${statsHtml}</div>${calloutHtml}${t ? `<p>累计付费 ${t.invested} 零件 · 回收 ${sellValue(t)}<br>${s.damage ? '攻击间隔 ' + s.interval.toFixed(2) + '秒 · 射击 ' + t.shots + (t.jammed ? ' · <b style="color:#df88d1">受干扰</b>' : '') : type === 'net' ? '持续减速控制，不受超频影响' : '拆除不能导致电网过载'}</p>${upgradeHtml}` : `<p class="${error ? 'error' : ''}">${error || '安装后自动工作，不阻挡道路。'}</p><button class="primary install" data-action="install" ${error ? 'disabled' : ''}>安装${s.name}<span>◇ ${s.cost}</span></button>`}`;
}

$('selection').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-action]');
  if (!btn) return;
  const action = btn.dataset.action;
  const t = game.towers.find((x) => x.pad === selected);
  if (action === 'close') selected = null;
  if (action === 'install') {
    const padPos = game.pads[selected];
    const r = game.build(buildType, selected);
    toast(r.ok ? `${TYPES[buildType].name}已安装` : r.error);
    if (r.ok) {
      if (r.tower?.type === 'relay' && padPos) {
        world.onCue?.({ text: '电网上限 +3', x: padPos.x, y: 1.8, z: padPos.z, color: '#8be6a2' });
      }
      buildType = null;
      setDockExpanded(false);
      tutorial.onAction('build', game, { tower: r.tower });
    } else if (r.error?.includes('负载')) {
      tutorial.checkTips(game, 'loadBlocked');
    }
    syncTutorialUI();
  }
  if (action === 'upgrade' && t) {
    const r = game.upgrade(t.id);
    if (r.ok) tutorial.onAction('upgrade', game);
    else if (r.error?.includes('负载')) tutorial.checkTips(game, 'loadBlocked');
    syncTutorialUI();
    toast(r.ok ? '器械升级完成' : r.error);
  }
  if (action === 'upgrade-branch' && t) {
    const branch = btn.dataset.branch;
    const r = game.upgrade(t.id, branch);
    if (r.ok) tutorial.onAction('upgrade', game);
    else if (r.error?.includes('负载')) tutorial.checkTips(game, 'loadBlocked');
    syncTutorialUI();
    const bName = BRANCHES[t.type]?.[branch]?.name || '分支';
    toast(r.ok ? `已专精升级为「${bName}」` : r.error);
  }
  if (action === 'sell' && t) {
    const value = sellValue(t);
    toast(game.sell(t.id) ? `回收 ${value} 零件，已释放负载` : '无法拆除：电网会过载或当前不可操作');
  }
  selectionSignature = '';
  refresh();
});

$('next').onclick = () => {
  audio.unlock();
  if (game.start()) {
    cancel();
    tutorial.onAction('start', game);
    toast(`第 ${game.wave} 波涨潮 · ${game.isNight(game.wave) ? '夜战视野受限' : '守住灯塔'}`);
  }
  refresh();
};

$('repair').onclick = () => {
  if (game.repair()) {
    tutorial.onAction('repair', game);
    toast(`修复完成 · 完整度 ${game.hp}% · 消耗${CONFIG.repairCost}零件`);
  } else {
    toast(game.repairReason());
  }
  refresh();
};

$('expand').onclick = () => {
  const err = game.expandReason();
  if (!err && game.expand()) toast('电网容量 +6');
  else toast(err || '当前不可扩容');
  refresh();
};

$('beam').onclick = () => {
  game.beam = !game.beam;
  tutorial.onAction('beam', game);
  toast(game.beam ? '航灯开启：塔前4格减速15%，并在夜战扩亮周围区域' : '航灯已关闭');
  refresh();
};

$('overdrive').onclick = () => {
  audio.unlock();
  if (game.level.overdriveDisabled) {
    toast('本关「孤塔微光」禁用守望超频');
    return;
  }
  if (game.overdrive()) {
    tutorial.onAction('overdrive', game);
    toast('守望超频：攻击间隔 ÷1.8，持续6秒');
  }
  refresh();
};

$('strike').onclick = () => {
  audio.unlock();
  if (game.beginAim()) {
    selected = null;
    buildType = null;
    tutorial.onAction('strike', game);
    toast(game.aiming ? '选择道路上的目标区域；取消不消耗CD' : '已取消聚光');
  }
  refresh();
};

$('cancel-aim').onclick = cancel;
$('quality').onclick = () => {
  qualityLow = !qualityLow;
  world.setQuality(qualityLow);
  $('quality').textContent = '画质 ' + (qualityLow ? '低' : '高');
};
$('speed').onclick = () => {
  speed = speed === 1 ? 2 : 1;
  $('speed').textContent = speed + '×';
};
$('pause').onclick = () => {
  if (game.phase !== 'wave') return;
  game.paused = !game.paused;
  refresh();
};

function openDialog(id) {
  hideHoverTip();
  pressedKeys.clear();
  if (id === 'confirm') game.transitioning = true;
  dialogPaused = game.paused;
  game.paused = true;
  if (id === 'levels') renderLevels();
  $(id).showModal();
}

function closeDialog(id) {
  if (id === 'confirm') game.transitioning = false;
  $(id).close();
  game.paused = dialogPaused;
  refresh();
}

$('levels-btn').onclick = () => openDialog('levels');
$('map-badge').onclick = () => openDialog('levels');
$('map-selector').onchange = (e) => {
  const nextMode = e.target.value;
  saveMapMode(nextMode);
  loadLevel(game.levelId, nextMode);
};
$('reroll-map').onclick = () => {
  saveMapMode('random');
  loadLevel(game.levelId, 'random');
};
$('close-levels').onclick = () => closeDialog('levels');
$('help-button').onclick = () => openDialog('help');
$('close-help').onclick = () => closeDialog('help');
$('replay-tutorial').onclick = () => {
  closeDialog('help');
  controlsHintDismissed = false;
  if (game.levelId !== 'stage-1' || game.wave > 0) {
    loadLevel('stage-1');
  }
  tutorial.restartGuide(game);
  syncTutorialUI();
  toast('已重新开启新手指导');
};
$('restart').onclick = () => openDialog('confirm');
$('keep').onclick = () => closeDialog('confirm');

for (const id of ['help', 'confirm', 'bestiary', 'levels', 'draft-dialog']) {
  $(id).addEventListener('cancel', () => {
    if (id === 'confirm') game.transitioning = false;
    game.paused = dialogPaused;
    refresh();
  });
}

function clearSceneEntities() {
  world.clearCombatEffects();
  world.overview();
  if ($('world-cues')) $('world-cues').innerHTML = '';
  if (world.kind !== '2d') {
    for (const g of world.towerMeshes.values()) {
      if (g.userData.netGrid) world.dispose(g.userData.netGrid);
      world.dispose(g);
    }
    world.towerMeshes.clear();
    for (const g of world.enemyMeshes.values()) world.dispose(g);
    world.enemyMeshes.clear();
  }
}

function loadLevel(levelId = game.levelId, forcedMapMode = null) {
  for (const id of ['result', 'confirm', 'help', 'bestiary', 'levels', 'draft-dialog']) {
    if ($(id).open) $(id).close();
  }
  if (forcedMapMode) {
    selectedMapMode = forcedMapMode;
    saveMapMode(forcedMapMode);
  }
  save.setCurrentLevel(levelId);
  const lvl = getLevel(levelId);
  const nextMapId = resolveMapId();
  game.reset({
    levelId: lvl.id,
    mapId: nextMapId,
    randomGameplay: randomMode,
    bonusParts: save.getChallengeSupplyBonus(lvl.id),
  });
  world.setMap(game.map);
  rebuildPadControls();
  tutorial.reset(lvl.id, { game });
  prevKeeperInLighthouse = game.keeper?.inLighthouse ?? true;
  clearSceneEntities();
  selected = null;
  buildType = null;
  setDockExpanded(false);
  pressedKeys.clear();
  speed = 1;
  $('speed').textContent = '1×';
  dialogPaused = false;
  forecastSignature = '';
  selectionSignature = '';
  world.setTarget(null, false);
  refresh();
  const mutNote = game.mutator ? ` · 异象「${game.mutator.name}」` : '';
  toast(`第${lvl.order}关「${lvl.name}」 · ${game.map.name}${mutNote}`);
}

function reset() {
  loadLevel(game.levelId);
}

$('reset-confirm').onclick = reset;
$('again').onclick = reset;
$('view-island').onclick = () => $('result').close();
$('open-levels').onclick = () => {
  $('result').close();
  openDialog('levels');
};
$('next-level').onclick = () => {
  const idx = LEVELS.findIndex((l) => l.id === game.levelId);
  if (idx >= 0 && idx + 1 < LEVELS.length) loadLevel(LEVELS[idx + 1].id);
};
$('continue-endless').onclick = () => {
  if (game.continueEndless()) {
    $('result').close();
    refresh();
    toast('无尽潮汐已开启 · 准备好即可迎接第 11 波！');
  }
};

function renderLevels() {
  const total = save.getTotalStars();
  const max = save.getMaxStars();
  $('save-stars').textContent = `★ ${total} / ${max}`;
  $('save-medals').textContent = `守望勋章 ${save.data.medals} · 挑战关额外补给 +${save.getChallengeSupplyBonus('stage-2')}`;
  $('toggle-random-mode').textContent = `随机海域玩法：${randomMode ? '开启' : '关闭'}`;
  $('toggle-random-mode').classList.toggle('active', randomMode);
  const mapButtons = [
    `<button class="map-chip ${selectedMapMode === 'random' ? 'active' : ''}" data-map="random">🎲 随机匹配海岛</button>`,
    ...MAP_LIST.map(
      (m) => `<button class="map-chip ${selectedMapMode === m.id ? 'active' : ''}" data-map="${m.id}" title="${m.summary}">${m.name}（${m.archetype}）</button>`,
    ),
  ];
  $('map-picker').innerHTML = mapButtons.join('');
  $('levels-grid').innerHTML = LEVELS.map((lvl) => {
    const p = save.getLevelProgress(lvl.id);
    const active = lvl.id === game.levelId;
    const starsStr = '★'.repeat(p.stars) + '☆'.repeat(3 - p.stars);
    const tags = lvl.tags.map((tag) => `<span>${tag}</span>`).join('');
    const bestInfo = p.completed
      ? `最佳完整度 ${p.bestHp}%${p.bestEndlessWave > 10 ? ` · 无尽第${p.bestEndlessWave}波` : ''}`
      : p.unlocked
        ? `三星：${lvl.challengeLabel}`
        : '通关前一关后解锁';
    return `<div class="level-card ${active ? 'active' : ''} ${p.unlocked ? '' : 'locked'}">
      <div class="level-top"><strong>第${lvl.order}关 · ${lvl.name}</strong><span class="level-stars">${starsStr}</span></div>
      <small>${lvl.summary}</small>
      <div class="level-tags">${tags}</div>
      <div class="level-foot"><span>${bestInfo}</span><button data-level="${lvl.id}" ${p.unlocked ? '' : 'disabled'}>${active ? '重新挑战' : p.completed ? '重打刷星' : '开始守望'}</button></div>
    </div>`;
  }).join('');
}

$('levels-grid').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-level]');
  if (!btn) return;
  loadLevel(btn.dataset.level);
});

$('toggle-random-mode').onclick = () => {
  randomMode = !randomMode;
  loadLevel(game.levelId);
};

$('map-picker').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-map]');
  if (!btn) return;
  saveMapMode(btn.dataset.map);
  loadLevel(game.levelId, btn.dataset.map);
});

$('reset-save').onclick = () => {
  const now = performance.now();
  if (now - resetSaveConfirmAt > 4000) {
    resetSaveConfirmAt = now;
    $('reset-save').textContent = '再点一次确认清空';
    toast('再次点击「确认清空」将清除全部星级存档');
    return;
  }
  resetSaveConfirmAt = 0;
  $('reset-save').textContent = '重置本地存档';
  save.clearAll();
  loadLevel('stage-1');
  toast('已重置本地存档');
};

const MOVE_CODES = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    cancel();
    return;
  }
  if ($('draft-dialog').open) {
    if ('123'.includes(e.key) && game.pendingDraft?.choices[Number(e.key) - 1]) {
      const picked = game.pendingDraft.choices[Number(e.key) - 1];
      const r = game.pickDraft(picked.id);
      if (r.ok) {
        closeDialog('draft-dialog');
        toast(`已部署「${r.card.name}」`);
        refresh();
      }
    }
    return;
  }
  if (document.querySelector('dialog[open]')) return;
  if (e.key === 'Shift' && !e.repeat) {
    setDockExpanded(!dockExpanded);
    return;
  }
  if (MOVE_CODES.has(e.code)) {
    if (e.code.startsWith('Arrow')) e.preventDefault();
    pressedKeys.add(e.code);
    return;
  }
  if (e.repeat) return;
  if ('123456'.includes(e.key)) {
    setDockExpanded(true);
    choose(Object.keys(TYPES)[Number(e.key) - 1]);
  }
  if (e.key.toLowerCase() === 'o') $('overdrive').click();
  if (e.key.toLowerCase() === 'f') $('strike').click();
});
window.addEventListener('keyup', (e) => {
  pressedKeys.delete(e.code);
});
window.addEventListener('blur', () => pressedKeys.clear());

function portrait(kind) {
  const c = ENEMIES[kind].color;
  if (kind === 'boss') {
    return `<svg class="enemy-portrait" viewBox="0 0 180 120" aria-label="深海漩涡：八个独立头部、十条腿"><ellipse cx="90" cy="70" rx="30" ry="35" fill="#101c27" stroke="#82b2c6"/>${[-1, 1].map((side) => Array.from({ length: 5 }, (_, i) => `<path d="M${90 + side * 24} ${42 + i * 13} L${90 + side * 55} ${33 + i * 15} L${90 + side * 70} ${43 + i * 15}" fill="none" stroke="#53758a" stroke-width="5"/>`).join('')).join('')}${Array.from({ length: 8 }, (_, i) => {
      const x = 49 + (i % 4) * 27;
      const y = i < 4 ? 20 : 48;
      return `<path d="M90 78 L${x} ${y + 9}" stroke="#4b697a" stroke-width="6"/><ellipse cx="${x}" cy="${y}" rx="10" ry="12" fill="#142631" stroke="#a0c4d5"/><circle cx="${x - 3}" cy="${y - 2}" r="2" fill="#a2f2ff"/><circle cx="${x + 3}" cy="${y - 2}" r="2" fill="#a2f2ff"/>`;
    }).join('')}</svg>`;
  }
  if (kind === 'shield') {
    return `<svg class="enemy-portrait" viewBox="0 0 180 120" aria-label="${ENEMIES[kind].name}"><circle cx="90" cy="62" r="45" fill="#74dcff22" stroke="#74dcff" stroke-width="3" stroke-dasharray="6 4"/><rect x="55" y="42" width="70" height="44" rx="10" fill="#4b748a" stroke="#77c8e6" stroke-width="3"/><circle cx="75" cy="64" r="5" fill="#d9f7ff"/><circle cx="105" cy="64" r="5" fill="#d9f7ff"/></svg>`;
  }
  if (kind === 'healer') {
    return `<svg class="enemy-portrait" viewBox="0 0 180 120" aria-label="${ENEMIES[kind].name}"><circle cx="90" cy="62" r="40" fill="#65d6a422" stroke="#65d6a4" stroke-width="2"/><ellipse cx="90" cy="66" rx="30" ry="26" fill="${c}" stroke="#e7e3c8" stroke-width="2"/><path d="M90 36 V56 M80 46 H100" stroke="#e9fff4" stroke-width="6" stroke-linecap="round"/></svg>`;
  }
  if (kind === 'jammer') {
    return `<svg class="enemy-portrait" viewBox="0 0 180 120" aria-label="${ENEMIES[kind].name}"><circle cx="90" cy="60" r="44" fill="none" stroke="#df88d1" stroke-width="2" stroke-dasharray="4 6"/><polygon points="90,22 122,60 90,98 58,60" fill="${c}" stroke="#f6c7f0" stroke-width="2"/><circle cx="90" cy="60" r="10" fill="#ffe6fb"/></svg>`;
  }
  if (kind === 'raider') {
    return `<svg class="enemy-portrait" viewBox="0 0 180 120" aria-label="${ENEMIES[kind].name}"><polygon points="40,70 135,55 150,70 120,86 55,86" fill="${c}" stroke="#f7e2b2" stroke-width="2"/><path d="M88 58 V24 L118 38 L88 46" fill="#2b3742" stroke="#e9cb84" stroke-width="2"/></svg>`;
  }
  return `<svg class="enemy-portrait" viewBox="0 0 180 120" aria-label="${ENEMIES[kind].name}"><path d="M50 55L30 80M50 75L30 100M130 55L150 80M130 75L150 100" stroke="${c}" stroke-width="8"/><ellipse cx="90" cy="65" rx="${kind === 'red' ? 28 : kind === 'purple' ? 45 : 35}" ry="${kind === 'red' ? 45 : 30}" fill="${c}" stroke="#e7e3c8" stroke-width="2"/>${kind === 'red' ? '<path d="M60 65L45 20L78 47M120 65L135 20L102 47" fill="#ed967a"/>' : kind === 'purple' ? '<path d="M50 55L90 40L130 55M50 70L90 55L130 70" fill="none" stroke="#624777" stroke-width="8"/>' : ''}<circle cx="80" cy="80" r="4" fill="#ffeac0"/><circle cx="100" cy="80" r="4" fill="#ffeac0"/></svg>`;
}

let forecastSignature = '';
function refreshForecast(wave) {
  const spec = waveSpec(wave, game.level, game.endless);
  const prev = wave > 1 ? waveSpec(wave - 1, game.level, game.endless).counts : {};
  const sig = `${game.levelId}:${wave}:${game.phase}:${game.endless}`;
  if (sig === forecastSignature) return;
  forecastSignature = sig;
  $('enemy-forecast').innerHTML = Object.entries(spec.counts)
    .filter(([, n]) => n > 0)
    .map(
      ([kind, n]) =>
        `<button data-enemy="${kind}" class="${kind === 'boss' ? 'boss-warning' : ''}" aria-label="查看${ENEMIES[kind].name}介绍"><span class="enemy-dot" style="color:${ENEMIES[kind].color}"></span>${kind === 'boss' ? portrait(kind).replace('enemy-portrait', 'boss-thumb') + '最终Boss：' : ''}${ENEMIES[kind].name}<b>×${n}</b></button>`,
    )
    .join('');
  const deltas = Object.entries(spec.counts)
    .filter(([k, n]) => n > (prev[k] || 0))
    .map(([k, n]) => `${ENEMIES[k].name} +${n - (prev[k] || 0)}`);
  $('wave-delta').textContent = deltas.length ? (wave === 1 ? '首波：' : '较上波：') + deltas.join(' · ') : '稳定波次';
}

$('enemy-forecast').onclick = (e) => {
  const kind = e.target.closest('[data-enemy]')?.dataset.enemy;
  if (!kind) return;
  tutorial.onAction('forecast', game);
  const d = ENEMIES[kind];
  $('enemy-detail').innerHTML =
    portrait(kind) +
    `<h2 style="color:${d.color}">${d.name}</h2><p>${d.traits}</p><div class="enemy-facts"><span><small>生命${d.shield ? ' + 护盾' : ''}</small><b>${d.hp}${d.shield ? ' + ' + d.shield : ''}</b></span><span><small>速度 / 格每秒</small><b>${d.speed.toFixed(3)}</b></span><span><small>渔网实际减速</small><b>${Math.round(CONFIG.net.slow * d.slowFactor * 100)}%</b></span></div><p>抗减速 ${Math.round((1 - d.slowFactor) * 100)}%。${kind === 'boss' ? '只有一条生命、一个撞塔冷却；抵塔不会消失，首次及此后每4秒扣15点。必须击败它才能胜利。' : '撞塔扣15点完整度，然后移除。'}</p>`;
  openDialog('bestiary');
};
$('close-bestiary').onclick = () => closeDialog('bestiary');

$('zoom-in').onclick = () => world.zoomTo(world.zoomLevel + 0.25);
$('zoom-out').onclick = () => world.zoomTo(world.zoomLevel - 0.25);
$('overview').onclick = () => world.overview();
$('sound').onclick = () => {
  audio.toggle();
  refresh();
};

function locateEnemy(e) {
  if (!e) return;
  world.focusEnemyId = e.id;
  world.locate(e.x, e.z);
}
$('boss-bar').onclick = () => locateEnemy(game.enemies.find((e) => e.kind === 'boss'));
$('last-enemy').onclick = () => locateEnemy(game.enemies.length === 1 ? game.enemies[0] : null);

function refreshEnemyHUD() {
  const boss = game.enemies.find((e) => e.kind === 'boss' && !e.resolved);
  $('boss-bar').hidden = !boss;
  if (boss) {
    $('boss-bar').innerHTML = `<strong>最终Boss · 深海漩涡</strong><span class="boss-track"><i style="width:${(boss.hp / boss.maxHp) * 100}%"></i></span><small>${Math.ceil(boss.hp)} / ${boss.maxHp}　${boss.atTower ? '下次冲击 ' + Math.ceil(boss.impactCD) + 's' : '抗减速75% · 点击定位'}</small>`;
  }
  const lastTarget = game.phase === 'wave' && game.enemies.length === 1 && game.unspawned === 0 ? game.enemies[0] : null;
  $('last-enemy').hidden = !lastTarget;
  if (lastTarget) {
    const p = world.project(lastTarget.x, lastTarget.kind === 'boss' ? 2.6 : 1.4, lastTarget.z);
    $('last-enemy').style.left = Math.max(90, Math.min(innerWidth - 90, p.x)) + 'px';
    $('last-enemy').style.top = Math.max(180, Math.min(innerHeight - 210, p.y)) + 'px';
    $('last-enemy').innerHTML = `最后目标 · ${ENEMIES[lastTarget.kind].name}<small>${Math.ceil(lastTarget.hp)} / ${lastTarget.maxHp} · 点击定位</small><i style="width:${(lastTarget.hp / lastTarget.maxHp) * 100}%"></i>`;
  }
}

function showResultModal(type) {
  const lvl = game.level;
  if (type === 'won') {
    const res = game.evaluateResult();
    const rewardInfo = save.recordVictory(lvl.id, {
      hp: game.hp,
      stars: res.stars,
      challengeMet: res.challengeMet,
      endlessWave: game.wave,
    });
    $('result-label').textContent = 'THE LIGHT REMAINS';
    $('result-stars').hidden = false;
    $('result-stars').textContent = '★'.repeat(res.stars) + '☆'.repeat(3 - res.stars);
    $('result-title').textContent = '灯亮了，归航有了方向。';
    $('result-text').textContent = `第${lvl.order}关「${lvl.name}」守过 ${game.rewarded} 波潮水 · 击退 ${game.kills} 个目标 · 剩余完整度 ${game.hp}%。`;
    $('result-breakdown').hidden = false;
    $('result-breakdown').innerHTML = res.reasons.map((r) => `<div>• ${r}</div>`).join('');
    $('result-reward').hidden = false;
    $('result-reward').textContent =
      rewardInfo.newlyClaimed > 0
        ? `新获得 ${rewardInfo.newlyClaimed}★ · 守望勋章 +${rewardInfo.medalsDelta}${rewardInfo.unlockedNext ? ` · 已解锁下一关` : ''}`
        : `重复通关刷新记录 · 本关星级奖励此前已领取（不可重复刷取）`;
    $('continue-endless').hidden = game.endless;
    const idx = LEVELS.findIndex((l) => l.id === lvl.id);
    $('next-level').hidden = !(idx >= 0 && idx + 1 < LEVELS.length && save.isUnlocked(LEVELS[idx + 1].id));
  } else {
    if (game.endless && game.rewarded > 10) save.recordEndless(lvl.id, game.rewarded);
    $('result-label').textContent = 'THE SEA WILL WAIT';
    $('result-stars').hidden = true;
    $('result-title').textContent = '守望者仍在等待黎明。';
    $('result-text').textContent = `第${lvl.order}关「${lvl.name}」坚持到第 ${game.wave} 波 · 击退 ${game.kills} 个目标 · 调整分支搭配与照明位置再试一次。`;
    $('result-breakdown').hidden = true;
    $('result-reward').hidden = true;
    $('continue-endless').hidden = true;
    $('next-level').hidden = true;
  }
  $('result').showModal();
}

function refreshLoadPreview() {
  const preview = $('load-preview');
  if (!preview) return;
  const previewType = buildType || hoverBuildType;
  if (!previewType || !TYPES[previewType]) {
    preview.hidden = true;
    preview.className = '';
    return;
  }
  if (previewType === 'relay') {
    preview.hidden = false;
    preview.className = 'gain';
    preview.textContent = '中继站：不耗电 · 上限 +3';
    return;
  }
  const delta = TYPES[previewType].load;
  if (delta > 0) {
    const nextLoad = game.load + delta;
    const over = nextLoad > game.capacity;
    preview.hidden = false;
    preview.className = over ? 'over' : 'cost';
    preview.textContent = over
      ? `+${delta} 超载 · 请建中继站`
      : `耗电 +${delta} → ${nextLoad}/${game.capacity}`;
    return;
  }
  preview.hidden = true;
  preview.className = '';
}

function refresh() {
  const wave = game.endless ? (game.phase === 'build' ? game.wave + 1 : game.wave) : Math.min(10, game.phase === 'build' ? game.wave + 1 : game.wave || 1);
  const spec = waveSpec(wave, game.level, game.endless);
  refreshForecast(wave);
  refreshEnemyHUD();

  $('levels-btn').textContent = `关卡 ${game.level.order} · ${game.map.name} · ★ ${save.getTotalStars()}/${save.getMaxStars()}`;
  if ($('map-selector')) $('map-selector').value = selectedMapMode;
  $('stage-badge').textContent = `第${game.level.order}关 · ${game.level.name}`;
  $('map-badge').textContent = `${game.map.name}${selectedMapMode === 'random' ? ' · 随机' : ''}`;
  $('map-badge').title = `${game.map.summary}（点击切换海岛）`;
  $('mutator-badge').hidden = !game.mutator;
  if (game.mutator) {
    $('mutator-badge').textContent = `✦ ${game.mutator.name}`;
    $('mutator-badge').title = game.mutator.tag;
  }
  const waveWeather = game.getWaveWeather(wave);
  $('weather-badge').hidden = !game.randomGameplay;
  if (game.randomGameplay) {
    $('weather-badge').textContent = `${waveWeather.icon} ${waveWeather.badge}`;
    $('weather-badge').title = waveWeather.summary;
  }
  const fleetChips = [
    ...game.supportBoats.map((b) => `${BOAT_TYPES[b.type]?.icon || '⛵'}${BOAT_TYPES[b.type]?.name || b.type}`),
    ...Object.entries(game.perks || {}).filter(([, n]) => n > 0).map(([k]) => `✦${k === 'beamVuln' ? '强光易伤' : k === 'netShock' ? '潮网导电' : k === 'keeperFury' ? '守塔猛击' : '高效聚能'}`),
  ];
  $('fleet-strip').hidden = fleetChips.length === 0;
  if (fleetChips.length) {
    $('fleet-strip').innerHTML = fleetChips.map((txt) => `<span>${txt}</span>`).join('');
  }
  $('open-draft-btn').hidden = !(game.pendingDraft && game.phase === 'build' && !$('draft-dialog').open);
  $('night-badge').hidden = !game.isNight(wave);
  $('zoom-value').textContent = world.zoomLevel.toFixed(1) + '×';
  $('sound').classList.toggle('muted', !audio.enabled);
  $('sound').textContent = audio.enabled ? '♫' : '♪';
  $('sound').setAttribute('aria-label', audio.enabled ? '关闭音效' : '开启音效');

  $('hp').innerHTML = game.hp + '<span>%</span>';
  $('health-bar').style.width = game.hp + '%';
  $('health-bar').style.background = game.hp <= 30 ? '#e79d7a' : '#a6cb9b';
  $('parts').textContent = game.parts;
  $('load').innerHTML = game.load + ` <span>/ ${game.capacity}</span>`;
  refreshLoadPreview();

  $('phase').textContent =
    game.phase === 'build'
      ? game.endless
        ? '无尽退潮 · 布防阶段'
        : '退潮 · 布防阶段'
      : game.phase === 'won'
        ? '黎明 · 守望成功'
        : game.phase === 'lost'
          ? '灯塔失守'
          : game.paused
            ? '战斗已暂停'
            : game.endless
              ? '无尽涨潮 · 迎敌中'
              : '涨潮 · 防守阶段';

  $('wave').textContent = String(wave).padStart(2, '0');
  $('wave-cap').innerHTML = game.endless ? '无尽<br>潮汐' : '/ 10<br>潮水';
  $('wave-title').textContent = game.endless ? `深海第 ${wave} 波` : names[Math.min(9, wave - 1)];
  [...$('segments').children].forEach((el, i) => el.classList.toggle('done', i < Math.min(10, game.wave)));

  const challengeMet = checkChallenge(game.level, game.summary());
  $('challenge-pill').textContent = `三星挑战：${game.level.challengeLabel}${challengeMet ? ' ✓' : ' ✕'}`;
  $('challenge-pill').classList.toggle('met', challengeMet);
  $('challenge-pill').classList.toggle('failed', !challengeMet);

  $('forecast').textContent =
    game.phase === 'wave'
      ? `场上 ${game.enemies.length} · 待登场 ${game.unspawned} · ${Math.floor(game.waveTime)}秒`
      : game.phase === 'build'
        ? `下一波 ${spec.count} 个目标`
        : game.phase === 'won'
          ? '主灯已点亮，可继续无尽潮汐'
          : '海潮暂时淹没了守望';

  $('wave-hint').textContent =
    game.phase === 'build'
      ? `退潮不限时 · 已守住 ${game.wave} 波${
          game.lastReward
            ? game.lastFactoryOutput > 0
              ? ` · 上波 +${game.lastReward}（零件厂 +${game.lastFactoryOutput}）`
              : ` · 上波补给 +${game.lastReward}`
            : ''
        }`
      : `游戏小时 ${game.hour.toFixed(1)} · 完整度跨波保留`;

  $('next').hidden = game.phase !== 'build';
  $('next').disabled = game.phase !== 'build';
  $('next').querySelector('span').textContent =
    game.phase === 'wave'
      ? '潮水来袭 · 防线自动迎敌'
      : game.phase === 'won'
        ? '十波守望完成'
        : game.phase === 'lost'
          ? '灯塔失守 · 请重新开局'
          : game.endless
            ? `迎接第 ${game.wave + 1} 波无尽潮汐`
            : '准备好，迎接下一波潮水';

  const repairReason = game.repairReason();
  $('repair').disabled = !!repairReason;
  $('repair-cost').textContent = `+${CONFIG.repairAmount}点 · ◇ ${CONFIG.repairCost}`;
  $('repair-state').textContent = repairReason || '立即修复';
  $('repair').title = repairReason || `花费${CONFIG.repairCost}零件，恢复${CONFIG.repairAmount}点`;

  const expandErr = game.expandReason();
  $('expand').disabled = !!expandErr;
  $('expand').innerHTML = `电网 +6 (${game.expandsUsed}/${game.maxExpands}) <small>◇ ${CONFIG.gridCost}</small>`;

  $('pause').textContent = game.paused ? '▶' : 'Ⅱ';
  $('pause').disabled = game.phase !== 'wave';

  $('overdrive').disabled = game.level.overdriveDisabled || game.phase !== 'wave' || game.paused || game.odCD > 0;
  $('overdrive').classList.toggle('active', game.od > 0);
  $('overdrive').querySelector('small').textContent = game.level.overdriveDisabled
    ? '本关禁用'
    : game.phase !== 'wave'
      ? '涨潮时可用'
      : game.od > 0
        ? `攻速+80% · ${game.od.toFixed(1)}s`
        : game.odCD > 0
          ? `冷却 ${Math.ceil(game.odCD)}s`
          : '攻速+80% · 6s';

  $('strike').disabled = game.phase !== 'wave' || game.paused || game.strikeCD > 0;
  $('strike').querySelector('small').textContent =
    game.phase !== 'wave' ? '涨潮时可用' : game.strikeCD > 0 ? `冷却 ${Math.ceil(game.strikeCD)}s` : game.aiming ? '点击道路 · Esc取消' : '60伤害 · 蓄力0.6s';
  $('strike').classList.toggle('active', game.aiming);

  $('beam').classList.toggle('active', game.beam);
  $('beam').querySelector('small').textContent = game.beam ? '已开启 · 照明/减速' : '照明 + 减速15%';
  $('aim-hint').hidden = !game.aiming;
  if (!game.aiming) world.setTarget(null, false);

  $('entry-label').innerHTML = game.phase === 'build' ? '潮汐入口 <b>↗</b> · 怪从此来' : '潮汐入口 <b>↗</b>';
  $('build-hint').textContent = buildType
    ? `${TYPES[buildType].name} · 点击空基座确认`
    : hoverBuildType && TYPES[hoverBuildType]
      ? `${TYPES[hoverBuildType].name} · ${TYPES[hoverBuildType].tag}`
      : '先选器械，再点空基座';
  const hasFactoryOnBoard = game.towers.some((t) => t.type === 'factory');
  document.querySelectorAll('.build-card').forEach((b) => {
    const type = b.dataset.type;
    const banned = game.isTowerDisabled(type);
    const factoryUsed = type === 'factory' && game.factoryBuilt;
    b.classList.toggle('active', type === buildType);
    b.classList.toggle('banned', banned);
    b.classList.toggle('used', factoryUsed);
    b.disabled = !game.canManage || banned || factoryUsed;
    if (type === 'factory') {
      b.querySelector('.cost').textContent = factoryUsed
        ? hasFactoryOnBoard
          ? '已建 1/1'
          : '已用完 1/1'
        : `◇ ${TYPES.factory.cost}　ϟ ${TYPES.factory.load}`;
    }
  });

  const sig = JSON.stringify([
    selected,
    buildType,
    game.parts,
    game.phase,
    game.load,
    game.capacity,
    game.levelId,
    game.factoryBuilt,
    game.mutator?.id || '',
    game.supportBoats.length,
    game.perks,
    game.getWaveWeather(wave)?.id || '',
    game.towers.map((t) => [t.id, t.level, t.branch || '', t.jammed || false, t.waveActiveLevel ?? t.level, t.produced || 0]),
  ]);
  if (sig !== selectionSignature) {
    selectionSignature = sig;
    selection();
  }
  refreshRange();
}

function syncTutorialUI() {
  world.setHighlightPads?.(tutorial.highlightPads);
  $('guide-banner').hidden = !tutorial.banner;
  $('guide-banner').classList.toggle('warn', !!tutorial.warning);
  if (tutorial.banner) {
    $('guide-text').textContent = tutorial.banner;
    $('guide-step').hidden = !tutorial.stepLabel;
    if (tutorial.stepLabel) $('guide-step').textContent = tutorial.stepLabel;
  }

  if (highlightedEl) {
    highlightedEl.classList.remove('guide-pulse');
    highlightedEl = null;
  }
  const selector = tutorial.getHighlightSelector({ dockExpanded, buildType, selected, game });
  if (selector) {
    const el = document.querySelector(selector);
    if (el && !el.hidden) {
      el.classList.add('guide-pulse');
      highlightedEl = el;
    }
  }

  const showControls = tutorial.guideActive && !dockExpanded && !controlsHintDismissed && !document.querySelector('dialog[open]');
  $('controls-hint').hidden = !showControls;

  const tip = tutorial.activeTip;
  $('tip-card').hidden = !tip;
  if (tip) {
    $('tip-card').innerHTML = `<strong><span>${tip.icon}</span>${tip.title}</strong><div>${tip.body}</div>`;
  }
}

function updateKeeperHUD() {
  const pill = $('keeper-pill');
  const k = game.keeper;
  const retreatSvg = $('retreat-svg');
  const retreatLine = $('retreat-line');
  if (retreatSvg && retreatLine) {
    const needRetreat = !!k && !k.inLighthouse && !k.dead && k.hp <= 15 && game.phase !== 'won' && game.phase !== 'lost';
    retreatSvg.hidden = !needRetreat;
    if (needRetreat) {
      const kp = world.project(k.x, 0.7, k.z);
      const lp = world.project(game.lighthouse.x, 1.3, game.lighthouse.z);
      retreatLine.setAttribute('x1', kp.x.toFixed(1));
      retreatLine.setAttribute('y1', kp.y.toFixed(1));
      retreatLine.setAttribute('x2', lp.x.toFixed(1));
      retreatLine.setAttribute('y2', lp.y.toFixed(1));
    }
  }
  if (!k || game.phase === 'won' || game.phase === 'lost') {
    pill.hidden = true;
    return;
  }
  if (k.dead) {
    pill.hidden = false;
    pill.className = 'dead';
    pill.textContent = `小人复活中 ${k.respawnTimer.toFixed(1)}s`;
    const pos = world.project(game.lighthouse.x, 3.2, game.lighthouse.z);
    pill.style.left = Math.max(70, Math.min(innerWidth - 70, pos.x)) + 'px';
    pill.style.top = Math.max(100, Math.min(innerHeight - 90, pos.y)) + 'px';
    return;
  }
  if (k.inLighthouse && k.hp < k.maxHp) {
    pill.hidden = false;
    pill.className = 'heal';
    pill.textContent = `灯塔补血 ${Math.ceil(k.hp)}/${k.maxHp}`;
    const pos = world.project(game.lighthouse.x, 3.2, game.lighthouse.z);
    pill.style.left = Math.max(70, Math.min(innerWidth - 70, pos.x)) + 'px';
    pill.style.top = Math.max(100, Math.min(innerHeight - 90, pos.y)) + 'px';
    return;
  }
  if (!k.inLighthouse && k.hp <= 15) {
    pill.hidden = false;
    pill.className = 'low';
    pill.textContent = `血量危急 ${Math.ceil(k.hp)}/${k.maxHp} · 回灯塔`;
    const pos = world.project(k.x, 1.9, k.z);
    pill.style.left = Math.max(85, Math.min(innerWidth - 85, pos.x)) + 'px';
    pill.style.top = Math.max(95, Math.min(innerHeight - 90, pos.y)) + 'px';
    return;
  }
  pill.hidden = true;
}

function frame(now) {
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;

  // Map WASD / Arrow keys to screen-aligned world XZ movement
  let ix = 0;
  let iy = 0;
  if (pressedKeys.has('KeyD') || pressedKeys.has('ArrowRight')) ix += 1;
  if (pressedKeys.has('KeyA') || pressedKeys.has('ArrowLeft')) ix -= 1;
  if (pressedKeys.has('KeyW') || pressedKeys.has('ArrowUp')) iy += 1;
  if (pressedKeys.has('KeyS') || pressedKeys.has('ArrowDown')) iy -= 1;
  if (ix || iy) {
    const dir = world.screenMoveDir?.(ix, iy) || { x: ix, z: -iy };
    game.setKeeperInput(dir.x, dir.z);
  } else {
    game.setKeeperInput(0, 0);
  }

  if (game.phase === 'build' && !game.paused) {
    game.updateKeeper(dt, false);
  }
  game.update(dt * speed);
  const keeperState = game.keeper;
  if (keeperState) {
    if (prevKeeperInLighthouse && !keeperState.inLighthouse && !keeperState.dead) {
      tutorial.onAction('keeperOut', game);
    } else if (!prevKeeperInLighthouse && keeperState.inLighthouse && !keeperState.dead && keeperState.hp < keeperState.maxHp) {
      tutorial.onAction('keeperHeal', game);
    }
    prevKeeperInLighthouse = keeperState.inLighthouse;
  }
  tutorial.tick(dt);
  tutorial.checkTips(game);

  for (const ev of game.events) {
    world.effect(ev);
    if (ev.type === 'build' || ev.type === 'upgrade') tutorial.checkTips(game, ev.type, ev);
    if (ev.type === 'strikeImpact') audio.boom();
    if (ev.type === 'bossSpawn') toast('深海漩涡登场 · 八头十腿，必须击败它！');
    if (ev.type === 'keeperHurt' && ev.lowHp) {
      tutorial.onAction('keeperLowHp', game);
      toast('守塔小人血量危急（≤15）！快走进灯塔躲避回血');
    }
    if (ev.type === 'keeperDown') {
      tutorial.onAction('keeperDown', game);
      world.onCue?.({
        text: `-${ev.lostParts} 零件 · 残血回塔`,
        x: game.lighthouse.x,
        y: 4.5,
        z: game.lighthouse.z,
        color: '#ff9e8a',
      });
      toast(`守塔小人倒下！扣除 ${ev.lostParts} 零件，2秒后在灯塔满血复活`);
    }
    if (ev.type === 'keeperRespawn') toast('守塔小人已在灯塔满血复活！');
    if (ev.type === 'clear') {
      if (ev.endless) save.recordEndless(game.levelId, ev.wave);
      tutorial.onAction('clear', game);
      const factoryNote = game.lastFactoryOutput > 0 ? ` · 零件厂 +${game.lastFactoryOutput}` : '';
      const boatNote = ev.boatParts > 0 || ev.boatHeal > 0 ? ` · 援船 ${ev.boatParts > 0 ? `+${ev.boatParts}零件` : ''}${ev.boatHeal > 0 ? ` +${ev.boatHeal}%耐久` : ''}` : '';
      toast(`第 ${game.wave} 波守住了 · 补给 +${game.lastReward}${factoryNote}${boatNote}`);
    }
    if (ev.type === 'draftReady') {
      setTimeout(() => openDraftModal(), 250);
    }
    if (ev.type === 'escortSuccess') {
      toast(ev.bonusBoat ? `珍宝船安全通过！+${ev.parts} 零件，获赠 1 艘海岸援船` : `商船安全过境！获得 +${ev.parts} 零件`);
    }
    if (ev.type === 'impact') toast(`灯塔遭受冲击 −15% · 剩余 ${game.hp}%`);
    if (ev.type === 'won' || ev.type === 'lost') showResultModal(ev.type);
  }
  game.events = [];
  world.update(game, dt);
  syncTutorialUI();
  updateKeeperHUD();

  for (const p of game.pads) {
    const pos = world.project(p.x, 0.65, p.z);
    const button = $('pad-controls').children[p.id];
    if (!button) continue;
    button.style.left = pos.x + 'px';
    button.style.top = pos.y + 'px';
    button.hidden = pos.x < 0 || pos.x > innerWidth || pos.y < 0 || pos.y > innerHeight;
  }
  const entryPt = game.map.paths[0].points[0];
  const a = world.project(entryPt.x, 0.65, entryPt.z);
  const b = world.project(game.lighthouse.x, 6.2, game.lighthouse.z);
  const nextPos = world.project(game.lighthouse.x, 4.1, game.lighthouse.z);
  const towerTop = Math.max(126, b.y);
  $('entry-label').textContent = game.map.entryLabels?.[0] || '潮汐入口 ↗';
  $('entry-label').style.left = Math.max(64, Math.min(innerWidth - 64, a.x)) + 'px';
  $('entry-label').style.top = Math.max(118, Math.min(innerHeight - 92, a.y + 22)) + 'px';
  const entry2El = $('entry-label-2');
  if (entry2El) {
    if (game.map.paths.length > 1) {
      const entryPt2 = game.map.paths[1].points[0];
      const a2 = world.project(entryPt2.x, 0.65, entryPt2.z);
      entry2El.hidden = false;
      entry2El.textContent = game.map.entryLabels?.[1] || '二号入口 ↖';
      entry2El.style.left = Math.max(64, Math.min(innerWidth - 64, a2.x)) + 'px';
      entry2El.style.top = Math.max(118, Math.min(innerHeight - 92, a2.y + 22)) + 'px';
    } else {
      entry2El.hidden = true;
    }
  }
  $('tower-label').style.left = Math.max(54, Math.min(innerWidth - 54, b.x)) + 'px';
  $('tower-label').style.top = towerTop + 'px';
  $('next').style.left = Math.max(122, Math.min(innerWidth - 122, nextPos.x)) + 'px';
  $('next').style.top = Math.max(towerTop + 68, Math.min(innerHeight - 130, nextPos.y)) + 'px';

  hudTime += dt;
  if (hudTime > 0.1) {
    refresh();
    hudTime = 0;
  }
  requestAnimationFrame(frame);
}

if (game.wave === 0 && !isQA && urlParams.get('random') === '1') {
  toast(`随机海岛「${game.map.name}」${game.mutator ? ' · ' + game.mutator.name : ''}`);
}
refresh();
$('loading').hidden = true;
requestAnimationFrame(frame);

if (isQA) {
  window.__beacon = {
    game,
    world,
    save,
    tutorial,
    setDockExpanded,
    MAPS,
    MAP_LIST,
    mapBag,
    switchMap: (mapId, enableRandom = randomMode) => {
      randomMode = !!enableRandom;
      loadLevel(game.levelId, mapId);
    },
    LEVELS,
    BRANCHES,
    FACTORY_TIERS,
    refresh,
    reset,
    loadLevel,
    renderLevels,
    selectPad,
    choose,
    CONFIG,
    TYPES,
    ENEMIES,
    PADS,
    PATH,
    PATH_LENGTH,
    pathPosition,
    waveSpec,
    roadDistance,
  };
  import('./qa.js?v=v2').then((m) => m.installQA(window.__beacon));
}
