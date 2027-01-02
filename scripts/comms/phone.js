import { MODULE_ID, LANG } from "../constants.js";
import { Compat } from "../compat.js";
import { Hub } from "../hub/hub.js";
import { L, esc } from "../util.js";

export const NCM_ID = "night-city-messenger";

/** Comms Jam (a quickhack): no calls out. */
export const jammed = (actor) => !!actor?.statuses?.has?.("qhCommsJam");

/**
 * Holocalls are Night City Messenger's (christinophrappuccino, MIT, 2.1+): its numbers, call
 * screen, voicemail, call logs and networks. This module only gives it more ways in: the Actors
 * directory, sheet headers, map pins and the Biomon Link. Calls go through NCM's public api v2
 * (calls.place); a number is read through its macro helper, since api v2 has no lookup yet.
 *
 * NCM decides who can be reached (its networks and dead zones). This module adds two reasons a
 * character can't call out: a Comms Jam, and standing on dead ground on the Night City Map.
 */
export const Phone = {
  /** NCM's api v2, or null when it's off or hasn't started. */
  get api() {
    const m = game.modules.get(NCM_ID);
    return m?.active ? m.api?.v2 ?? null : null;
  },

  /** Is calling on: NCM is up with its Calls feature switched on? */
  get on() {
    try {
      return !!this.api?.features?.has?.("calls");
    } catch {
      return false;
    }
  },

  /** The number a character answers on (theirs, or the directory contact played by them), or "". */
  async numberOf(actor) {
    if (!actor) return "";
    const nc = game.nightcity;
    try {
      const own = nc?.messenger?.getNumber?.(actor.id) || nc?.callService?.numberOf?.(actor.id);
      if (own) return own;
      if (!game.user.isGM) return "";
      const res = await this.api?.directory?.list?.();
      const contact = res?.ok ? res.data.find((c) => c.actorId === actor.id) : null;
      return (contact && nc?.callService?.numberOfContact?.(contact.id)) || "";
    } catch (err) {
      console.warn(`${MODULE_ID} | couldn't read ${actor.name}'s number from Night City Messenger`, err);
      return "";
    }
  },

  /**
   * Who this user calls as: `as` when they own it; else the token they have selected, if theirs;
   * else (a player) their own character. The GM with nothing picked calls as NCM's operator.
   */
  caller(as = null, { not = null } = {}) {
    const mine = (a) => a && a.isOwner && a.id !== not?.id && ["character", "mook"].includes(a.type);
    if (mine(as)) return as;
    const token = globalThis.canvas?.tokens?.controlled?.[0]?.actor ?? null;
    if (mine(token)) return token;
    if (game.user.isGM) return null;
    return [game.user.character, ...game.actors.filter((a) => a.type === "character")].find(mine) ?? null;
  },

  /** Why a character can't call out, in words, or "" when they can. */
  blocked(actor) {
    if (!actor) return "";
    if (jammed(actor)) return L(`${LANG}.Holocall.Jammed`, { name: actor.name });
    if (Hub.noSignal(actor)) return L(`${LANG}.Holocall.NoSignalAt`, { name: actor.name, where: Hub.whereIs(actor) });
    return "";
  },

  /**
   * Holocall a character through Night City Messenger. Every call that isn't made says why, on screen
   * and in the console (a notification is gone in five seconds); it never throws.
   * @param {Actor} target
   * @param {object} [options] - { as: the actor to call as }
   * @returns {Promise<{ callId, emergency } | null>}
   */
  async call(target, { as = null } = {}) {
    const warn = (text) => {
      ui.notifications.warn(text);
      console.warn(`${MODULE_ID} | no call: ${text}`);
      return null;
    };
    try {
      return await this._call(target, as, warn);
    } catch (err) {
      console.error(`${MODULE_ID} | the call failed`, err);
      return warn(L(`${LANG}.Holocall.Failed`, { name: target?.name ?? "?" }));
    }
  },

  async _call(target, as, warn) {
    if (!this.on) return warn(L(`${LANG}.Holocall.NoMessenger`));
    if (!target) return warn(L(`${LANG}.Holocall.NoOne`));
    const from = this.caller(as, { not: target });
    const why = this.blocked(from);
    if (why) return warn(why);
    const number = await this.numberOf(target);
    if (!number) return warn(L(`${LANG}.Holocall.NoNumber`, { name: target.name }));
    const { refused, ...caller } = await this._callingAs(from);
    if (refused) return warn(refused);
    // (The public api has no way to withhold a number: the messenger's own call service does.)
    const res = caller.anon ? await this._placeWithheld(number, caller) : await this.api.calls.place(number, caller);
    if (!res?.ok) return warn(res?.error || L(`${LANG}.Holocall.Failed`, { name: target.name }));
    return res.data;
  },

  /**
   * How the messenger is to place a call from someone. It needs the caller to have a number. The GM's
   * NPC with none of its own calls as the directory contact linked to it; with no contact either, the
   * GM is asked whether to give it a line, whose number is withheld from whoever it calls.
   * @returns {Promise<object>} { actorId } | { contactId } | { actorId, anon: true } | {} (the operator), or { refused: why not }
   */
  async _callingAs(from) {
    if (!from) return {};
    const own = { actorId: from.id };
    const nc = game.nightcity;
    if (!game.user.isGM || from.hasPlayerOwner) return own;
    const lineOf = () => nc?.messenger?.getNumber?.(from.id) || nc?.callService?.numberOf?.(from.id) || "";
    const number = lineOf();
    const base = game.actors.get(from.id) ?? from;
    if (number) return base.flags?.[MODULE_ID]?.withheldLine === number ? { ...own, anon: true } : own;
    const res = await this.api?.directory?.list?.();
    const contact = res?.ok ? res.data.find((c) => c.actorId === from.id && nc?.callService?.numberOfContact?.(c.id)) : null;
    if (contact) return { contactId: contact.id };
    const svc = nc?.callService;
    if (typeof svc?.suggestNumbers !== "function" || typeof svc.assignNumber !== "function" || typeof svc.placeCall !== "function") return own;
    const ok = await Compat.DialogV2.confirm({
      window: { title: L(`${LANG}.Holocall.WithheldTitle`) },
      content: `<p>${L(`${LANG}.Holocall.WithheldAsk`, { name: esc(from.name) })}</p>`,
      rejectClose: false
    });
    if (!ok) return { refused: L(`${LANG}.Holocall.WithheldNo`, { name: from.name }) };
    const line = svc.suggestNumbers({ count: 1 })[0]?.number;
    const given = line ? await svc.assignNumber({ actorId: from.id, number: line, why: "Neon Combat Manager" }) : null;
    if (!given?.ok) return { refused: L(`${LANG}.Holocall.WithheldFailed`, { name: from.name, why: given?.error ?? "" }).trim() };
    await base.setFlag(MODULE_ID, "withheldLine", lineOf() || line);
    return { ...own, anon: true };
  },

  async _placeWithheld(number, as) {
    const r = await game.nightcity.callService.placeCall(number, as);
    return r?.ok ? { ok: true, data: { callId: r.call?.id ?? null, emergency: !!r.emergency } } : r;
  },

  /** Open a character's phone (their Agent, at its Calls tab); with no one, NCM's own phone button. */
  async open(actor = null) {
    if (!this.on) {
      ui.notifications.warn(L(`${LANG}.Holocall.NoMessenger`));
      return false;
    }
    const nc = game.nightcity;
    if (!actor) {
      if (typeof nc?.openPhone !== "function") return false;
      await nc.openPhone();
      return true;
    }
    if (typeof nc?.openInbox === "function") {
      nc.openInbox(actor.id, null, { filter: "calls" });
      return true;
    }
    const res = await this.api.open.inbox(actor.id);
    if (!res?.ok) ui.notifications.warn(res?.error ?? L(`${LANG}.Holocall.NoMessenger`));
    return !!res?.ok;
  }
};
