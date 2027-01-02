import { MODULE_ID, LANG } from "../constants.js";
import { Settings } from "../settings.js";
import { Cards } from "../combat/cards.js";
import { Diwako } from "./diwako.js";
import { L, esc } from "../util.js";

/**
 * Poor quality weapons: a Critical Failure on the attack (a natural 1) makes one malfunction, as
 * its Critical Attack Failure Effect says. Told from the roll itself, not the card's picture.
 */

/** CPR's Critical Attack Failure Effects -> our line for each. */
const EFFECTS = { jammed: "Jammed", destroyed: "Destroyed", destroyedBeyondRepair: "BeyondRepair", coinToss: "CoinToss" };

/** Is a weapon poor quality: CPR's own field, or "(Poor" in its name (an older or converted item)? */
export const isPoor = (item) => item?.system?.quality === "poor" || /\(\s*poor\b/i.test(String(item?.name ?? ""));

/**
 * Did an attack roll come up a Critical Failure? The first d10 decides: a natural 1. The die
 * Cyberpunk RED adds after it is marked cprFailure (cprSuccess after a 10), so a 10 that explodes
 * into a 1 is no failure, though a 1 is showing.
 * @param {object} roll - the card's roll (or its saved data)
 */
export function fumbled(roll) {
  const die = roll?.dice?.[0] ?? (roll?.terms ?? []).find((t) => Array.isArray(t?.results));
  const results = die?.results ?? [];
  if (!results.length || (die.faces && Number(die.faces) !== 10)) return false;
  if (results.some((r) => r.cprFailure)) return true;
  const first = results.find((r) => r.active !== false && !r.cprBonus);
  return Number(first?.result) === 1;
}

/** Has this character Fumble Recovery (a Solo's Combat Awareness), as Cyberpunk RED reads it for an attack? */
export function recovers(actor) {
  const roles = actor?.itemTypes?.role ?? [...(actor?.items ?? [])].filter((i) => i.type === "role");
  return roles.some((role) => {
    try {
      return (role.getRoleMods?.("fumbleRecovery", true) ?? []).some((m) => Number(m?.value) >= 1);
    } catch {
      return false;
    }
  });
}

/**
 * Keep a natural 1 from rolling its penalty die, for this one roll: the die takes the 1 as dealt
 * with already. Cyberpunk RED 0.93.2 means to do this for Fumble Recovery and doesn't: it marks
 * the roll (wasCritical), but the penalty is the die's own `red` modifier by now, and that asks
 * nobody. Before the dice; false when the roll isn't one this works on.
 *
 * It only ever keeps a penalty die from being rolled, and adds nothing: on a system that spares
 * the roll itself there's no such die left to stop, so having both changes nothing.
 */
export function spareFumble(roll) {
  const die = roll?.dice?.[0] ?? roll?.terms?.[0];
  if (roll?._evaluated || typeof die?.red !== "function" || Number(die.faces) !== 10) return false;
  const red = die.red;
  Object.defineProperty(die, "red", {
    configurable: true,
    enumerable: false,
    value(...args) {
      for (const r of this.results) if (r.active && r.result === 1) r.cprProcessed = true;
      return red.apply(this, args);
    }
  });
  return true;
}

export const Quality = {
  /** Before the dice: what Fumble Recovery should spare (the setting, on until the system does it itself). */
  preRoll(actor, roll) {
    return !!Settings.get("fumbleRecoveryFix") && recovers(actor) && spareFumble(roll);
  },

  /** What a poor weapon does on this attack: { effect, item, actor }, or null when nothing goes wrong. */
  check(message, a) {
    if (a?.kind !== "attack" || !Settings.get("arsenalPoorCheck") || Diwako.owns("poorCheck")) return null;
    // The token's own actor: a mook's gun may be on its token alone.
    const scene = message.speaker?.scene ? game.scenes?.get(message.speaker.scene) : canvas?.scene;
    const onToken = (scene?.tokens?.get(a.tokenId) ?? canvas?.tokens?.get?.(a.tokenId))?.actor;
    const actor = onToken?.id === a.actorId ? onToken : game.actors?.get(a.actorId);
    const item = actor?.items?.get(a.itemId);
    if (!isPoor(item) || !fumbled(message.rolls?.[0]) || recovers(actor)) return null;
    return { effect: EFFECTS[item.system?.critFailEffect] ? item.system.critFailEffect : "jammed", item, actor };
  },

  /** An attack's dice have landed (the roller's client): say what went wrong, to whoever saw the roll. */
  async onCard(message, a) {
    const bad = this.check(message, a);
    if (!bad) return null;
    const { effect, item, actor } = bad;
    const data = { name: esc(actor.name), weapon: esc(item.name) };
    return Cards.post({
      actor,
      kicker: L(`${LANG}.Arsenal.Poor.Kicker`),
      title: L(`${LANG}.Arsenal.Poor.Title`, data),
      img: item.img ?? null,
      tone: "red",
      body: `<p>${L(`${LANG}.Arsenal.Poor.${EFFECTS[effect]}`, data)}</p>`,
      buttons: effect === "coinToss" ? [{ action: "arsenal-coin", label: L(`${LANG}.Arsenal.Poor.Toss`), icon: "fa-solid fa-coins", owner: true, data: { weapon: item.name } }] : [],
      ...this.reach(message),
      flags: { poor: effect }
    });
  },

  /** Who the attack's card was for: the same whisper, and a blind roll's result the GMs' alone. Null: everyone. */
  audience(message) {
    if (message.blind) return Cards.gms();
    const to = [...(message.whisper ?? [])].map((u) => u?.id ?? u);
    if (!to.length) return null;
    // Foundry shows a whisper to its author too: what follows from it is theirs as well, whoever posts it.
    const author = message.author?.id ?? message.author;
    return author && !to.includes(author) ? [...to, author] : to;
  },

  /** The same, as Cards.post takes it: what a blind roll came to isn't for the one who rolled it either. */
  reach(message) {
    return message ? { whisper: this.audience(message), gmOnly: !!message.blind } : {};
  },

  /**
   * A die rolled because of a card (`message`), in chat: with its dice when the card was everyone's. Kept from
   * the table, the card alone, since a whisper with dice says something was rolled.
   */
  async sayRoll(message, roll, { actor = null, flavor = "" } = {}) {
    if (message && this.audience(message)) return Cards.post({ actor, title: flavor, body: await roll.render(), ...this.reach(message) });
    return roll.toMessage({ speaker: ChatMessage.getSpeaker({ actor }), flavor });
  },

  /** The coin, for a weapon whose failure is a coin toss: thrown in the open. What each side means is the table's (its card says). */
  async toss(btn, actor, message = null) {
    btn.disabled = true;
    const roll = await new Roll("1d2").evaluate();
    const side = L(`${LANG}.Arsenal.Poor.${roll.total === 1 ? "Heads" : "Tails"}`);
    return Cards.post({
      actor, kicker: L(`${LANG}.Arsenal.Poor.Kicker`), title: L(`${LANG}.Arsenal.Poor.Tossed`, { side, weapon: esc(btn.dataset.weapon ?? "") }), tone: "yellow",
      whisper: message ? this.audience(message) : null, flags: { coin: roll.total === 1 ? "heads" : "tails" }
    });
  }
};

