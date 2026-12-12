import { LEVELS, getLevel } from './levels.js';

export const SAVE_KEY = 'last-beacon-save-v2';
export const SAVE_VERSION = 2;
export const STAR_REWARD_MEDALS = 25;

function defaultLevelEntry(unlocked = false) {
  return {
    unlocked,
    completed: false,
    stars: 0,
    claimedStars: 0,
    bestHp: 0,
    challengeMet: false,
    bestEndlessWave: 0,
  };
}

function createEmptySave() {
  const levels = {};
  LEVELS.forEach((lvl, idx) => {
    levels[lvl.id] = defaultLevelEntry(idx === 0);
  });
  return {
    version: SAVE_VERSION,
    currentLevel: LEVELS[0].id,
    totalStars: 0,
    medals: 0,
    levels,
  };
}

function clampInt(value, min, max, fallback = min) {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, Math.floor(value)));
}

function defaultStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

/**
 * Versioned progression store inspired by SaveManager in djpav/threejs-tower-defense (MIT).
 * Guards against corrupted payloads, schema mismatches, and duplicate star-reward farming.
 */
export class SaveManager {
  constructor(storage = defaultStorage()) {
    this.storage = storage;
    this.data = this.load();
  }

  load() {
    const fresh = createEmptySave();
    if (!this.storage) return fresh;
    try {
      const raw = this.storage.getItem(SAVE_KEY);
      if (!raw) return fresh;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || parsed.version !== SAVE_VERSION) {
        return fresh;
      }
      const next = createEmptySave();
      const rawLevels = parsed.levels && typeof parsed.levels === 'object' ? parsed.levels : {};
      let recomputedStars = 0;
      let recomputedClaimed = 0;
      LEVELS.forEach((lvl, idx) => {
        const src = rawLevels[lvl.id];
        if (!src || typeof src !== 'object') {
          if (idx === 0) next.levels[lvl.id].unlocked = true;
          return;
        }
        const stars = clampInt(src.stars, 0, 3, 0);
        const claimedStars = clampInt(src.claimedStars, 0, stars, stars);
        const completed = src.completed === true || stars > 0;
        const bestHp = clampInt(src.bestHp, 0, 100, 0);
        const bestEndlessWave = clampInt(src.bestEndlessWave, 0, 999, 0);
        const prevCompleted = idx > 0 && next.levels[LEVELS[idx - 1].id]?.completed;
        next.levels[lvl.id] = {
          unlocked: idx === 0 || src.unlocked === true || completed || prevCompleted,
          completed,
          stars,
          claimedStars,
          bestHp,
          challengeMet: src.challengeMet === true,
          bestEndlessWave,
        };
        recomputedStars += stars;
        recomputedClaimed += claimedStars;
      });
      next.totalStars = recomputedStars;
      next.medals = Math.max(
        recomputedClaimed * STAR_REWARD_MEDALS,
        clampInt(parsed.medals, 0, 100000, recomputedClaimed * STAR_REWARD_MEDALS),
      );
      const chosen = getLevel(parsed.currentLevel).id;
      next.currentLevel = next.levels[chosen]?.unlocked ? chosen : LEVELS[0].id;
      return next;
    } catch {
      return fresh;
    }
  }

  save() {
    this.#recomputeTotals();
    if (!this.storage) return false;
    try {
      this.storage.setItem(SAVE_KEY, JSON.stringify(this.data));
      return true;
    } catch {
      return false;
    }
  }

  #recomputeTotals() {
    let stars = 0;
    for (const lvl of LEVELS) {
      stars += this.data.levels[lvl.id]?.stars || 0;
    }
    this.data.totalStars = stars;
  }

  get currentLevel() {
    return getLevel(this.data.currentLevel).id;
  }

  setCurrentLevel(levelId) {
    const lvl = getLevel(levelId);
    if (!this.isUnlocked(lvl.id)) return false;
    this.data.currentLevel = lvl.id;
    this.save();
    return true;
  }

  isUnlocked(levelId) {
    return !!this.data.levels[getLevel(levelId).id]?.unlocked;
  }

  getLevelProgress(levelId) {
    const id = getLevel(levelId).id;
    return { ...(this.data.levels[id] || defaultLevelEntry(id === LEVELS[0].id)) };
  }

  getTotalStars() {
    this.#recomputeTotals();
    return this.data.totalStars;
  }

  getMaxStars() {
    return LEVELS.length * 3;
  }

  getChallengeSupplyBonus(levelId) {
    // Preserve Stage 1 exact classic starting budget (220 parts) so baseline balance stays untouched.
    if (getLevel(levelId).id === 'stage-1') return 0;
    return Math.min(40, Math.floor(this.getTotalStars() / 3) * 10);
  }

  recordVictory(levelId, { hp = 0, stars = 1, challengeMet = false, endlessWave = 0 } = {}) {
    const lvl = getLevel(levelId);
    const entry = this.data.levels[lvl.id] || defaultLevelEntry(true);
    const safeHp = clampInt(hp, 0, 100, 0);
    const safeStars = clampInt(stars, 1, 3, 1);

    const prevStars = entry.stars;
    const prevHp = entry.bestHp;
    const newlyClaimed = Math.max(0, safeStars - entry.claimedStars);
    const medalsDelta = newlyClaimed * STAR_REWARD_MEDALS;

    entry.unlocked = true;
    entry.completed = true;
    entry.stars = Math.max(prevStars, safeStars);
    entry.claimedStars = Math.max(entry.claimedStars, entry.stars);
    entry.bestHp = Math.max(prevHp, safeHp);
    entry.challengeMet = entry.challengeMet || !!challengeMet;
    if (endlessWave > 10) {
      entry.bestEndlessWave = Math.max(entry.bestEndlessWave, clampInt(endlessWave, 10, 999, 10));
    }
    this.data.levels[lvl.id] = entry;
    this.data.medals += medalsDelta;

    let unlockedNext = null;
    const idx = LEVELS.findIndex((l) => l.id === lvl.id);
    if (idx >= 0 && idx + 1 < LEVELS.length) {
      const nextLvl = LEVELS[idx + 1];
      if (!this.data.levels[nextLvl.id].unlocked) {
        this.data.levels[nextLvl.id].unlocked = true;
        unlockedNext = nextLvl.id;
      }
    }

    this.save();
    return {
      newlyClaimed,
      medalsDelta,
      isNewBestStars: entry.stars > prevStars,
      isNewBestHp: entry.bestHp > prevHp,
      unlockedNext,
    };
  }

  recordEndless(levelId, wave) {
    const lvl = getLevel(levelId);
    const entry = this.data.levels[lvl.id];
    if (!entry) return false;
    const safeWave = clampInt(wave, 0, 999, 0);
    if (safeWave > entry.bestEndlessWave) {
      entry.bestEndlessWave = safeWave;
      this.save();
      return true;
    }
    return false;
  }

  clearAll() {
    this.data = createEmptySave();
    if (this.storage) {
      try {
        this.storage.removeItem(SAVE_KEY);
      } catch {}
    }
    this.save();
    return this.data;
  }
}
