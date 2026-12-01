import { MODULE_ID } from "../constants.js";

/**
 * Things that work a number of times: once a fight (a Crumple Shell, a Second Heart), so many
 * times a day (a Detox Cycle, Titanium Bones, Rocket Boosters), or again after a cooldown (a Shock
 * Tip's hour, a Synaptic Accelerator's four). One record per thing on the character
 * (flags.<module>.uses.<key>: { n, at, combat }), read against the world clock the way the NOS
 * tanks are: a day is 24 hours of world time from the first use, whoever moves the clock.
 *
 * A rule: { per: "fight" | "day" | "cooldown", max?: uses in the fight or the day (1), cooldown?: seconds }.
 */
export const DAY = 86400;
export const USES_FLAG = "uses";

/**
 * Where a thing stands, pure: { left, max, ready, until }.
 * @param {object|null} rec - { n, at, combat } as kept
 * @param {object} rule
 * @param {object} ctx - { now: world time (seconds), combat: the started fight's id, or null }
 *   Outside a fight, "once a fight" is always there to use.
 */
export function usePlan(rec, rule = {}, { now = 0, combat = null } = {}) {
  const max = Math.max(1, Number(rule.max) || 1);
  const n = Math.max(0, Number(rec?.n) || 0);
  const at = Number(rec?.at);
  if (rule.per === "cooldown") {
    const until = rec && Number.isFinite(at) ? at + (Number(rule.cooldown) || 0) : 0;
    // A clock set back before the use: nothing to wait for.
    const waiting = until > now && at <= now;
    return { left: waiting ? 0 : 1, max: 1, ready: !waiting, until: waiting ? until : 0 };
  }
  if (rule.per === "fight") {
    const used = combat && rec?.combat === combat ? n : 0;
    return { left: Math.max(0, max - used), max, ready: used < max, until: 0 };
  }
  // A day: 24 hours from the first use counted.
  const live = rec && Number.isFinite(at) && at <= now && now < at + DAY;
  const used = live ? n : 0;
  return { left: Math.max(0, max - used), max, ready: used < max, until: live && used >= max ? at + DAY : 0 };
}

/** The record after one more use, pure (null when there's none left to take). */
export function useSpend(rec, rule = {}, { now = 0, combat = null } = {}) {
  const plan = usePlan(rec, rule, { now, combat });
  if (!plan.ready) return null;
  if (rule.per === "cooldown") return { n: 1, at: now };
  if (rule.per === "fight") return { n: (combat && rec?.combat === combat ? Number(rec.n) || 0 : 0) + 1, at: now, combat };
  const live = rec && Number.isFinite(Number(rec.at)) && Number(rec.at) <= now && now < Number(rec.at) + DAY;
  return live ? { n: (Number(rec.n) || 0) + 1, at: Number(rec.at) } : { n: 1, at: now };
}

/** The Round under way, as a mark: the fight's, else three seconds of the world clock. */
export const roundMark = () => (game.combat?.started ? `${game.combat.id}:${game.combat.round}` : `t:${Math.floor((Number(game.time?.worldTime) || 0) / 3)}`);

const ctx = () => ({ now: Number(game.time?.worldTime) || 0, combat: game.combat?.started ? game.combat.id : null });

export const Uses = {
  record(actor, key) {
    return actor?.flags?.[MODULE_ID]?.[USES_FLAG]?.[key] ?? null;
  },

  /** { left, max, ready, until } for a thing on a character. */
  plan(actor, key, rule) {
    return usePlan(this.record(actor, key), rule, ctx());
  },

  /** Take one use. False when there's none left (nothing is written). */
  async spend(actor, key, rule) {
    const next = useSpend(this.record(actor, key), rule, ctx());
    if (!next || !actor) return false;
    await actor.update({ [`flags.${MODULE_ID}.${USES_FLAG}.${key}`]: next });
    return true;
  },

  /** GM or owner: a thing (or, with no key, everything) is ready again. */
  async reset(actor, key = null) {
    if (!actor) return false;
    if (key) await actor.update({ [`flags.${MODULE_ID}.${USES_FLAG}.-=${key}`]: null });
    else await actor.update({ [`flags.${MODULE_ID}.-=${USES_FLAG}`]: null });
    Hooks.callAll(`${MODULE_ID}.refreshUI`);
    return true;
  }
};
