import { MODULE_ID, LANG, FLAGS } from "../constants.js";
import { Compat } from "../compat.js";
import { L, esc } from "../util.js";

/**
 * Checking a character's Active Effects. An effect can outlive what caused it: the marker a
 * Critical Injury puts on the token when the injury's item was taken off while no GM's client was
 * there to tidy up, an effect that came along with a condition since removed, an effect whose
 * source was deleted. Cyberpunk RED's sheet only offers its delete button on effects whose source
 * is the character itself, so such a leftover can't be removed there.
 *
 * - Every effect gets a state: fine, left behind (and why), run out, or an item's own.
 * - The GM's client removes what's left behind when the world loads, and from a "Check effects"
 *   window on the sheet's Effects tab, which also deletes any single effect.
 * - On that tab the GM gets a delete button on every effect of the character's that lacks one.
 *
 * What reads plain data is pure (the tests import it).
 */

/**
 * The state of one effect.
 * @param {object} e - { id, origin, duration: { seconds, startTime }, flags, onItem: the item's name when the effect lives on an item }
 * @param {object} ctx - { itemIds: Set of the actor's item ids, effectIds: Set of its own effects' ids, now: world time,
 *   own: uuids that mean "the character itself", resolves: (uuid) => does it still exist }
 * @returns {{ state: "ok"|"orphan"|"expired"|"item", reason: string|null }}
 */
export function stateOf(e, { itemIds = new Set(), effectIds = new Set(), now = 0, own = [], resolves = () => true } = {}) {
  if (e.onItem) return { state: "item", reason: null };
  const f = e.flags?.[MODULE_ID] ?? {};
  if (f[FLAGS.item] && !itemIds.has(f[FLAGS.item])) return { state: "orphan", reason: "injury" };
  if (f[FLAGS.alsoOf] && !effectIds.has(f[FLAGS.alsoOf])) return { state: "orphan", reason: "also" };
  if (e.origin && !own.includes(e.origin) && !resolves(e.origin)) return { state: "orphan", reason: "source" };
  const secs = Number(e.duration?.seconds) || 0;
  const start = Number(e.duration?.startTime);
  if (secs > 0 && Number.isFinite(start) && start + secs <= now) return { state: "expired", reason: "time" };
  return { state: "ok", reason: null };
}

/** Which states are safe to clear without asking: what was left behind, and what has run out. */
export const stale = (row) => row.state === "orphan" || row.state === "expired";

export const EffectsCheck = {
  init() {
    Hooks.on("renderActorSheet", (sheet, html) => {
      try {
        this.decorate(sheet, html);
      } catch (err) {
        console.warn(`${MODULE_ID} | effects check`, err);
      }
    });
  },

  /** The GM's client, as the world loads: clear what was left behind on everyone. */
  async ready() {
    if (!Compat.isActiveGM) return 0;
    let n = 0;
    for (const actor of this.actors()) {
      try {
        n += (await this.purge(actor, { expired: false })).length;
      } catch (err) {
        console.warn(`${MODULE_ID} | effects check: ${actor.name}`, err);
      }
    }
    if (n) ui.notifications?.info(L(`${LANG}.Effects.Swept`, { n }));
    return n;
  },

  actors() {
    const out = [...(game.actors ?? [])];
    for (const scene of game.scenes ?? []) for (const tok of scene.tokens ?? []) if (!tok.actorLink && tok.actor) out.push(tok.actor);
    return out;
  },

  _exists(uuid) {
    try {
      return !!fromUuidSync(uuid);
    } catch {
      return false;
    }
  },

  /** Every effect that applies to an actor (its own, and its items'), with its state. */
  report(actor) {
    if (!actor) return [];
    const items = [...(actor.items ?? [])];
    const ctx = {
      itemIds: new Set(items.map((i) => i.id)),
      effectIds: new Set([...(actor.effects ?? [])].map((e) => e.id)),
      now: Number(game.time?.worldTime) || 0,
      own: [actor.uuid, actor.token?.uuid, actor.prototypeToken?.uuid].filter(Boolean),
      resolves: (uuid) => this._exists(uuid)
    };
    const row = (e, item = null) => {
      const s = stateOf({ id: e.id, origin: e.origin, duration: e.duration, flags: e.flags, onItem: item?.name ?? null }, ctx);
      return { id: e.id, uuid: e.uuid, name: e.name, img: e.img, disabled: !!e.disabled, source: item?.name ?? actor.name, ...s, changes: (e.changes ?? []).length };
    };
    return [...[...(actor.effects ?? [])].map((e) => row(e)), ...items.flatMap((i) => [...(i.effects ?? [])].map((e) => row(e, i)))];
  },

  /**
   * GM: remove an actor's effects that no longer apply.
   * @param {object} [o] - { expired: also the ones that ran out (default true) }
   * @returns {Promise<string[]>} the names removed
   */
  async purge(actor, { expired = true } = {}) {
    if (!game.user?.isGM || !actor) return [];
    const gone = this.report(actor).filter((r) => r.state === "orphan" || (expired && r.state === "expired"));
    if (!gone.length) return [];
    await actor.deleteEmbeddedDocuments("ActiveEffect", gone.map((r) => r.id));
    return gone.map((r) => r.name);
  },

  /** GM: delete one of an actor's own effects, whatever its state. */
  async remove(actor, effectId) {
    if (!game.user?.isGM || !actor?.effects?.get?.(effectId)) return false;
    await actor.deleteEmbeddedDocuments("ActiveEffect", [effectId]);
    return true;
  },

  _stateText(r) {
    if (r.state === "orphan") return L(`${LANG}.Effects.Reason.${r.reason}`);
    if (r.state === "expired") return L(`${LANG}.Effects.Reason.time`);
    if (r.state === "item") return L(`${LANG}.Effects.Reason.item`, { item: esc(r.source) });
    return L(`${LANG}.Effects.Reason.${r.disabled ? "off" : "ok"}`);
  },

  /** GM: the window. Every effect on the character, what state it's in, a bin for each of the character's own, and a button for the leftovers. */
  async open(actor) {
    if (!game.user?.isGM || !actor) return null;
    const rows = this.report(actor);
    const n = rows.filter(stale).length;
    const list = rows.length
      ? rows.map((r) => `<li class="ncm-fxc-row is-${r.state}" data-effect="${r.id}">
          <img src="${esc(r.img ?? "icons/svg/aura.svg")}" alt="">
          <span class="ncm-fxc-name">${esc(r.name)}</span>
          <span class="ncm-fxc-state">${this._stateText(r)}</span>
          ${r.state === "item" ? "" : `<a class="ncm-fxc-del" data-effect="${r.id}" data-tooltip="${L(`${LANG}.Effects.Delete`)}" aria-label="${L(`${LANG}.Effects.Delete`)}"><i class="fa-solid fa-trash-can"></i></a>`}
        </li>`).join("")
      : `<li class="ncm-fxc-none">${L(`${LANG}.Effects.None`)}</li>`;
    const pick = await Compat.DialogV2.wait({
      window: { title: L(`${LANG}.Effects.Title`, { name: actor.name }) },
      classes: ["neon-combat"],
      content: `<p class="hint">${L(`${LANG}.Effects.Hint`)}</p><ol class="ncm-fxc">${list}</ol>`,
      render: (event, arg) => {
        const root = arg instanceof HTMLElement ? arg : arg?.element ?? event?.target ?? null;
        for (const a of root?.querySelectorAll?.(".ncm-fxc-del") ?? []) {
          a.addEventListener("click", async (ev) => {
            ev.preventDefault();
            if (await this.remove(actor, a.dataset.effect)) a.closest("li")?.remove();
          });
        }
      },
      buttons: [
        ...(n ? [{ action: "purge", label: L(`${LANG}.Effects.Purge`, { n }), icon: "fa-solid fa-broom", default: true }] : []),
        { action: "close", label: L(`${LANG}.Effects.Close`), icon: "fa-solid fa-check", default: !n }
      ],
      rejectClose: false
    });
    if (pick !== "purge") return [];
    const gone = await this.purge(actor);
    if (gone.length) ui.notifications?.info(L(`${LANG}.Effects.Purged`, { name: actor.name, list: gone.join(", ") }));
    return gone;
  },

  /** The GM's additions to the sheet's Effects tab: a bin on each of the character's own effects that has none, and the check. */
  decorate(sheet, html) {
    const actor = sheet.actor ?? sheet.document;
    if (!game.user?.isGM || !actor?.effects) return;
    const root = html instanceof HTMLElement ? html : html?.[0];
    const list = root?.querySelector?.(".effects-list");
    if (!list || list.dataset.ncmEffects) return;
    list.dataset.ncmEffects = "1";
    for (const row of list.querySelectorAll("li.effect[data-effect-id]")) {
      const actions = row.querySelector(".effect-actions");
      const effect = [...actor.effects].find((e) => e.uuid === row.dataset.effectId);
      if (!effect || !actions || actions.querySelector('[data-action="delete"]')) continue;
      const a = document.createElement("a");
      a.className = "ncm-effect-delete";
      a.dataset.tooltip = L(`${LANG}.Effects.Delete`);
      a.setAttribute("aria-label", L(`${LANG}.Effects.Delete`));
      a.innerHTML = '<i class="fas fa-trash-can"></i>';
      a.addEventListener("click", async (ev) => {
        ev.preventDefault();
        ev.stopPropagation();
        const ok = await Compat.DialogV2.confirm({ window: { title: L(`${LANG}.Effects.Delete`) }, content: `<p>${L(`${LANG}.Effects.Confirm`, { effect: esc(effect.name), name: esc(actor.name) })}</p>`, rejectClose: false });
        if (ok) await this.remove(actor, effect.id);
      });
      actions.append(a);
    }
    const controls = list.querySelector(".effect-controls") ?? list;
    const check = document.createElement("a");
    check.className = "ncm-effect-check";
    check.innerHTML = `<i class="fa-solid fa-stethoscope"></i> ${L(`${LANG}.Effects.Check`)}`;
    check.addEventListener("click", (ev) => {
      ev.preventDefault();
      this.open(actor).catch((err) => console.warn(`${MODULE_ID} | effects check`, err));
    });
    controls.append(check);
  }
};
