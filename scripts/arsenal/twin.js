import { CPR } from "../cpr.js";
import { Rebuilds } from "./rebuilds.js";
import { classify } from "./kinds.js";
import { loadedAmmo } from "./aa.js";

/**
 * A Linked Attack (2070 Item Compendium, Attachments & Mods: Twin-Linked): with two or more Twin-Linked
 * guns in hand, they fire together at one target as a single attack. All in the same fire mode, all
 * explosive or none; the highest DV among them and the wielder's lowest Skill; each spends what it would
 * alone. On a hit the biggest gun's damage is rolled (on Autofire, the highest rating), plus 1 for every
 * d6 the others would have rolled.
 *
 * The attack is the biggest gun's own Cyberpunk RED attack roll, with the weapon's "linked" switch on:
 * what the link changes rides that roll (scripts/arsenal/arsenal.js). What reads plain data here is pure.
 */
export const TWIN = /^twin-?linked\b/i;
export const LINK_SWITCH = "linked";
/** Cyberpunk RED's Autofire ratings for the weapons whose item doesn't carry one. */
const AUTOFIRE = { smg: 3, heavySmg: 3, assaultRifle: 4 };

/** The d6 a damage formula rolls: "5d6" -> 5. */
export function d6Of(formula) {
  let n = 0;
  for (const m of String(formula ?? "").matchAll(/(\d+)d6/gi)) n += Number(m[1]) || 0;
  return n;
}

/** How big a damage formula is, to tell the biggest gun: its dice at their average, and what's added. */
export function damageWeight(formula) {
  const flat = [...String(formula ?? "").matchAll(/([+-])\s*(\d+)(?!\s*d)/gi)].reduce((n, m) => n + (m[1] === "-" ? -1 : 1) * Number(m[2]), 0);
  return d6Of(formula) * 3.5 + flat;
}

/**
 * Can these guns fire as one, and what does the link change? Pure.
 * @param {object} fired - the gun the attack is made with: { id, name, explosive, magazine, rounds, autofire, damage, skill: { name, level } }
 *   (`rounds`: what it spends on this attack; `autofire`: its Autofire rating, 0 without one)
 * @param {object[]} others - the other Twin-Linked guns in hand, the same shape
 * @param {object} [o] - { mode: "single" | "aimed" | "autofire" | "suppressive" }
 * @returns {{ ok: false, why: string, name?: string, rounds?: number, has?: number }
 *   | { ok: true, names: string[], bonus: number, skill: { name, level, drop }, spend: { id, name, rounds }[] }}
 */
export function linkPlan(fired, others = [], { mode = "single" } = {}) {
  const rest = (others ?? []).filter(Boolean);
  if (!fired || !rest.length) return { ok: false, why: "alone" };
  // One attack at one target: Suppressive Fire has none.
  if (mode === "suppressive") return { ok: false, why: "suppressive" };
  const auto = mode === "autofire";
  const noAuto = auto ? [fired, ...rest].find((w) => !(Number(w.autofire) > 0)) : null;
  if (noAuto) return { ok: false, why: "mode", name: noAuto.name };
  const odd = rest.find((w) => !!w.explosive !== !!fired.explosive);
  if (odd) return { ok: false, why: "mixed", name: odd.name };
  const empty = rest.find((w) => (Number(w.magazine) || 0) < (Number(w.rounds) || 1));
  if (empty) return { ok: false, why: "empty", name: empty.name, rounds: Number(empty.rounds) || 1, has: Number(empty.magazine) || 0 };
  // The damage rolled is the biggest gun's, so the attack is made with that one.
  const size = (w) => (auto ? Number(w.autofire) || 0 : damageWeight(w.damage));
  const bigger = rest.filter((w) => size(w) > size(fired)).sort((a, b) => size(b) - size(a))[0];
  if (bigger) return { ok: false, why: "bigger", name: bigger.name };
  // On Autofire every gun is fired with the Autofire Skill: nothing to compare.
  const lowest = auto ? fired.skill : [fired, ...rest].map((w) => w.skill).reduce((a, b) => ((Number(b?.level) || 0) < (Number(a?.level) || 0) ? b : a), fired.skill);
  const drop = auto ? 0 : (Number(lowest?.level) || 0) - (Number(fired.skill?.level) || 0);
  return {
    ok: true,
    names: rest.map((w) => w.name),
    bonus: rest.reduce((n, w) => n + (auto ? 2 : d6Of(w.damage)), 0),
    skill: { name: lowest?.name ?? "", level: Number(lowest?.level) || 0, drop },
    spend: rest.map((w) => ({ id: w.id, name: w.name, rounds: Number(w.rounds) || 1 }))
  };
}

export const Twin = {
  /** Does a weapon carry a Twin-Linked? */
  has(item, actor = item?.actor) {
    return Rebuilds.upgradesOf(item, actor).some((u) => TWIN.test(String(u.name ?? "").trim()));
  },

  /** The other Twin-Linked guns a character has in hand. */
  partners(actor, item) {
    return [...(actor?.items ?? [])].filter((i) => i.id !== item?.id && i.type === "weapon" && i.system?.equipped === "equipped" && i.system?.isRanged !== false && this.has(i, actor));
  },

  /** A gun as linkPlan reads it, for this roll. */
  describe(actor, item, roll, mode) {
    const s = item?.system ?? {};
    let rounds = mode === "autofire" ? 10 : 1;
    try {
      if (typeof item?.bulletConsumption === "function") rounds = Number(item.bulletConsumption(roll)) || rounds;
    } catch {
      /* the system's own count stands */
    }
    let damage = String(s.damage ?? "");
    try {
      if (typeof item?.getWeaponDamage === "function") damage = String(item.getWeaponDamage() ?? damage);
    } catch {
      /* the item's own number */
    }
    const skill = String(s.weaponSkill ?? "");
    return {
      id: item.id,
      name: item.name,
      explosive: !!classify(item, loadedAmmo(item, actor), Rebuilds.upgradesOf(item, actor)).explosive,
      magazine: Number(s.magazine?.value) || 0,
      rounds,
      autofire: Number(s.fireModes?.autoFire) || AUTOFIRE[String(s.weaponType ?? "")] || 0,
      damage,
      skill: { name: skill, level: Number(CPR.skill(actor, skill)?.system?.level) || 0 }
    };
  },

  /** The link for an attack made with this gun (see linkPlan). */
  plan(actor, item, roll, mode) {
    return linkPlan(this.describe(actor, item, roll, mode), this.partners(actor, item).map((p) => this.describe(actor, p, roll, mode)), { mode });
  }
};
