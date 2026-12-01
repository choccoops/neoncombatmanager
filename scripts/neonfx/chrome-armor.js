/**
 * Armor that is chrome (Skin Weave, Subdermal Armor, plating) is Neon Hub's: it keeps the worn armor
 * item, its SP and how it ablates (its api.items.chromeArmor). What two Enhancements on that armor do
 * needs to know what hit, which only the damage being applied knows, so this module tells it:
 *   RangeGuard   a ranged hit that isn't acid ablates the armor 1 less
 *   ThermaSkin   SP11 or lower: fire damage is halved; SP12 or more: its bearer can't be set On Fire
 * Without Neon Hub (or with one that doesn't know them) nothing here does anything.
 */
const HUB = "cpr-neon-hub";

const api = () => {
  const mod = globalThis.game?.modules?.get?.(HUB);
  return mod?.active === false ? null : mod?.api?.items?.chromeArmor ?? null;
};

/** A ThermaSkin's rule for someone: "immune" (can't be set On Fire), "halve" (fire damage halved), or null. */
export function thermaRule(actor) {
  try {
    const rule = api()?.fire?.(actor) ?? null;
    return rule === "immune" || rule === "halve" ? rule : null;
  } catch {
    return null;
  }
}

/** Fire damage after a ThermaSkin on armor of SP11 or lower: half, rounded up. */
export const halved = (damage) => Math.ceil((Number(damage) || 0) / 2);

/**
 * Tell Neon Hub what the damage about to be applied to someone is (for a RangeGuard). Returns what to call
 * once it's applied: it answers how many ablations were cut short.
 */
export function sayHit(actor, { ranged = false, acid = false } = {}) {
  let rec = null;
  try {
    rec = ranged ? api()?.hit?.(actor, { ranged, acid }) ?? null : null;
  } catch {
    rec = null;
  }
  return () => {
    try {
      rec?.done?.();
    } catch {
      /* nothing to take back */
    }
    return Number(rec?.used) || 0;
  };
}

/** Is damage fire, by what's known of the attack behind it: Incendiary ammo, or a flamethrower. */
export const isFire = (a) => !!a && (a.fire === true || String(a.ammoType ?? "").toLowerCase() === "incendiary" || String(a.weapon ?? a.kind ?? "").toLowerCase() === "flamethrower");
