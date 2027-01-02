import { MODULE_ID, SYSTEM_ID, FLAGS, HOOKS, LANG } from "../constants.js";
import { Compat } from "../compat.js";
import { Settings } from "../settings.js";
import { Socket } from "../socket.js";
import { Rights } from "../rights.js";
import { CPR } from "../cpr.js";
import { Registry } from "./registry.js";
import { needsRepair, repairFlags } from "./cpr-flags.js";
import { Cards } from "../combat/cards.js";
import { L, esc } from "../util.js";
import { thermaRule } from "../neonfx/chrome-armor.js";

const { getProperty } = foundry.utils;

/** An effect's changes back in a condition's shape, with CPR's situational flags. */
export function effectChanges(effect) {
  const sit = effect?.flags?.[SYSTEM_ID]?.changes?.situational ?? {};
  return (effect?.changes ?? []).map((ch, i) => {
    const n = Number(ch.value);
    const out = { key: ch.key, value: ch.value !== "" && Number.isFinite(n) ? n : ch.value, situational: !!sit[i]?.isSituational, onByDefault: sit[i]?.onByDefault !== false };
    if (ch.mode !== undefined && ch.mode !== null) out.mode = ch.mode;
    if (ch.priority !== undefined && ch.priority !== null) out.priority = ch.priority;
    return out;
  });
}

/** Options marking our own writes, so the hooks don't run their side effects twice. */
const QUIET = { [MODULE_ID]: { quiet: true } };

/**
 * Neon Conditions: add, remove and query conditions on actors and tokens, and everything that
 * happens around them (Critical Injury items, exclusive groups, drugs wearing off, defeated
 * combatants, chat). Side effects run from the document hooks, so a condition placed through the
 * token HUD, a macro or another module behaves the same as one placed through this API.
 */
export const Conditions = {
  /* ---------------------------------------- */
  /*  Targets                                 */
  /* ---------------------------------------- */

  /** Actors from Actors, Tokens, TokenDocuments, uuids or arrays of them; default: controlled tokens, else your character. */
  actorsOf(entities = null) {
    let list = entities;
    if (list === null || list === undefined) {
      const controlled = canvas?.tokens?.controlled ?? [];
      list = controlled.length ? controlled : game.user.character ? [game.user.character] : [];
    }
    if (!Array.isArray(list) && !(list instanceof Set)) list = [list];
    const out = [];
    for (let e of list) {
      if (typeof e === "string") e = fromUuidSync(e);
      const actor = e?.documentName === "Actor" ? e : e?.actor ?? e?.document?.actor ?? null;
      if (actor && !out.includes(actor)) out.push(actor);
    }
    return out;
  },

  /** The effects carrying a condition (all of ours without an id). */
  effects(actor, idOrName = null) {
    const c = idOrName ? Registry.get(idOrName) : null;
    if (idOrName && !c) return [];
    return (actor?.effects ?? []).filter((e) => {
      const ec = Registry.ofEffect(e);
      return ec && (!c || ec.id === c.id);
    });
  },

  has(idOrName, entity) {
    const c = Registry.get(idOrName);
    if (!c) return false;
    return this.actorsOf(entity).some((a) => this.effects(a, c.id).length > 0 || a.statuses?.has?.(c.id));
  },

  /** Conditions on an actor (resolved, each once). */
  active(entity) {
    const [actor] = this.actorsOf(entity);
    const out = new Map();
    for (const e of actor?.effects ?? []) {
      const c = Registry.ofEffect(e);
      if (c && !out.has(c.id)) out.set(c.id, c);
    }
    return [...out.values()];
  },

  /* ---------------------------------------- */
  /*  One at a time                           */
  /* ---------------------------------------- */

  /** The last job queued for each actor, by uuid (an unlinked token's actor has its own). */
  _queue: new Map(),

  /**
   * Run a job for an actor after the ones already queued for them. Everything that puts on or takes
   * off effects goes through here and reads the actor as its turn comes: two at once would delete
   * the same effect twice, and Foundry refuses the whole batch. A job never waits for its own
   * actor's queue: inside one, use _add, _remove and _delete.
   */
  async queued(actor, fn) {
    // Not ours to write: the GM's client is asked, and queues it there.
    if (!actor.isOwner) return fn();
    const key = actor.uuid;
    const job = (this._queue.get(key) ?? Promise.resolve()).then(fn);
    const settled = job.catch(() => {});
    this._queue.set(key, settled);
    try {
      return await job;
    } finally {
      if (this._queue.get(key) === settled) this._queue.delete(key);
    }
  },

  /**
   * The spare copies of conditions automation put on an actor: the same condition, placed for the same
   * reason (the weather, a Wound State, a trigger, the condition that brought it), more than once. The
   * queue keeps one client from making them; two clients writing at the same moment (the GM's account
   * open twice) can. Every client keeps the same one, the lowest id. What a person placed is never
   * counted, nor the same Critical Injury had twice (each has an item of its own).
   * @returns {string[]} the effects to delete
   */
  spares(actor) {
    const kept = new Map();
    const out = [];
    for (const e of actor?.effects ?? []) {
      const f = e.flags?.[MODULE_ID] ?? {};
      const why = [f[FLAGS.managed], f.trigger, f[FLAGS.alsoOf]];
      if (!why.some(Boolean)) continue;
      const c = Registry.ofEffect(e);
      if (!c) continue;
      const key = JSON.stringify([c.id, ...why, f[FLAGS.item]].map((x) => x ?? null));
      const other = kept.get(key);
      if (!other) kept.set(key, e.id);
      else {
        out.push(e.id > other ? e.id : other);
        if (e.id < other) kept.set(key, e.id);
      }
    }
    return out;
  },

  /** Delete an actor's spare copies, inside a queued job. The Critical Injury a marker stands for stays. */
  async _dedupe(actor) {
    const extra = actor?.isOwner ? this.spares(actor) : [];
    if (extra.length) await this._delete(actor, extra, { [MODULE_ID]: { quiet: true, fromItem: true } });
    return extra.length;
  },

  /** Clear the spare copies off everyone in play (active GM, on load). */
  async tidy() {
    for (const actor of this._actorsInPlay()) {
      if (this.spares(actor).length) await this.queued(actor, () => this._dedupe(actor));
    }
  },

  /* ---------------------------------------- */
  /*  Adding and removing                     */
  /* ---------------------------------------- */

  /**
   * Add conditions.
   * @param {string|string[]} ids - condition ids or names
   * @param {*} entities - see actorsOf
   * @param {object} [options] - changes, duration, name (per-character values, for automation),
   *   managed (who manages it: "env", "wound"...), allowDuplicates, force (ignore immunity)
   * @returns {Promise<ActiveEffect[]>}
   */
  async add(ids, entities = null, options = {}) {
    const made = [];
    for (const actor of this.actorsOf(entities)) made.push(...await this.queued(actor, () => this._add(ids, actor, options)));
    return made;
  },

  /** Add conditions to one actor, inside a queued job. */
  async _add(ids, actor, options = {}) {
    const made = [];
    for (const id of [ids].flat()) {
      const c = Registry.get(id);
      if (!c) {
        ui.notifications?.warn(L(`${LANG}.Error.NoCondition`, { name: esc(id) }));
        continue;
      }
      const effect = await this._addOne(actor, c, options);
      if (effect) made.push(effect);
    }
    return made;
  },

  /** Is the bearer protected from a condition: by gear in use (`immune.items`), or by a condition running on them (`immune.conditions`)? */
  immune(actor, c) {
    if (c?.immune?.items?.length && CPR.hasGear(actor, c.immune.items)) return true;
    // On Fire: a ThermaSkin on chrome armor of SP12 or more (Neon Hub knows the armor's SP).
    if (c?.fire && thermaRule(actor) === "immune") return true;
    return !!c?.immune?.conditions?.length && c.immune.conditions.some((id) => this.has(id, actor));
  },

  async _addOne(actor, c, options) {
    if (!actor.isOwner) {
      const { by = null, ...rest } = options;
      return Socket.request("addCondition", { actor: actor.uuid, id: c.id, options: rest, by });
    }
    // Already On Fire (2070): a fire that wouldn't raise the stage still pushes it up one.
    if (c.fire && Settings.get("fireEscalates") && !options.managed) {
      const burning = this.active(actor).find((x) => x.fire);
      if (burning && burning.fire >= c.fire) {
        const next = Registry.all().find((x) => x.fire === Math.min(3, burning.fire + 1) && x.group === c.group);
        if (!next || next.id === burning.id) return this.effects(actor, burning.id)[0] ?? null;
        c = next;
      }
    }
    if (!options.force && this.immune(actor, c)) {
      ui.notifications?.info(L(`${LANG}.Notify.Immune`, { name: actor.name, condition: c.name }));
      return null;
    }
    const existing = this.effects(actor, c.id);
    if (existing.length && !options.allowDuplicates) {
      // Automation refreshing its numbers: update in place.
      if (options.changes || options.name) return this._refresh(existing[0], c, options);
      return existing[0];
    }
    const flags = options.managed ? { [MODULE_ID]: { [FLAGS.managed]: options.managed } } : {};
    const rolled = options.changes ? null : await this._rolled(c, actor);
    const name = options.name ?? (rolled ? `${c.name} (${rolled.shown})` : null);
    const item = !!options.flags?.[MODULE_ID]?.[FLAGS.item];
    const data = Registry.effectData(c, { changes: options.changes ?? rolled?.changes, duration: options.duration, name, item, flags: { ...flags, ...(options.flags ?? {}) } });
    const [effect] = await actor.createEmbeddedDocuments("ActiveEffect", [data], { [MODULE_ID]: { source: options.managed ?? "api" } });
    return effect ?? null;
  },

  /** A condition whose changes carry dice ("-1d6", Slow): rolled now, once. Null without dice. */
  async _rolled(c, actor) {
    const raw = c.rawChanges ?? [];
    if (!raw.some((ch) => typeof ch.value === "string" && /d/i.test(ch.value))) return null;
    const shown = [];
    const changes = [];
    for (const ch of raw) {
      if (typeof ch.value !== "string" || !/d/i.test(ch.value)) {
        changes.push(ch);
        continue;
      }
      const { total } = await this.roll(ch.value, actor);
      shown.push(total > 0 ? `+${total}` : String(total));
      changes.push({ ...ch, value: total });
    }
    return { changes, shown: shown.join(", ") };
  },

  /** Update an automated condition's numbers (weather, visibility) when they changed. */
  async _refresh(effect, c, { changes = null, name = null } = {}) {
    const data = Registry.effectData(c, { changes, name });
    const same = effect.name === data.name && (effect.description ?? "") === data.description
      && JSON.stringify(effect.changes.map((x) => [x.key, String(x.value)])) === JSON.stringify(data.changes.map((x) => [x.key, String(x.value)]))
      && JSON.stringify(getProperty(effect, `flags.${SYSTEM_ID}.changes.situational`) ?? {}) === JSON.stringify(data.flags[SYSTEM_ID].changes.situational);
    if (same) return effect;
    await effect.update({ name: data.name, description: data.description, changes: data.changes, [`flags.${SYSTEM_ID}.changes`]: data.flags[SYSTEM_ID].changes }, QUIET);
    return effect;
  },

  /**
   * Remove conditions.
   * @param {object} [options] - managed: only effects that system placed; by: why someone else's character (add, too)
   */
  async remove(ids, entities = null, options = {}) {
    for (const actor of this.actorsOf(entities)) await this.queued(actor, () => this._remove(ids, actor, options));
  },

  /** Remove conditions from one actor, inside a queued job. */
  async _remove(ids, actor, options = {}) {
    if (!actor.isOwner) {
      const { by = null, ...rest } = options;
      await Socket.request("removeCondition", { actor: actor.uuid, ids: [ids].flat(), options: rest, by });
      return;
    }
    const remove = [ids].flat().flatMap((id) => this.effects(actor, id))
      .filter((e) => !options.managed || e.getFlag(MODULE_ID, FLAGS.managed) === options.managed)
      .map((e) => e.id);
    if (remove.length) await this._delete(actor, remove);
  },

  /** Delete effects by id: those still there when the actor's turn in the queue comes. */
  async deleteEffects(actor, ids, options = {}) {
    return this.queued(actor, () => this._delete(actor, ids, options));
  },

  /**
   * Delete effects by id, inside a queued job. Another client may still be at it: only those still
   * there are asked for, and when one goes in the meantime (Foundry then refuses the whole batch)
   * the rest are asked for again, until none is left.
   */
  async _delete(actor, ids, options = {}) {
    const here = (id) => !!actor.effects.get(id);
    const gone = [];
    let left = [...new Set(ids)].filter(here);
    for (let again = false; left.length;) {
      const asked = left.length;
      try {
        gone.push(...(await actor.deleteEmbeddedDocuments("ActiveEffect", left, options)) ?? []);
        left = left.filter(here);
        if (left.length === asked) break; // a hook keeps them
        again = false;
      } catch (err) {
        const text = String(err?.message ?? err);
        if (!/does not exist/i.test(text)) throw err;
        // The error names the one that's gone, which this client may not have heard yet.
        left = left.filter((id) => !text.includes(id) && here(id));
        if (left.length === asked && again) throw err;
        again = left.length === asked;
      }
    }
    return gone;
  },

  /**
   * The Condition Lab changed a condition (GM): bring the effects already placed up to date.
   * Effects that are the condition's own take its new name, icon, description and changes.
   * Automation's (weather, visibility), rolled ones (Slow), Critical Injury markers and suppressed
   * addictions keep their numbers and take the new icon and description only.
   * @returns {Promise<number>} effects updated
   */
  async resync(idOrName) {
    const c = Registry.get(idOrName);
    if (!c || !game.user.isGM) return 0;
    const dice = (c.rawChanges ?? []).some((ch) => typeof ch.value === "string" && /d/i.test(ch.value));
    let n = 0;
    for (const actor of this._actorsInPlay()) {
      await this.queued(actor, async () => {
        for (const e of this.effects(actor, c.id)) {
          const item = !!e.getFlag(MODULE_ID, FLAGS.item);
          const own = !item && !dice && !e.getFlag(MODULE_ID, FLAGS.managed) && !e.getFlag(MODULE_ID, "suppressed");
          const data = Registry.effectData(c, { changes: own ? null : effectChanges(e), item });
          const update = own
            ? { name: data.name, img: data.img, description: data.description, changes: data.changes, [`flags.${SYSTEM_ID}.changes`]: data.flags[SYSTEM_ID].changes }
            : { img: data.img, description: data.description };
          await e.update(update, QUIET);
          n++;
        }
      });
    }
    return n;
  },

  async toggle(idOrName, entities = null, { active = null, ...options } = {}) {
    for (const actor of this.actorsOf(entities)) {
      await this.queued(actor, async () => {
        const on = this.has(idOrName, actor);
        const want = active ?? !on;
        if (want && !on) await this._add(idOrName, actor, options);
        else if (!want && on) await this._remove(idOrName, actor, options);
      });
    }
  },

  /** Remove every condition (of a category, if given). */
  async removeAll(entities = null, { category = null } = {}) {
    for (const actor of this.actorsOf(entities)) {
      await this.queued(actor, async () => {
        const ids = this.active(actor).filter((c) => !category || c.category === category).map((c) => c.id);
        if (ids.length) await this._remove(ids, actor);
      });
    }
  },

  /* ---------------------------------------- */
  /*  Document hooks                          */
  /* ---------------------------------------- */

  /** One client runs side effects: the active GM, or the acting user when no GM is on. */
  _runs(userId) {
    return Compat.activeGM ? Compat.isActiveGM : userId === game.user.id;
  },

  /**
   * Before an effect is made (on the creating client): give it CPR's bookkeeping, tag it with
   * its condition, start its clock, and refuse it when the bearer is immune.
   */
  onPreCreate(effect, data, options, userId) {
    if (userId !== game.user.id) return true;
    const update = {};
    if (needsRepair(effect)) update[`flags.${SYSTEM_ID}.changes`] = repairFlags(effect.changes, effect.flags?.[SYSTEM_ID]?.changes);
    const c = Registry.ofEffect(effect);
    if (c) {
      if (!effect.flags?.[MODULE_ID]?.[FLAGS.condition]) update[`flags.${MODULE_ID}.${FLAGS.condition}`] = c.id;
      if (effect.duration?.seconds && !Number.isFinite(effect.duration?.startTime)) update["duration.startTime"] = game.time.worldTime;
      const actor = effect.parent;
      if (!options?.[MODULE_ID]?.source && actor?.documentName === "Actor" && this.immune(actor, c)) {
        ui.notifications?.info(L(`${LANG}.Notify.Immune`, { name: actor.name, condition: c.name }));
        return false;
      }
    }
    if (Object.keys(update).length) effect.updateSource(update);
    return true;
  },

  onCreate(effect, options, userId) {
    const c = Registry.ofEffect(effect);
    const actor = effect.parent;
    if (!c || actor?.documentName !== "Actor") return;
    Hooks.callAll(HOOKS.conditionAdded, actor, c, effect);
    // Another client put the same one on at the same moment: one goes.
    if (this._runs(userId) && this.spares(actor).length) {
      this.queued(actor, () => this._dedupe(actor)).catch((err) => console.error(`${MODULE_ID} | clearing a second ${c.id}`, err));
    }
    if (options?.[MODULE_ID]?.quiet || !this._runs(userId)) return;
    this._afterCreate(actor, c, effect, options).catch((err) => console.error(`${MODULE_ID} | after adding ${c.id}`, err));
  },

  async _afterCreate(actor, c, effect, options) {
    // (Only what touches other effects waits its turn: a plain condition's card goes out at once.)
    if (c.group || c.critical || c.also?.length || c.purges?.length) await this.queued(actor, async () => {
      // Taken off again before its turn came: it brings nothing along.
      if (actor.effects.get(effect.id)) await this._bringAlong(actor, c, effect, options);
      if (c.purges?.length) {
        const purge = this.active(actor).filter((x) => x.id !== c.id && c.purges.includes(x.category) && !x.addiction).map((x) => x.id);
        if (purge.length) await this._remove(purge, actor);
      }
    });
    if (c.heal && CPR.woundState(actor) !== "mortallyWounded") {
      // Chrome that makes it heal more (a Universal Booster: Speedheal heals 5 more).
      const more = c.healBonus?.items?.length && CPR.hasGear(actor, c.healBonus.items) ? Number(c.healBonus.value) || 0 : 0;
      const healed = await CPR.healHP(actor, (await this.roll(c.heal, actor)).total + more);
      if (healed) await Cards.note(actor, L(`${LANG}.Card.Healed`, { name: esc(actor.name), amount: healed, condition: esc(c.name) }));
    }
    if (c.stabilize && CPR.woundState(actor) === "mortallyWounded") {
      await actor.update({ "system.derivedStats.hp.value": 1 });
      await CPR.resetDeathPenalty(actor);
      await this.add("unconscious", actor, { duration: 60 });
    }
    if (c.defeated && this.has(c.id, actor)) await this._setDefeated(actor, true);
    if (this.active(actor).some((x) => x.suppressedBy?.length)) await this.queued(actor, () => this.syncSuppressed(actor));
    if (!effect.getFlag(MODULE_ID, FLAGS.managed)) await Cards.condition(actor, c, true);
  },

  /** What a condition just placed does to the others, inside a queued job: its group, its Critical Injury, the ones it brings. */
  async _bringAlong(actor, c, effect, options) {
    // Only one of a group (one Wound State, one fire, one visibility level). Automation only
    // replaces automation's own: a condition the GM placed by hand stays.
    if (c.group) {
      const auto = !!effect.getFlag(MODULE_ID, FLAGS.managed);
      const others = actor.effects.filter((e) => e.id !== effect.id && Registry.ofEffect(e)?.group === c.group && Registry.ofEffect(e)?.id !== c.id
        && (!auto || !!e.getFlag(MODULE_ID, FLAGS.managed)));
      if (others.length) await this._delete(actor, others.map((e) => e.id), QUIET);
    }
    if (c.critical && !effect.getFlag(MODULE_ID, FLAGS.item)) await this._linkCritical(actor, c, effect, options);
    // Brought along for as long as this lasts, unless they have a clock of their own.
    // Tagged with this effect, so removing it takes them off too.
    for (const id of c.also ?? []) {
      if (this.has(id, actor)) continue;
      // One it brings only to someone without the protection (a flashbang's Damaged Eye, behind mirrorshades).
      if ((c.alsoUnless?.[id] ?? []).some((x) => this.has(x, actor))) continue;
      await this._add(id, actor, { duration: Registry.get(id)?.duration ?? c.duration, flags: { [MODULE_ID]: { [FLAGS.alsoOf]: effect.id } } });
    }
  },

  onDelete(effect, options, userId) {
    const c = Registry.ofEffect(effect);
    const actor = effect.parent;
    if (!c || actor?.documentName !== "Actor") return;
    Hooks.callAll(HOOKS.conditionRemoved, actor, c, effect);
    if (!this._runs(userId)) return;
    this._afterDelete(actor, c, effect, options).catch((err) => console.error(`${MODULE_ID} | after removing ${c.id}`, err));
  },

  async _afterDelete(actor, c, effect, options) {
    const itemId = effect.getFlag(MODULE_ID, FLAGS.item);
    if (itemId && !options?.[MODULE_ID]?.fromItem && actor.items.has(itemId)) {
      await actor.deleteEmbeddedDocuments("Item", [itemId], { [MODULE_ID]: { fromCondition: true } });
    }
    if (c.defeated && !this.has(c.id, actor)) await this._setDefeated(actor, false);
    await this.queued(actor, async () => {
      await this._removeBroughtAlong(actor, effect);
      await this.syncSuppressed(actor);
    });
  },

  /**
   * A condition went: the ones it brought along go with it (a Flashbang's Damaged Eye and Ear,
   * Sleep's Prone), unless another condition still on the actor brings the same one: then that
   * one keeps it. Inside a queued job.
   */
  async _removeBroughtAlong(actor, effect) {
    const brought = actor.effects.filter((e) => e.getFlag(MODULE_ID, FLAGS.alsoOf) === effect.id);
    const remove = [];
    for (const e of brought) {
      const id = Registry.ofEffect(e)?.id;
      const keeper = actor.effects.find((x) => x.id !== effect.id && x.id !== e.id && Registry.ofEffect(x)?.also?.includes(id));
      if (keeper) await e.update({ [`flags.${MODULE_ID}.${FLAGS.alsoOf}`]: keeper.id }, QUIET);
      else remove.push(e.id);
    }
    if (remove.length) await this._delete(actor, remove);
  },

  /** Effects that change (repair CPR's flags if another module dropped them). */
  onPreUpdate(effect, changes, options, userId) {
    if (userId !== game.user.id || !("changes" in (changes ?? {}))) return;
    const next = changes.changes ?? [];
    const flags = getProperty(changes, `flags.${SYSTEM_ID}.changes`) ?? effect.flags?.[SYSTEM_ID]?.changes;
    if (needsRepair({ changes: next, flags: { [SYSTEM_ID]: { changes: flags } } })) {
      foundry.utils.setProperty(changes, `flags.${SYSTEM_ID}.changes`, repairFlags(next, flags));
    }
  },

  /**
   * Someone took damage (active GM): Unconscious ends, and so does anything else that breaks on
   * a hit (System Reset), unless they're drugged asleep or being choked out.
   */
  async onDamaged(actor) {
    if (!Settings.get("wakeOnDamage")) return;
    const woke = await this.queued(actor, async () => {
      const active = this.active(actor);
      if (active.some((c) => ["sleep", "choking1", "choking2"].includes(c.id))) return false;
      const wake = active.filter((c) => c.wakeOnDamage).map((c) => c.id);
      if (wake.length) await this._remove(wake, actor);
      return wake.length > 0;
    });
    if (woke) await Cards.note(actor, L(`${LANG}.Card.WokeUp`, { name: esc(actor.name) }), { tone: "yellow" });
  },

  /* ---------------------------------------- */
  /*  Critical Injuries                       */
  /* ---------------------------------------- */

  /**
   * A Critical Injury condition placed on an actor: give them Cyberpunk RED's own Critical
   * Injury item (the system's effect then applies the penalties and the Death Save increase),
   * and turn the condition into a marker that shows it on the token. The marker keeps the
   * changes the item doesn't have (newer rulings, `extra`). Without the item (no compendium,
   * setting off) the condition keeps its own changes.
   */
  async _linkCritical(actor, c, effect, options) {
    let item = CPR.critItem(actor, c.critical.name);
    if (!item && Settings.get("critItems") && !options?.[MODULE_ID]?.fromItem) {
      const data = await CPR.critItemData(c.critical.location, c.critical.name);
      if (data) [item] = await actor.createEmbeddedDocuments("Item", [data], { [MODULE_ID]: { fromCondition: true } });
    }
    if (!item) return;
    const marker = Registry.effectData(c, { changes: c.extraChanges ?? [], item: true });
    await effect.update({
      changes: marker.changes,
      description: marker.description,
      [`flags.${MODULE_ID}.${FLAGS.item}`]: item.id,
      [`flags.${SYSTEM_ID}.changes`]: marker.flags[SYSTEM_ID].changes
    }, QUIET);
  },

  /** A Critical Injury item arrived some other way (rolled on CPR's tables, dragged on): show it. */
  async onCreateItem(item, options, userId) {
    if (item.type !== "criticalInjury" || options?.[MODULE_ID]?.fromCondition || !this._runs(userId)) return;
    const actor = item.parent;
    // Chrome that keeps this injury off its bearer: it's gone again, and there's nothing to show.
    const { Defence } = await import("../neonfx/defence.js");
    if (await Defence.onCritical(item, actor)) return;
    if (!Settings.get("mirrorCriticals")) return;
    const c = Registry.all().find((x) => x.critical && x.critical.name.toLowerCase() === item.name.toLowerCase());
    if (!actor || !c || c.disabled) return;
    await this.queued(actor, async () => {
      if (actor.effects.some((e) => e.getFlag(MODULE_ID, FLAGS.item) === item.id)) return;
      await this._add(c.id, actor, { allowDuplicates: true, changes: c.extraChanges ?? [], managed: "critical", flags: { [MODULE_ID]: { [FLAGS.item]: item.id } } });
    });
  },

  async onDeleteItem(item, options, userId) {
    if (item.type !== "criticalInjury" || options?.[MODULE_ID]?.fromCondition || !this._runs(userId)) return;
    const actor = item.parent;
    if (!actor) return;
    await this.queued(actor, async () => {
      const markers = actor.effects.filter((e) => e.getFlag(MODULE_ID, FLAGS.item) === item.id);
      if (markers.length) await this._delete(actor, markers.map((e) => e.id), { [MODULE_ID]: { fromItem: true } });
    });
  },

  /* ---------------------------------------- */
  /*  Addictions                              */
  /* ---------------------------------------- */

  /**
   * An addiction's penalty is off while its drug's Primary Effect runs (Black Lace, Synthcoke):
   * switch the changes off and keep them in a flag, and back on when the drug is gone. Inside a queued job.
   */
  async syncSuppressed(actor) {
    const present = new Set(this.active(actor).map((c) => c.id));
    for (const e of this.effects(actor)) {
      const c = Registry.ofEffect(e);
      if (!c?.suppressedBy?.length) continue;
      const off = c.suppressedBy.some((id) => present.has(id));
      const stored = e.getFlag(MODULE_ID, "suppressed");
      if (off && !stored && e.changes.length) {
        await e.update({ changes: [], [`flags.${MODULE_ID}.suppressed`]: e.changes.map((x) => ({ ...x })), [`flags.${SYSTEM_ID}.changes`]: { cats: {}, situational: {} } }, QUIET);
      } else if (!off && stored) {
        const data = Registry.effectData(c);
        await e.update({ changes: stored, [`flags.${MODULE_ID}.-=suppressed`]: null, [`flags.${SYSTEM_ID}.changes`]: data.flags[SYSTEM_ID].changes }, QUIET);
      }
    }
  },

  /* ---------------------------------------- */
  /*  Time                                    */
  /* ---------------------------------------- */

  /** Actors whose timed conditions are checked: world actors and the unlinked tokens in play. */
  _actorsInPlay() {
    const set = new Set(game.actors?.contents ?? []);
    for (const scene of [game.scenes?.active, canvas?.scene].filter(Boolean)) {
      for (const t of scene.tokens ?? []) if (t.actor && !t.actorLink) set.add(t.actor);
    }
    for (const combat of game.combats ?? []) for (const cb of combat.combatants ?? []) if (cb.actor) set.add(cb.actor);
    return [...set];
  },

  /** Active GM, as world time moves: end conditions whose time is up. */
  async expire(worldTime = game.time.worldTime) {
    if (!Compat.isActiveGM) return;
    for (const actor of this._actorsInPlay()) {
      const ended = await this.queued(actor, async () => {
        const done = actor.effects.filter((e) => {
          if (!Registry.ofEffect(e)) return false;
          const secs = Number(e.duration?.seconds) || 0;
          const start = Number(e.duration?.startTime);
          return secs > 0 && Number.isFinite(start) && start + secs <= worldTime;
        });
        const conditions = done.map((e) => Registry.ofEffect(e));
        if (done.length) await this._delete(actor, done.map((e) => e.id));
        return conditions;
      });
      for (const c of ended) if (c?.secondary) await Cards.secondary(actor, c);
      // Ran its time (not taken off by hand): what follows it is someone else's to do.
      for (const c of ended) if (c) Hooks.callAll(`${MODULE_ID}.conditionExpired`, actor, c);
    }
  },

  /**
   * Evaluate "@body", "@body+@will", "2" or "6d6" against an actor; dice are rolled.
   * @returns {{ total: number, roll: Roll|null }}
   */
  formula(expr, actor) {
    const text = String(expr ?? "0").replace(/@(\w+)/g, (m, stat) => String(CPR.stat(actor, stat)));
    if (/d/i.test(text)) {
      // Foundry won't roll dice without waiting ("cannot be synchronously evaluated"): where
      // there's no waiting, the dice are thrown here. Anything that can wait uses roll() below.
      try {
        const roll = new Roll(text);
        if (typeof roll.evaluateSync === "function") roll.evaluateSync();
        else roll.evaluate({ async: false });
        if (Number.isFinite(Number(roll.total))) return { total: Number(roll.total), roll };
      } catch {
        /* thrown by hand, below */
      }
      const thrown = text.replace(/(\d*)d(\d+)/gi, (m, n, d) => {
        let sum = 0;
        for (let i = 0; i < (Number(n) || 1); i++) sum += 1 + Math.floor(Math.random() * Number(d));
        return String(sum);
      });
      return { total: thrown.replace(/\s+/g, "").split(/(?=[+-])/).reduce((sum, part) => sum + (Number(part) || 0), 0), roll: null };
    }
    // Only digits, + and - remain: add them up.
    return { total: text.split(/(?=[+-])/).reduce((sum, part) => sum + (Number(part) || 0), 0), roll: null };
  },

  /**
   * The same, for anything that can wait: Foundry rolls the dice (its own way, for every version,
   * and Dice So Nice shows them when it's there).
   * @returns {Promise<{ total: number, roll: Roll|null }>}
   */
  /**
   * A roll as a card says it, with every die it showed: "3d6 (4, 2, 5)". Just the formula when
   * nothing was rolled (a flat number).
   */
  shown(expr, rolled) {
    const faces = (rolled?.roll?.dice ?? []).flatMap((d) => (d.results ?? []).filter((r) => r.active !== false).map((r) => r.result));
    return faces.length ? `${expr} (${faces.join(", ")})` : String(expr);
  },

  /** Roll a formula, its 3D dice shown to everyone, or to whoever `whisper` and `gmOnly` say (Quality.reach). */
  async roll(expr, actor, { whisper = null, gmOnly = false } = {}) {
    const text = String(expr ?? "0").replace(/@(\w+)/g, (m, stat) => String(CPR.stat(actor, stat)));
    if (!/d/i.test(text)) return this.formula(text, actor);
    try {
      const roll = new Roll(text);
      await roll.evaluate();
      if (Number.isFinite(Number(roll.total))) {
        try {
          await game.dice3d?.showForRoll?.(roll, game.user, true, whisper, gmOnly);
        } catch {
          /* the dice are for show */
        }
        return { total: Number(roll.total), roll };
      }
    } catch (err) {
      console.warn(`${MODULE_ID} | roll ${text}`, err);
    }
    return this.formula(text, actor);
  },

  /* ---------------------------------------- */
  /*  Combat                                  */
  /* ---------------------------------------- */

  async _setDefeated(actor, defeated) {
    const combatants = [...(game.combats ?? [])].flatMap((cb) => cb.combatants.filter((x) => x.actor === actor || (x.actorId === actor.id && x.token?.actorLink)));
    for (const cb of combatants) if (cb.defeated !== defeated) await cb.update({ defeated });
  },

  /* ---------------------------------------- */
  /*  Socket                                  */
  /* ---------------------------------------- */

  registerSocket() {
    // Someone else's character: only as what the asker's own is doing to them allows (`by`; scripts/rights.js).
    Socket.on("addCondition", async ({ actor, id, options = {}, by = null }, userId) => {
      const doc = await fromUuid(actor);
      if (!doc) return null;
      if (!(await Rights.allows(userId, doc, by, { add: [id], options }))) Rights.deny(userId, "addCondition", `${id} on ${doc.name}`);
      const [effect] = await this.add(id, doc, options);
      return effect?.id ?? null;
    });
    Socket.on("removeCondition", async ({ actor, ids, options = {}, by = null }, userId) => {
      const doc = await fromUuid(actor);
      if (!doc) return false;
      if (!(await Rights.allows(userId, doc, by, { remove: [ids].flat(), options }))) Rights.deny(userId, "removeCondition", `${[ids].flat().join(", ")} on ${doc.name}`);
      await this.remove(ids, doc, options);
      return true;
    });
  }
};
