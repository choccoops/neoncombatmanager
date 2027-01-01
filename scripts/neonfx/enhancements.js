import { MODULE_ID, FLAGS } from "../constants.js";
import { Compat } from "../compat.js";
import { CPR } from "../cpr.js";
import { Conditions } from "../conditions/engine.js";
import { Registry } from "../conditions/registry.js";
import { countsAs } from "../util.js";

/**
 * Cyberware enhancements with a small rule of their own (2070 Item Compendium, Cyberware): the
 * ones that follow the fight rather than a roll. An enhancement counts while it's fitted to the
 * chrome it enhances and that chrome is installed.
 *   Defenzikov (Kerenzikov)   the first Round of a fight: 2 less damage after armor
 *   Painducer (Pain Editor)   Mortally Wounded, only the Seriously Wounded penalties
 * Their neighbours live where their rule does: Rage Governor in os.js, Soft Landing in the
 * climbing, Spring Joints and a Rangefinder in the arsenal.
 */
export const DEFENZIKOV = "defenzikov";
export const PAINDUCER = "painducer";
const MANAGED = "enhancement";
const QUIET = { [MODULE_ID]: { quiet: true } };

/**
 * How many enhancements of a name are fitted to installed chrome of a name, pure over an actor's
 * items ({ id, name, type, system: { isInstalled, installedItems: { list } } }). A Corpochrome host goes by its
 * base piece's name too (a Knee Mounting in a Kendachi Opti-Blade is in a Popup Melee Weapon).
 */
export function fittedCount(items = [], name, host) {
  const list = [...(items ?? [])];
  const hosts = list.filter((i) => i?.type === "cyberware" && i.system?.isInstalled !== false && (host.test(String(i.name ?? "")) || host.test(countsAs(i))));
  const inside = new Set(hosts.flatMap((h) => h.system?.installedItems?.list ?? []));
  return list.filter((i) => i?.type === "itemUpgrade" && inside.has(i.id ?? i._id) && name.test(String(i.name ?? "").trim())).length;
}

/** Is an enhancement fitted to installed chrome of that name? */
export const fittedTo = (actor, name, host) => fittedCount(actor?.items, name, host) > 0;

/** Soft Landing on both legs: two fitted to Jump Boosters (or one, to a pair kept as a single "Jump Boosters"). */
export function softLanding(items = []) {
  const n = fittedCount(items, /^soft landing\b/i, /jump booster/i);
  return n >= 2 || (n === 1 && fittedCount(items, /^soft landing\b/i, /jump boosters\b/i) === 1);
}

export const Enhancements = {
  _pending: new Map(),

  init() {
    // A fight's first Round begins: Defenzikov.
    Hooks.on("updateCombat", (combat, changed) => {
      // Into Round 1 from the start, not back to it from a later Round.
      if (!Compat.isActiveGM || !("round" in (changed ?? {})) || !combat?.started || Number(combat.round) !== 1 || Number(combat.previous?.round) > 1) return;
      this.firstRound(combat).catch((err) => console.error(`${MODULE_ID} | Defenzikov`, err));
    });
    // Painducer follows the Wound State, and whether it's still fitted.
    Hooks.on("updateActor", (actor, changes) => {
      if (changes?.system?.derivedStats !== undefined || Object.keys(changes ?? {}).some((k) => k.startsWith("system.derivedStats"))) this.queue(actor);
    });
    // Mortally Wounded's own condition coming or going changes what there is to give back.
    const onEffect = (effect) => {
      if (Registry.ofEffect(effect)?.id === "mortallyWounded" && effect.parent?.documentName === "Actor") this.queue(effect.parent);
    };
    Hooks.on("createActiveEffect", onEffect);
    Hooks.on("deleteActiveEffect", onEffect);
    const onItem = (item) => {
      const actor = item?.parent;
      if (actor?.documentName === "Actor" && ["cyberware", "itemUpgrade"].includes(item.type)) this.queue(actor);
    };
    Hooks.on("createItem", onItem);
    Hooks.on("updateItem", onItem);
    Hooks.on("deleteItem", onItem);
  },

  queue(actor) {
    if (!Compat.isActiveGM || !actor) return;
    const key = actor.uuid ?? actor.id;
    clearTimeout(this._pending.get(key));
    this._pending.set(key, setTimeout(() => {
      this._pending.delete(key);
      this.syncPainducer(actor).catch((err) => console.error(`${MODULE_ID} | Painducer for ${actor.name}`, err));
    }, 200));
  },

  /** Round 1: whoever has a Defenzikov in their Kerenzikov takes 2 less after armor until the Round is over. */
  async firstRound(combat) {
    if (Registry.get(DEFENZIKOV)?.disabled) return 0;
    let n = 0;
    const seen = new Set();
    for (const c of combat.combatants ?? []) {
      const actor = c.actor;
      if (!actor || seen.has(actor) || Conditions.has(DEFENZIKOV, actor)) continue;
      seen.add(actor);
      if (!fittedTo(actor, /^defenzikov\b/i, /kerenzikov/i)) continue;
      await Conditions.add(DEFENZIKOV, actor, { managed: MANAGED });
      n++;
    }
    return n;
  },

  /**
   * Mortally Wounded with a Painducer in the Pain Editor: the condition that gives back what
   * Mortally Wounded takes beyond Seriously Wounded (2 of the −4, and the MOVE it lost). It goes when the
   * Wound State changes or the Painducer comes out.
   */
  async syncPainducer(actor) {
    if (!actor || !["character", "mook"].includes(actor.type) || Registry.get(PAINDUCER)?.disabled) return null;
    const want = CPR.woundState(actor) === "mortallyWounded" && fittedTo(actor, /^painducer\b/i, /pain editor/i);
    await Conditions.queued(actor, async () => {
      const mine = Conditions.effects(actor, PAINDUCER).filter((e) => e.getFlag(MODULE_ID, FLAGS.managed) === MANAGED);
      // The MOVE comes back only where Mortally Wounded's condition took it (the Wound State mirror).
      const taken = Conditions.effects(actor, "mortallyWounded").some((e) => (e.changes ?? []).some((ch) => /stats\.move/.test(ch.key)));
      const changes = (Registry.get(PAINDUCER)?.rawChanges ?? []).filter((ch) => taken || !/stats\.move/.test(ch.key));
      if (want && (mine.length || !Conditions.has(PAINDUCER, actor))) await Conditions._add(PAINDUCER, actor, { managed: MANAGED, changes });
      else if (!want && mine.length) await Conditions._delete(actor, mine.map((e) => e.id), QUIET);
    });
    return want;
  }
};
