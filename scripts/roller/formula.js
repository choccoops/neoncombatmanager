/**
 * Cyberpunk RED 0.93's damage formulas, pure (tests import it). A damage roll is a Foundry roll
 * whose first dice carry a `dmg` marker ("4d6dmg"): it says the dice are damage, and how many of
 * them at what face make a Critical Injury ("dmg" two at the top face, "dmg2>=5", "dmg0" never).
 * The roll's `formula` can only be read, so a change of dice goes through setFormula here.
 */

const MARKER = /dmg\d*(?:[<>=]+\d+)?(?:(?:ab|cd)\d*)*/i;
/** A formula's first dice, with whatever modifies them. */
const FIRST_DICE = /(\d*d\d+)([^\s(){}[\]+\-*/]*)/i;

/** The damage marker a formula carries ("dmg2>=5"), or "". */
export const markerOf = (formula) => MARKER.exec(String(formula ?? ""))?.[0] ?? "";

/** A formula without its damage marker: "4d6dl1dmg + 2" -> "4d6dl1 + 2". */
export const plainFormula = (formula) => String(formula ?? "").replace(MARKER, "");

/** A formula with this marker on its first dice, after what drops or rerolls them (those are done first). */
export function withMarker(formula, marker) {
  const plain = plainFormula(formula);
  return marker ? plain.replace(FIRST_DICE, (dice) => `${dice}${marker}`) : plain;
}

/** The marker for a Critical Injury on two dice showing `face` or better. */
export const critMarker = (face) => `dmg2>=${face}`;

/**
 * Change what a CPR roll is about to roll. The damage marker it carries stays (or `marker` takes its place).
 * @param {object} roll - a CPRRoll, not rolled yet
 * @param {string} formula - with or without a marker
 * @param {{ marker?: string }} [o]
 */
export function setFormula(roll, formula, { marker = markerOf(formula) || markerOf(roll?.formula) } = {}) {
  const next = withMarker(formula, marker);
  roll.terms = roll.constructor.parse(next, roll.data ?? {});
  roll.resetFormula();
  const die = /d\d+/i.exec(next)?.[0];
  if (die) roll.die = die.toLowerCase();
  return next;
}

/**
 * A roll's formula read off the dice it's about to roll. Cyberpunk RED's Autofire swaps a damage roll's dice
 * for 2d6, and up to 0.93.2 left its formula at the weapon's own damage; 0.93.3 writes both.
 */
export function readFormula(roll) {
  roll?.resetFormula?.();
  return roll?.formula;
}

/**
 * Do two dice from these faces up make every face in `faces`? The lowest of them if they run up to
 * the die's top face ([4, 5, 6] of a d6: 4), else null.
 */
export function thresholdOf(faces, sides) {
  const want = [...new Set((faces ?? []).map(Number))].sort((a, b) => a - b);
  if (!want.length || want.at(-1) !== sides || want.length !== sides - want[0] + 1) return null;
  return want[0];
}

/** Settle whether an evaluated damage roll made a Critical Injury, where the marker can't say it. */
export function setCrit(roll, on, faces = null) {
  const term = roll?.dice?.[0];
  if (!term) return;
  (term.options ??= {}).cprDamageIsCrit = !!on;
  for (const r of term.results) {
    if (on && r.active && (!faces || faces.includes(Number(r.result)))) r.cprDamageCrit = true;
    else delete r.cprDamageCrit;
  }
}

/**
 * Take the lowest die of an evaluated damage roll and put another face in its place, as a reroll:
 * the old one stays on the card, crossed out, and the marker looks at the dice again.
 * @returns {{ was: number, now: number }|null}
 */
export function replaceLowest(roll, now) {
  const term = roll?.dice?.[0];
  const low = (term?.results ?? []).filter((r) => r.active).sort((a, b) => a.result - b.result)[0];
  if (!low) return null;
  const was = low.result;
  low.active = false;
  low.rerolled = true;
  term.results.push({ result: now, active: true });
  roll._total = (Number(roll._total) || 0) + now - was;
  for (const r of term.results) delete r.cprDamageCrit;
  term.dmg?.(markerOf(roll.formula) || "dmg");
  roll._readDiceResults?.();
  roll._computeResult?.();
  return { was, now };
}
