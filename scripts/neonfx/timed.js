import { MODULE_ID, LANG } from "../constants.js";
import { Compat } from "../compat.js";
import { Cards } from "../combat/cards.js";
import { L, esc, countsAs } from "../util.js";
import { isSwitch } from "./chrome.js";
import { timedDef, runRounds, coolSeconds, stretched } from "./gear-data.js";

/**
 * Chrome whose "(active)" switch runs for a time and then cools down (an Adrenaline Convertor's two
 * Rounds and half an hour; four Rounds with an Adreno-Trigger), and what stretches a running time
 * or shortens a cooldown for any chrome: an Axolotl set on a piece doubles how long it runs; a
 * Newton Module set on one halves its cooldown, a Quantum Tuner everyone else's.
 * A cooldown counts from when the piece was switched on (2070 Item Compendium, Chapter 05).
 * Kept on the character: flags.<module>.timed.<item id>: { until, cool, at } in world time.
 */
const FLAG = "timed";
const ROUND = 3;
const now = () => Number(game.time?.worldTime) || 0;
const all = (actor) => [...(actor?.items ?? [])];

export const Timed = {
  init() {
    Hooks.on("updateWorldTime", () => {
      if (Compat.isActiveGM) this.expire().catch((err) => console.error(`${MODULE_ID} | timed chrome`, err));
    });
  },

  rec(actor, item) {
    return actor?.flags?.[MODULE_ID]?.[FLAG]?.[item?.id] ?? null;
  },

  /** Seconds of cooldown a piece still has to sit out (0: ready). */
  cooling(actor, item) {
    const left = (Number(this.rec(actor, item)?.cool) || 0) - now();
    return timedDef(countsAs(item)) && left > 0 ? left : 0;
  },

  /** A timed piece was switched on: when it stops by itself. */
  async started(actor, item) {
    if (!timedDef(countsAs(item))) return null;
    const rounds = runRounds(all(actor), item.name, countsAs(item));
    await actor.update({ [`flags.${MODULE_ID}.${FLAG}.${item.id}`]: { until: rounds ? now() + rounds * ROUND : 0, cool: 0, at: now() } });
    return rounds;
  },

  /** It was switched off (by hand, or its time ran out): the cooldown, counted from when it was switched on, is kept. */
  async stopped(actor, item) {
    const def = timedDef(countsAs(item));
    if (!def) return 0;
    const cool = coolSeconds(all(actor), item.name, def.cooldown, ROUND, countsAs(item));
    const at = Number(this.rec(actor, item)?.at);
    const from = Number.isFinite(at) && at > 0 && at <= now() ? at : now();
    await actor.update({ [`flags.${MODULE_ID}.${FLAG}.${item.id}`]: { until: 0, cool: cool ? from + cool : 0, at: 0 } });
    return cool;
  },

  /** The active GM, as world time moves: timed pieces whose time is up switch off. */
  async expire() {
    let n = 0;
    for (const actor of game.actors ?? []) {
      for (const [id, rec] of Object.entries(actor.flags?.[MODULE_ID]?.[FLAG] ?? {})) {
        if (!(Number(rec?.until) > 0) || Number(rec.until) > now()) continue;
        const item = actor.items?.get?.(id);
        if (!item) continue;
        for (const e of [...(item.effects ?? [])].filter(isSwitch)) if (!e.disabled) await e.update({ disabled: true });
        await this.stopped(actor, item);
        await Cards.note(actor, `<p>${L(`${LANG}.Gear.TimedOff`, { name: esc(actor.name), chrome: esc(item.name) })}</p>`);
        n++;
      }
    }
    if (n) Hooks.callAll(`${MODULE_ID}.refreshUI`);
    return n;
  },

  /** How long a condition a piece of chrome runs as lasts, in seconds: doubled when an Axolotl is set on one of the names it goes by. */
  seconds(actor, names = [], base = 0) {
    const secs = Number(base) || 0;
    return secs && names.some((n) => stretched(all(actor), n)) ? secs * 2 : secs;
  },

  /** A cooldown for chrome that goes by these names (the piece, its Operating System): the shortest its Newton Modules and Quantum Tuner leave. */
  cooldown(actor, names = [], base = 0) {
    if (!base) return base;
    return Math.min(...(names.length ? names : [""]).map((n) => coolSeconds(all(actor), n, base, ROUND)));
  }
};
