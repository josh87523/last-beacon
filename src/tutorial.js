export const TUTORIAL_STORAGE_KEY = 'last-beacon-tutorial-v1';

export const TIP_CARDS = Object.freeze({
  purple: { icon: '🛡', title: '紫甲深潜者', body: '厚甲且抗减速50%，建议用穿甲弩炮或迫击炮集火。' },
  raider: { icon: '⚡', title: '掠浪飞艇', body: '极速突袭，但被渔网减速或航灯照亮后承伤 +25%。' },
  shield: { icon: '◈', title: '晶壳护卫', body: '普攻打盾减半，电弧塔与穿甲弩炮可造成 200% 破盾。' },
  healer: { icon: '✚', title: '潮汐祭司', body: '会周期治疗周围友军，寒潮冰网或聚光可将其封印 4 秒。' },
  jammer: { icon: '◌', title: '脉冲水母', body: '靠近防御塔会使其攻速 -35%，请用远程火力优先点杀。' },
  boss: { icon: '♛', title: '深海漩涡登场', body: '抵塔后每 4 秒撞击灯塔，注意走位在侧面配合炮塔补刀（别站在它正前方会被碾推）！' },
  night: { icon: '☾', title: '夜战视野受限', body: '未照亮的远距敌人无法被锁敌，请开航灯或建造中继站照明。' },
  branch: { icon: '✦', title: 'Lv3 专精就绪', body: 'Lv2 器械点击后可二选一专精分支，大幅改变战术定位。' },
  factory: { icon: '⚙', title: '零件厂已启用', body: '每波守住结算按开波前等级发零件；每局限建 1 座，拆后不可重建。' },
  relay: { icon: '⌁', title: '中继站 · 不耗电还扩容', body: '占用 0 电力，建成直接给全岛电网 +3 电力上限（升级再 +3），夜战还能照亮周围敌人。' },
  arc: { icon: 'ϟ', title: '电弧塔 · 高耗电连锁主力', body: '占 4 点电网负载，电弧可连锁弹射 3 个目标并高效破盾；电力吃紧时先建中继站扩容。' },
  net: { icon: '⌗', title: '潮汐渔网 · 0 伤害纯减速', body: '渔网自己不打伤害，但能减速敌人 40%；请摆在弩炮或电弧塔射程内打配合。' },
  gridFull: { icon: '⚡', title: '电网负载不足！', body: '强力防御塔需要电力支撑。请建造「中继站」（0 耗电，上限 +3）或点右下角「电网 +6」扩容。' },
  graduation: { icon: '✦', title: '新手指导完成', body: '已掌握核心守望循环！后续新敌人与 Lv3 专精登场时会用轻卡片提示。' },
});

/**
 * 3-wave progressive onboarding state machine + non-blocking edge tip cards.
 */
export class TutorialController {
  constructor(storage = null) {
    this.storage = storage;
    this.reset('stage-1');
  }

  isCompleted() {
    if (!this.storage) return false;
    try {
      return this.storage.getItem(TUTORIAL_STORAGE_KEY) === 'done';
    } catch {
      return false;
    }
  }

  #setCompleted(done) {
    if (!this.storage) return;
    try {
      if (done) this.storage.setItem(TUTORIAL_STORAGE_KEY, 'done');
      else this.storage.removeItem(TUTORIAL_STORAGE_KEY);
    } catch {}
  }

  pickStarterPads(game) {
    if (!game?.pads?.length) return [1, 3];
    const occupied = new Set((game.towers || []).map((t) => t.pad));
    const empty = game.pads.filter((p) => !occupied.has(p.id));
    if (!empty.length) return [];
    const pts = game.paths?.[0]?.points || game.map?.paths?.[0]?.points || [];
    const anchor = pts[Math.min(2, Math.floor(pts.length * 0.35))] || pts[0] || { x: 0, z: 0 };
    return empty
      .slice()
      .sort((a, b) => Math.hypot(a.x - anchor.x, a.z - anchor.z) - Math.hypot(b.x - anchor.x, b.z - anchor.z))
      .slice(0, 2)
      .map((p) => p.id);
  }

  pickFactoryPads(game) {
    if (!game?.pads?.length) return [];
    const occupied = new Set((game.towers || []).map((t) => t.pad));
    const empty = game.pads.filter((p) => !occupied.has(p.id));
    if (!empty.length) return [];
    const lh = game.lighthouse || game.map?.lighthouse || { x: 0, z: 0 };
    return empty
      .slice()
      .sort((a, b) => Math.hypot(a.x - lh.x, a.z - lh.z) - Math.hypot(b.x - lh.x, b.z - lh.z))
      .slice(0, 2)
      .map((p) => p.id);
  }

  reset(levelId = 'stage-1', { force = false, game = null } = {}) {
    this.seenTips = new Set();
    this.activeTip = null;
    this.tipTimer = 0;
    this.banner = null;
    this.bannerTimer = 0;
    this.gridHelpTimer = 0;
    this.warning = false;
    this.keeperMoved = false;
    this.keeperHealed = false;
    this.skillUsed = false;
    this.wave3Prepared = false;

    const skipCompleted = !force && this.isCompleted();
    this.guideActive = !skipCompleted && levelId === 'stage-1';
    this.dismissed = !this.guideActive;
    this.stage = this.guideActive ? 'build-first' : 'done';
    this.stepLabel = this.guideActive ? '1/3 · 建塔布防' : '';
    this.highlightPads = this.guideActive ? this.pickStarterPads(game) : [];
    this.highlightSelector = this.guideActive ? '#dock-toggle' : null;
    if (this.guideActive) {
      this.banner = '敌人即将来袭！点左下角「建造器械」（或按 Shift）选海岸弩炮，点击高亮空基座安装';
    }
  }

  getHighlightSelector({ dockExpanded = false, buildType = null, selected = null } = {}) {
    if (!this.guideActive) {
      if (this.gridHelpTimer > 0) return dockExpanded ? '.build-card[data-type="relay"]' : '#expand';
      return null;
    }
    if (this.warning && this.highlightSelector) return this.highlightSelector;
    if (this.stage === 'build-first') {
      if (!dockExpanded) return '#dock-toggle';
      if (!buildType) return '.build-card[data-type="gun"]';
      if (selected !== null) return '#selection [data-action="install"]';
      return null;
    }
    if (this.stage === 'wave2-factory') {
      if (!dockExpanded) return '#dock-toggle';
      if (buildType !== 'factory') return '.build-card[data-type="factory"]';
      if (selected !== null) return '#selection [data-action="install"]';
      return null;
    }
    if (this.stage === 'wave3-relay') {
      if (!dockExpanded) return '#dock-toggle';
      if (buildType !== 'relay') return '.build-card[data-type="relay"]';
      if (selected !== null) return '#selection [data-action="install"]';
      return null;
    }
    return this.highlightSelector;
  }

  dismissGuide(persist = true) {
    if (persist) this.#setCompleted(true);
    this.dismissed = true;
    this.guideActive = false;
    this.stage = 'done';
    this.stepLabel = '';
    this.warning = false;
    this.banner = null;
    this.bannerTimer = 0;
    this.gridHelpTimer = 0;
    this.highlightPads = [];
    this.highlightSelector = null;
  }

  restartGuide(game = null) {
    this.#setCompleted(false);
    this.reset('stage-1', { force: true, game });
  }

  onAction(action, game, payload = null) {
    if (!this.guideActive) return;

    // Universal keeper survival teaching across Waves 1-3
    if (action === 'keeperLowHp') {
      this.warning = true;
      this.highlightSelector = '#tower-label';
      this.banner = '小人血量危急（≤15）！快用 WASD 躲进灯塔补血，0 血会白扣 20 零件！';
      this.bannerTimer = 0;
      return;
    }
    if (action === 'keeperHeal') {
      if (this.warning || !this.keeperHealed) {
        this.warning = false;
        this.keeperHealed = true;
        this.highlightSelector = null;
        this.banner = '漂亮！躲进灯塔就能安全补血，补满随时再出战';
        this.bannerTimer = 3.6;
      }
      return;
    }
    if (action === 'keeperDown') {
      this.warning = true;
      this.highlightSelector = null;
      this.banner = '小人倒下扣了 20 零件！2 秒后在灯塔复活，下次血量 ≤15 记得提前躲回灯塔';
      this.bannerTimer = 4.5;
      return;
    }

    if (action === 'keeperOut' && this.stage === 'wave1-keeper' && !this.keeperMoved) {
      this.keeperMoved = true;
      this.warning = false;
      this.banner = '做得好！小人会自动挥棍造成伤害与轻微踉跄，但挡不住怪物，注意灵活游走';
      this.bannerTimer = 4.0;
      return;
    }

    if (action === 'build') {
      if (this.stage === 'build-first') {
        this.stage = 'start-wave1';
        this.stepLabel = '1/3 · 开启涨潮';
        this.highlightPads = [];
        this.highlightSelector = '#next';
        this.banner = '防线已就位！点灯塔上方「准备好，迎接下一波潮水」开启第 1 波涨潮';
        this.bannerTimer = 0;
        return;
      }
      if (this.stage === 'wave2-factory') {
        if (payload?.tower?.type === 'factory' || game?.factoryBuilt) {
          this.stage = 'start-wave2';
          this.stepLabel = '2/3 · 开启涨潮';
          this.highlightPads = [];
          this.highlightSelector = '#next';
          this.banner = '零件厂已就位！点击开启第 2 波涨潮（本波留意小人血量，残血回灯塔补血）';
          this.bannerTimer = 0;
        } else {
          this.highlightPads = this.pickFactoryPads(game);
        }
        return;
      }
      if (this.stage === 'wave3-relay') {
        if (payload?.tower?.type === 'relay') {
          this.stage = 'wave3-grid';
          this.stepLabel = '3/3 · 认识电网';
          this.highlightPads = [];
          this.highlightSelector = '#load-box';
          this.banner = game.hp < 100
            ? '看顶部「电网负载」上限已 +3！中继站不占电还能扩容，专供高耗电的电弧塔；灯塔受损可点顶部修复，随后开启第 3 波'
            : '看顶部「电网负载」上限已 +3！中继站不占电还能扩容，专供电弧塔等主力；点左侧来怪预告或直接开启第 3 波';
          this.bannerTimer = 0;
        } else {
          this.highlightPads = this.pickFactoryPads(game);
        }
        return;
      }
    }

    if (action === 'start') {
      this.warning = false;
      if (game.wave === 1 && (this.stage === 'build-first' || this.stage === 'start-wave1')) {
        this.stage = 'wave1-keeper';
        this.stepLabel = '1/3 · 操控小人';
        this.highlightPads = [];
        this.highlightSelector = null;
        this.banner = '第 1 波涨潮：用 WASD / 方向键操控小人外出补刀，站怪前面会被推走，残血记得躲回灯塔！';
        this.bannerTimer = 0;
        return;
      }
      if (game.wave === 2) {
        this.stage = 'wave2-combat';
        this.stepLabel = '2/3 · 保人 & 技能';
        this.highlightPads = [];
        this.highlightSelector = game.level?.overdriveDisabled ? '#beam' : '#overdrive';
        this.banner = '第 2 波涨潮：小人残血（≤15）务必躲回灯塔补血（0血扣20零件）；也可按 O 开「守望超频」';
        this.bannerTimer = 0;
        return;
      }
      if (game.wave === 3) {
        this.stage = 'wave3-final';
        this.stepLabel = '3/3 · 毕业实战';
        this.highlightPads = [];
        this.highlightSelector = null;
        this.banner = '第 3 波毕业实战：自由搭配防线、灯塔技能与小人拉扯回血，赢下本波即完成指导！';
        this.bannerTimer = 4.5;
        return;
      }
    }

    if ((action === 'overdrive' || action === 'beam' || action === 'strike') && this.stage === 'wave2-combat' && !this.skillUsed) {
      this.skillUsed = true;
      if (!this.warning) {
        this.highlightSelector = null;
        this.banner = '灯塔守望之力已激活！火力与控制瞬间拉满';
        this.bannerTimer = 3.2;
      }
      return;
    }

    if ((action === 'repair' || action === 'upgrade' || action === 'forecast') && this.stage === 'wave3-lighthouse') {
      this.wave3Prepared = true;
      this.stage = 'start-wave3';
      this.stepLabel = '3/3 · 毕业实战';
      this.highlightSelector = '#next';
      this.banner = '准备完毕！开启第 3 波毕业实战，综合运用防线、零件厂与小人拉扯赢下本波';
      this.bannerTimer = 0;
      return;
    }

    if ((action === 'gridAck' || action === 'repair' || action === 'upgrade' || action === 'forecast') && this.stage === 'wave3-grid') {
      this.wave3Prepared = true;
      this.stage = 'start-wave3';
      this.stepLabel = '3/3 · 毕业实战';
      this.highlightSelector = '#next';
      this.banner = '已掌握电网扩容！点击开启第 3 波毕业实战，综合运用防线、零件厂与小人拉扯';
      this.bannerTimer = 0;
      return;
    }

    if (action === 'clear') {
      this.warning = false;
      if (game.wave === 1) {
        if (!game.factoryBuilt) {
          this.stage = 'wave2-factory';
          this.stepLabel = '2/3 · 零件厂经营';
          this.highlightPads = this.pickFactoryPads(game);
          this.highlightSelector = '#dock-toggle';
          this.banner = '零件厂不打怪，但每守完一波都会自动产零件（8→24→48→80），建议造在安全后排！';
        } else {
          this.stage = 'start-wave2';
          this.stepLabel = '2/3 · 开启涨潮';
          this.highlightPads = [];
          this.highlightSelector = '#next';
          this.banner = '零件厂已运转！点击开启第 2 波涨潮（本波留意小人血量，残血回灯塔补血）';
        }
        this.bannerTimer = 0;
        return;
      }
      if (game.wave === 2) {
        if (!game.towers?.some((t) => t.type === 'relay')) {
          this.stage = 'wave3-relay';
          this.stepLabel = '3/3 · 中继站扩容';
          this.highlightPads = this.pickFactoryPads(game);
          this.highlightSelector = '#dock-toggle';
          this.banner = '中继站不耗电，反而能给电网扩容 +3 电力（供高耗电的电弧塔使用）！点高亮空基座装 1 座中继站';
          this.bannerTimer = 0;
          return;
        }
        this.stage = 'wave3-lighthouse';
        this.stepLabel = '3/3 · 修复与策略';
        this.highlightPads = [];
        this.bannerTimer = 0;
        if (game.hp < 100) {
          this.highlightSelector = '#repair';
          this.banner = '灯塔受损了！点顶部「修复灯塔」（30 零件 +15%），再看左侧来怪预告升级或搭配渔网/迫击炮';
        } else {
          this.highlightSelector = '#enemy-forecast';
          this.banner = '先看左侧来怪预告搭配渔网/迫击炮，点已有器械可升级；灯塔受损时可随时花 30 零件修复';
        }
        return;
      }
      if (game.wave >= 3) {
        this.#setCompleted(true);
        this.guideActive = false;
        this.stage = 'done';
        this.stepLabel = '';
        this.banner = null;
        this.bannerTimer = 0;
        this.highlightPads = [];
        this.highlightSelector = null;
        this.warning = false;
        this.showTip('graduation');
      }
    }
  }

  checkTips(game, eventType = null, eventData = null) {
    if (eventType === 'inspect') {
      if (['relay', 'arc', 'net', 'factory'].includes(eventData?.type)) {
        this.showTip(eventData.type);
      }
      return;
    }
    if (eventType === 'loadBlocked') {
      this.showTip('gridFull');
      this.gridHelpTimer = 4.5;
      return;
    }
    if (eventType === 'build' && eventData?.tower?.type === 'factory') {
      this.showTip('factory');
      return;
    }
    if (eventType === 'upgrade' && eventData?.level === 2) {
      this.showTip('branch');
      return;
    }
    if (game.wave < 4 && game.levelId === 'stage-1') return;

    if (game.isNight?.(game.wave) && game.phase === 'wave') {
      this.showTip('night');
    }
    for (const e of game.enemies) {
      if (!e.resolved && TIP_CARDS[e.kind]) {
        this.showTip(e.kind);
      }
    }
  }

  showTip(key) {
    if (this.seenTips.has(key) || !TIP_CARDS[key]) return;
    this.seenTips.add(key);
    this.activeTip = { key, ...TIP_CARDS[key] };
    this.tipTimer = 4.5;
  }

  tick(dt) {
    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) {
        this.bannerTimer = 0;
        this.banner = null;
        this.warning = false;
      }
    }
    if (this.gridHelpTimer > 0) {
      this.gridHelpTimer = Math.max(0, this.gridHelpTimer - dt);
    }
    if (this.tipTimer > 0) {
      this.tipTimer -= dt;
      if (this.tipTimer <= 0) {
        this.tipTimer = 0;
        this.activeTip = null;
      }
    }
  }
}
