import { MODULE_ID, LANG } from "../constants.js";
import { Settings } from "../settings.js";
import { Compat } from "../compat.js";
import { Socket } from "../socket.js";
import { Conditions } from "../conditions/engine.js";
import { isVehicle, VAS } from "../cover/data.js";
import { debounce, L, esc } from "../util.js";
import { isSuit, LINK_DRIVE } from "./newdash.js";
import { CPR } from "../cpr.js";
import { concealedFrom, label, layout, linkKey, portraits, precedence, rowView, seated, targetHolds } from "./occupants-data.js";

const ID = "ncm-occupants";
/** User flag (under the module scope): the occupant this user targets, { scene, vehicleTokenId, actorUuid }. */
export const TARGET_FLAG = "occupantTarget";
/** Vehicle actor flag (under the module scope): the GM's word on whether its occupants are concealed (true, false; unset: the world's default). */
export const CONCEAL_FLAG = "occupantsConcealed";
/** How long a row stays once the pointer leaves the token, so it can be reached. */
const LINGER = 650;
/** Token changes that only move a row. */
const MOVES = new Set(["_id", "x", "y", "elevation", "rotation", "sort"]);

const tokens = () => globalThis.canvas?.tokens?.placeables ?? [];
const sceneId = () => globalThis.canvas?.scene?.id ?? null;
const resolve = (uuid) => {
  try {
    const doc = fromUuidSync(uuid);
    return doc?.actor ?? doc ?? null;
  } catch {
    return null;
  }
};

/**
 * The people aboard a vehicle, as small portraits on its token. People riding in a vehicle are
 * seats on its sheet (MMuton's vehicle sheet) and usually have no token of their own, so there's
 * nothing to target: hovering the vehicle's token (or controlling or targeting it) shows who's
 * aboard, and a click on a portrait makes that occupant the user's target. With a token of their
 * own on the scene that token is targeted, as Foundry does; without one, the pick is kept on the
 * user (the TARGET_FLAG) with the vehicle's token targeted for it, and the quickhack and attack
 * flows read it through `meant` and `forTargets`.
 *
 * Plain DOM over the map, like the carousel: the container takes no clicks, only the portraits do.
 * What's shown to whom is in scripts/chase/occupants-data.js.
 */
export const Occupants = {
  el: null,
  /** The rows drawn: token id -> { el, html, count }. */
  rows: new Map(),
  /** This user's pick, before the user document has caught up (undefined: read the document). */
  _mine: undefined,
  _hover: null,
  _over: null,
  _busy: false,

  get on() {
    return !!Settings.get("occupantTokens");
  },

  init() {
    const soon = debounce(() => this.render(), 40);
    this.soon = soon;
    // The rolls and cards posted for someone aboard go by who may know them (scripts/cpr.js).
    CPR.masker = (actor) => this.mask(actor);
    // The real card of such a roll, posted by the GM for a user who may not read it (only ever a whisper of this module's own).
    Socket.on("maskedRoll", async (data) => {
      if (!Array.isArray(data?.whisper) || !data.whisper.length || data?.flags?.[MODULE_ID]?.maskedRoll !== "real") return false;
      await ChatMessage.create({ content: String(data.content ?? ""), speaker: data.speaker ?? {}, whisper: data.whisper, flags: { [MODULE_ID]: data.flags[MODULE_ID] } });
      return true;
    });
    // Whoever posts both cards knows them: the one under the vehicle and seat isn't for them.
    Hooks.on(Compat.chatRenderHook, (message, html) => {
      if (message?.flags?.[MODULE_ID]?.maskedRoll !== "alias" || !message.whisper?.length || message.whisper.includes(game.user?.id)) return;
      const el = Compat.element(html);
      if (el?.style) el.style.display = "none";
    });
    Hooks.on("hoverToken", (token, hovered) => this._onHover(token, hovered));
    for (const h of ["controlToken", "createToken", "canvasReady", `${MODULE_ID}.refreshUI`,
      // who's in which seat, the GM's concealment, a portrait
      "updateActor",
      // driving by Personal Link
      "createActiveEffect", "deleteActiveEffect"]) Hooks.on(h, () => soon());
    Hooks.on("targetToken", (user) => {
      if (user?.id === game.user?.id) this._onTargets();
      soon();
    });
    Hooks.on("updateToken", (doc, changed) => {
      if (Object.keys(changed ?? {}).some((k) => !MOVES.has(k))) soon();
      else this.placeSoon();
    });
    Hooks.on("refreshToken", (token) => this.rows.has(token?.id) && this.placeSoon());
    Hooks.on("canvasPan", () => this.placeSoon());
    Hooks.on("deleteToken", (doc) => {
      this._drop(doc.id);
      soon();
    });
    Hooks.on("canvasTearDown", () => this.remove());
    // Someone else's pick (its pip), or this user's from another window.
    Hooks.on("updateUser", (user, changed) => {
      if (changed?.flags?.[MODULE_ID] === undefined && !Object.keys(changed ?? {}).some((k) => k.startsWith(`flags.${MODULE_ID}`))) return;
      if (user?.id === game.user?.id) this._mine = undefined;
      soon();
    });
    if (typeof window !== "undefined") window.addEventListener?.("resize", () => this.placeSoon());
  },

  /* ---------------------------------------- */
  /*  Who's aboard                            */
  /* ---------------------------------------- */

  isRide(actor) {
    return !!actor && (isVehicle(actor) || Array.isArray(actor.flags?.[VAS]?.positions));
  },

  /** Everyone aboard a vehicle, the first seat first: [{ actor, uuid, seat, seatId, driver }] (the first one found drives). */
  people(vehicle) {
    const out = [];
    for (const s of seated(vehicle?.flags?.[VAS]?.positions)) {
      const actor = resolve(s.uuid);
      if (!actor?.items || out.some((p) => p.actor === actor)) continue;
      out.push({ actor, uuid: s.uuid, seat: s.seat, seatId: s.seatId, driver: !out.length });
    }
    return out;
  },

  /** Someone's own token on this scene (never the vehicle's), or null. */
  tokenOf(actor, vehicleToken = null) {
    return tokens().find((t) => t.actor === actor && t !== vehicleToken) ?? null;
  },

  /** Is the GM's word on a vehicle that its occupants are concealed? true, false, or null (the world's default). */
  concealed(vehicle) {
    const v = vehicle?.flags?.[MODULE_ID]?.[CONCEAL_FLAG];
    return typeof v === "boolean" ? v : null;
  },

  /** GM: conceal a vehicle's occupants from those not aboard (true), show them (false), or go by the world's default (null). */
  async setConcealed(vehicle, value = true) {
    const actor = vehicle?.actor ?? vehicle;
    if (!actor || !game.user?.isGM) return null;
    await actor.update(typeof value === "boolean" ? { [`flags.${MODULE_ID}.${CONCEAL_FLAG}`]: value } : { [`flags.${MODULE_ID}.-=${CONCEAL_FLAG}`]: null });
    Hooks.callAll(`${MODULE_ID}.refreshUI`);
    return this.concealed(actor);
  },

  /** How much of a vehicle token's occupants this user sees: "full", "silhouette" or "none". */
  viewOf(token, people = this.people(token?.actor)) {
    const vehicle = token?.actor;
    return rowView({
      gm: !!game.user?.isGM,
      hidden: !!token?.document?.hidden,
      knows: this._knows(vehicle, people),
      concealed: this.concealed(vehicle),
      mode: Settings.get("occupantsShown")
    });
  },

  /** Does this user know who's in it: the vehicle is theirs, or one of theirs is aboard? */
  _knows(vehicle, people) {
    return !!game.user?.isGM || !!vehicle?.isOwner || people.some((p) => p.actor.isOwner);
  },

  /** What a vehicle token's row shows this user: { id, view, list, more, suit, gm, concealed }, or null with nothing to show. */
  context(token) {
    const vehicle = token?.actor;
    if (!this.isRide(vehicle)) return null;
    const people = this.people(vehicle);
    if (!people.length) return null;
    const view = this.viewOf(token, people);
    if (view === "none") return null;
    const gm = !!game.user?.isGM;
    const mine = this.target();
    const pips = {};
    for (const u of game.users ?? []) {
      if (u.id === game.user?.id || u.active === false) continue;
      const t = this.stored(u);
      if (t?.scene === sceneId() && t.vehicleTokenId === token.id) (pips[t.actorUuid] ??= []).push(String(u.color?.css ?? u.color ?? "#fff"));
    }
    const { list, more } = portraits(people.map((p) => {
      const own = this.tokenOf(p.actor, token);
      const proto = own?.document ?? p.actor.prototypeToken ?? {};
      const src = proto.texture?.src;
      return {
        uuid: p.uuid,
        name: own?.name ?? p.actor.name,
        img: src && !proto.randomImg && !String(src).includes("*") ? src : p.actor.img,
        seat: p.seat,
        driver: p.driver,
        linked: p.driver && Conditions.has(LINK_DRIVE, p.actor),
        owner: !!p.actor.isOwner,
        displayName: proto.displayName,
        disposition: proto.disposition,
        token: !!own
      };
    }), { view, gm, knows: this._knows(vehicle, people), picked: mine?.vehicleTokenId === token.id ? mine.actorUuid : null, pips });
    return { id: token.id, view, list, more, suit: isSuit(vehicle, VAS), gm, concealed: this._concealedFor(token) };
  },

  /** For the GM's eye: would someone with no stake in this vehicle see less than its portraits? */
  _concealedFor(token) {
    return rowView({ concealed: this.concealed(token?.actor), mode: Settings.get("occupantsShown"), hidden: !!token?.document?.hidden }) !== "full";
  },

  /** What this user calls someone aboard: their name if it's theirs to know, else the vehicle and the seat. */
  label(token, actor) {
    const ctx = this.context(token);
    const uuid = this.people(token?.actor).find((p) => p.actor === actor)?.uuid;
    const p = ctx?.list.find((x) => x.uuid === uuid);
    const seat = p?.seat ?? this.people(token?.actor).find((x) => x.actor === actor)?.seat ?? "";
    // Past the row's last place, or with no row at all: the name, when the row would have given it.
    const name = p ? p.name : ctx && ctx.view === "full" && this._knows(token.actor, this.people(token.actor)) ? actor?.name : null;
    return label({ name, ride: token?.name ?? token?.actor?.name ?? "", seat });
  },

  /** The vehicle's token someone rides on this scene with no token of their own, or null. */
  rideOf(actor) {
    if (!actor) return null;
    const ride = tokens().find((t) => t.actor && t.actor !== actor && this.isRide(t.actor) && this.people(t.actor).some((p) => p.actor === actor)) ?? null;
    return ride && !this.tokenOf(actor, ride) ? ride : null;
  },

  /**
   * Who may not know someone aboard by name, as things stand now: null when everyone may (they
   * aren't aboard anything, they have a token of their own, or no one's a stranger to them), else
   * { alias (their vehicle and seat), hide: the ids of the users they're concealed from, show: the
   * rest (the GM, their players, whoever knows the vehicle), token: the vehicle's }.
   */
  mask(actor, users = game.users) {
    if (!this.on || !actor) return null;
    const token = this.rideOf(actor);
    if (!token) return null;
    const people = this.people(token.actor);
    const owns = (u, doc) => !!u?.isGM || !!doc?.testUserPermission?.(u, "OWNER");
    const mode = Settings.get("occupantsShown");
    const hide = [];
    const show = [];
    for (const u of users ?? []) {
      const strange = concealedFrom({
        gm: !!u.isGM,
        owner: owns(u, actor),
        hidden: !!token.document?.hidden,
        knows: owns(u, token.actor) || people.some((p) => owns(u, p.actor)),
        concealed: this.concealed(token.actor),
        mode
      });
      (strange ? hide : show).push(u.id);
    }
    if (!hide.length) return null;
    return { alias: label({ ride: token.name ?? token.actor?.name ?? "", seat: people.find((p) => p.actor === actor)?.seat ?? "" }), hide, show, token };
  },

  /** What a card open to the table calls someone aboard: their vehicle and seat while they're concealed from anyone, else null (their name will do). */
  alias(actor) {
    return this.mask(actor)?.alias ?? null;
  },

  /* ---------------------------------------- */
  /*  The occupant target                     */
  /* ---------------------------------------- */

  /** A user's stored pick, as it is: { scene, vehicleTokenId, actorUuid } or null. */
  stored(user = game.user) {
    if (user?.id === game.user?.id && this._mine !== undefined) return this._mine;
    return user?.flags?.[MODULE_ID]?.[TARGET_FLAG] ?? null;
  },

  /**
   * A user's occupant target on this scene (default: this user's), while it holds: { vehicleTokenId,
   * actorUuid, token (the vehicle's), actor, seat, name (what this user calls them) }, or null.
   */
  target(user = game.user) {
    const t = this.stored(user);
    if (!t || !this.on) return null;
    const token = globalThis.canvas?.tokens?.get?.(t.vehicleTokenId) ?? null;
    const people = token?.actor ? this.people(token.actor) : [];
    if (!targetHolds(t, { scene: sceneId(), tokens: token ? [token.id] : [], aboard: people.map((p) => p.uuid) })) return null;
    const p = people.find((x) => x.uuid === t.actorUuid);
    return { vehicleTokenId: t.vehicleTokenId, actorUuid: t.actorUuid, token, actor: p.actor, seat: p.seat, get name() {
      return Occupants.label(token, p.actor);
    } };
  },

  /**
   * Make someone aboard a vehicle this user's target. With a token of their own on the scene, that
   * token is targeted the usual way (and no occupant target is kept); without one, the pick is
   * kept on the user and the vehicle's token is targeted for it.
   * @param {object} [o] - add: add to the user's targets (shift); toggle: picking the one picked lets go of it
   * @returns {Promise<object|null>} { token } (their own), the occupant target, or null when it was let go
   */
  async pick(vehicleToken, actor, { add = false, toggle = false } = {}) {
    const token = vehicleToken?.object ?? vehicleToken;
    const who = token?.actor ? this.people(token.actor).find((p) => p.actor === actor || p.uuid === actor) : null;
    if (!who || !this.on) return null;
    const own = this.tokenOf(who.actor, token);
    if (own) {
      await this.clear({ release: !add });
      own.setTarget?.(toggle ? !own.isTargeted : true, { releaseOthers: !add });
      return { token: own };
    }
    const cur = this.target();
    if (toggle && cur?.vehicleTokenId === token.id && cur.actorUuid === who.uuid) return this.clear({ release: true });
    this._busy = true;
    try {
      token.setTarget?.(true, { releaseOthers: !add });
      await this._store({ scene: sceneId(), vehicleTokenId: token.id, actorUuid: who.uuid });
    } finally {
      this._busy = false;
    }
    this.soon?.();
    return this.target();
  },

  /** Let go of this user's occupant target (release: and of the vehicle's token it had targeted). */
  async clear({ release = false } = {}) {
    const t = this.stored();
    if (!t) return null;
    this._busy = true;
    try {
      if (release && t.scene === sceneId()) {
        const token = globalThis.canvas?.tokens?.get?.(t.vehicleTokenId);
        if (token && game.user?.targets?.has?.(token)) token.setTarget?.(false, { releaseOthers: false });
      }
      await this._store(null);
    } finally {
      this._busy = false;
    }
    this.soon?.();
    return null;
  },

  async _store(value) {
    this._mine = value;
    try {
      await game.user.update(value ? { [`flags.${MODULE_ID}.${TARGET_FLAG}`]: value } : { [`flags.${MODULE_ID}.-=${TARGET_FLAG}`]: null });
    } catch (err) {
      console.warn(`${MODULE_ID} | occupant target`, err);
    }
  },

  /** This user's targets changed: an occupant target whose vehicle is no longer among them is let go. */
  _onTargets() {
    if (this._busy) return;
    const t = this.stored();
    if (!t || t.scene !== sceneId()) return;
    if (![...(game.user?.targets ?? [])].some((x) => x.id === t.vehicleTokenId)) this.clear().catch(() => null);
  },

  /**
   * The actor this user means: a token they target comes first, else the occupant they picked,
   * else the caller's fallback (a function or a { actor, token }).
   * @returns {{ actor, token, name, key, occupant: boolean, seat?: string }|null} token: the one to
   *   measure and draw to (for an occupant, the vehicle's); key: what a Netrunner's link to them is kept under
   */
  meant({ fallback = null } = {}) {
    const targets = [...(game.user?.targets ?? [])];
    const occ = this.target();
    const p = precedence({ targets: targets.map((t) => t.id), occupant: occ?.vehicleTokenId ?? null });
    if (p?.kind === "token") {
      const token = targets.find((t) => t.id === p.id);
      return token?.actor ? { actor: token.actor, token, name: token.name, key: token.id, occupant: false } : null;
    }
    if (p?.kind === "occupant") return this.as(occ.token, occ.actor);
    if (targets.length) return null;
    const f = typeof fallback === "function" ? fallback() : fallback;
    return f?.actor ? { actor: f.actor, token: f.token ?? null, name: f.token?.name ?? f.actor.name, key: f.token?.id ?? null, occupant: false, fallback: true } : null;
  },

  /** Someone aboard a vehicle, as `meant` gives them (null when they aren't aboard). */
  as(vehicleToken, actor) {
    const token = vehicleToken?.object ?? vehicleToken;
    const who = token?.actor ? this.people(token.actor).find((p) => p.actor === actor) : null;
    if (!who) return null;
    return { actor, token, name: this.label(token, actor), key: linkKey(token.id, actor.id), occupant: true, seat: who.seat, seatId: who.seatId, uuid: who.uuid };
  },

  /**
   * Of the tokens an attack is aimed at, the ones that stand for someone aboard: { <vehicle token
   * id>: { uuid (as their seat lists them), id, name (what the attack's cards call them: their
   * vehicle and seat while they're concealed from anyone), ride, seat, world (a world actor, whose id
   * Cyberpunk RED's card can find) } },
   * or null. Never the attacker themself.
   */
  forTargets(targets = [], attacker = null) {
    const occ = this.target();
    if (!occ || occ.actor === attacker || !targets.some((t) => t.id === occ.vehicleTokenId)) return null;
    return { [occ.vehicleTokenId]: { uuid: occ.actorUuid, id: occ.actor.id, name: this.alias(occ.actor) ?? occ.name, ride: occ.token.name ?? "", seat: occ.seat, world: !!game.actors?.get?.(occ.actor.id) && game.actors.get(occ.actor.id) === occ.actor } };
  },

  /** The actors a list of targeted tokens stands for: a vehicle's token whose occupant is picked is that occupant. */
  actorsOf(targets = []) {
    const occ = this.target();
    return targets.map((t) => (occ && t.id === occ.vehicleTokenId ? occ.actor : t.actor)).filter(Boolean);
  },

  /** Who this user acts for on a vehicle's token, when they've picked one of their own aboard it; else null (the caller's own guess stands). */
  rider(token) {
    const occ = this.target();
    return occ && token && occ.vehicleTokenId === token.id && occ.actor.isOwner ? occ.actor : null;
  },

  /* ---------------------------------------- */
  /*  Drawing                                 */
  /* ---------------------------------------- */

  _onHover(token, hovered) {
    if (!token?.id) return;
    clearTimeout(this._linger);
    if (hovered) this._hover = token.id;
    else this._linger = setTimeout(() => this._leave(token.id), LINGER);
    this.soon?.();
  },

  _leave(id) {
    if (this._over === id) return;
    if (this._hover === id) this._hover = null;
    this.soon?.();
  },

  /** The vehicle tokens whose rows show now: hovered, controlled, targeted, or holding anyone's occupant target. */
  wanted() {
    const ids = new Set([this._hover, this._over].filter(Boolean));
    for (const t of globalThis.canvas?.tokens?.controlled ?? []) ids.add(t.id);
    for (const t of game.user?.targets ?? []) ids.add(t.id);
    for (const u of game.users ?? []) {
      const s = this.stored(u);
      if (s?.scene === sceneId() && u.active !== false) ids.add(s.vehicleTokenId);
    }
    return tokens().filter((t) => ids.has(t.id) && t.visible !== false && this.isRide(t.actor));
  },

  /** A row's HTML. */
  html(ctx) {
    const K = `${LANG}.Occupants`;
    const chips = ctx.list.map((p) => {
      const who = p.name ?? L(`${K}.Someone`);
      const tip = [who, p.seat, p.disposition ? L(`${K}.Disposition.${p.disposition}`) : null, p.driver ? L(`${K}.${ctx.suit ? "Pilot" : p.linked ? "DriverLinked" : "Driver"}`) : null,
        p.picked ? L(`${K}.Picked`) : L(`${K}.${p.token ? "PickToken" : "Pick"}`)].filter(Boolean).join(" · ");
      const cls = ["ncm-occ", p.driver ? "is-driver" : "", p.linked ? "is-linked" : "", p.anon ? "is-anon" : "", p.picked ? "is-picked" : "", p.disposition ? `is-${p.disposition}` : ""].filter(Boolean).join(" ");
      return `<button type="button" class="${cls}" data-occ="pick" data-uuid="${esc(p.uuid)}" data-tooltip="${esc(tip)}" data-tooltip-direction="UP" aria-label="${esc(tip)}" aria-pressed="${p.picked}">`
        + (p.img ? `<img src="${esc(p.img)}" alt="">` : `<i class="fa-solid fa-user ncm-occ-shade"></i>`)
        + (p.driver ? `<i class="ncm-occ-mark fa-solid ${ctx.suit ? "fa-user-astronaut" : "fa-dharmachakra"}"></i>` : "")
        + (p.linked ? `<i class="ncm-occ-link fa-solid fa-plug"></i>` : "")
        + (p.pips.length ? `<span class="ncm-occ-pips">${p.pips.map((c) => `<i style="background:${esc(c)}"></i>`).join("")}</span>` : "")
        + `</button>`;
    });
    if (ctx.more) chips.push(`<span class="ncm-occ-more" data-tooltip="${esc(L(`${K}.More`, { n: ctx.more }))}" data-tooltip-direction="UP">+${ctx.more}</span>`);
    if (ctx.gm) {
      const tip = L(`${K}.${ctx.concealed ? "Reveal" : "Conceal"}`);
      chips.push(`<button type="button" class="ncm-occ-eye${ctx.concealed ? " is-concealed" : ""}" data-occ="conceal" data-tooltip="${esc(tip)}" data-tooltip-direction="UP" aria-label="${esc(tip)}"><i class="fa-solid ${ctx.concealed ? "fa-eye-slash" : "fa-eye"}"></i></button>`);
    }
    return chips;
  },

  render() {
    if (typeof document === "undefined") return null;
    if (!this.on || !globalThis.canvas?.ready) return this.remove();
    // A pick that no longer holds here (they got out, the token's gone) is let go.
    const mine = this.stored();
    if (mine && mine.scene === sceneId() && !this.target() && !this._busy) this.clear().catch(() => null);
    const seen = new Set();
    for (const token of this.wanted()) {
      const ctx = this.context(token);
      if (!ctx) continue;
      const chips = this.html(ctx);
      const html = chips.join("");
      seen.add(token.id);
      let row = this.rows.get(token.id);
      if (!row) {
        const el = document.createElement("div");
        el.className = "ncm-occ-row";
        el.dataset.token = token.id;
        this._host().append(el);
        row = { el, html: null, count: 0 };
        this.rows.set(token.id, row);
      }
      // Nothing changed: the row is left alone (a tooltip that's open stays open).
      if (row.html !== html) {
        row.el.innerHTML = html;
        row.html = html;
      }
      row.count = chips.length;
    }
    for (const id of [...this.rows.keys()]) if (!seen.has(id)) this._drop(id);
    if (!this.rows.size) return this.remove();
    this.place();
    return this.el;
  },

  _host() {
    if (this.el) return this.el;
    const el = document.createElement("div");
    el.id = ID;
    el.className = "neon-combat";
    el.addEventListener("click", (ev) => this._onClick(ev));
    el.addEventListener("contextmenu", (ev) => this._onContext(ev));
    el.addEventListener("pointerover", (ev) => {
      const id = ev.target.closest?.(".ncm-occ-row")?.dataset.token;
      if (id) this._over = id;
    });
    el.addEventListener("pointerout", (ev) => {
      const row = ev.target.closest?.(".ncm-occ-row");
      if (!row || row.contains(ev.relatedTarget)) return;
      const id = row.dataset.token;
      this._over = null;
      clearTimeout(this._linger);
      this._linger = setTimeout(() => this._leave(id), LINGER);
    });
    document.body.append(el);
    this.el = el;
    return el;
  },

  _drop(id) {
    this.rows.get(id)?.el.remove();
    this.rows.delete(id);
    if (this._hover === id) this._hover = null;
    if (this._over === id) this._over = null;
  },

  remove() {
    this.el?.remove();
    this.el = null;
    this.rows.clear();
    return null;
  },

  placeSoon() {
    if (this._raf || !this.rows.size) return;
    const run = () => {
      this._raf = null;
      this.place();
    };
    this._raf = typeof requestAnimationFrame === "function" ? requestAnimationFrame(run) : setTimeout(run, 16);
  },

  /** Each row over its token, at the size the zoom gives it. */
  place() {
    if (!this.el || typeof window === "undefined") return;
    const screen = { w: window.innerWidth, h: window.innerHeight };
    for (const [id, row] of this.rows) {
      const token = globalThis.canvas?.tokens?.get?.(id);
      const rect = token ? this._rect(token) : null;
      if (!rect) {
        row.el.hidden = true;
        continue;
      }
      const at = layout({ count: row.count, rect, screen });
      row.el.hidden = false;
      row.el.style.left = `${at.left}px`;
      row.el.style.top = `${at.top}px`;
      row.el.style.setProperty("--ncm-occ-size", `${at.size}px`);
    }
  },

  /** A token's box on the page, in pixels. */
  _rect(token) {
    const c = globalThis.canvas;
    const scale = Number(c?.stage?.scale?.x) || 1;
    const size = Number(c?.grid?.size) || 100;
    const at = { x: Number(token.x ?? token.document?.x) || 0, y: Number(token.y ?? token.document?.y) || 0 };
    const w = Number(token.w) || (Number(token.document?.width) || 1) * size;
    const h = Number(token.h) || (Number(token.document?.height) || 1) * size;
    let p = null;
    if (typeof c?.clientCoordinatesFromCanvas === "function") p = c.clientCoordinatesFromCanvas(at);
    else if (c?.stage?.worldTransform) {
      const t = c.stage.worldTransform;
      const view = c.app?.view?.getBoundingClientRect?.() ?? { left: 0, top: 0 };
      p = { x: t.a * at.x + t.tx + view.left, y: t.d * at.y + t.ty + view.top };
    }
    return p ? { x: p.x, y: p.y, w: w * scale, h: h * scale } : null;
  },

  _chip(ev) {
    const chip = ev.target.closest?.("[data-occ]");
    const token = globalThis.canvas?.tokens?.get?.(chip?.closest(".ncm-occ-row")?.dataset.token);
    if (!chip || !token) return null;
    ev.preventDefault();
    ev.stopPropagation();
    return { chip, token, who: chip.dataset.uuid ? this.people(token.actor).find((p) => p.uuid === chip.dataset.uuid) ?? null : null };
  },

  _onClick(ev) {
    const hit = this._chip(ev);
    if (!hit) return null;
    const fail = (err) => {
      console.error(`${MODULE_ID} | occupants`, err);
      ui.notifications?.error(err.message);
    };
    if (hit.chip.dataset.occ === "conceal") return this.setConcealed(hit.token.actor, !this._concealedFor(hit.token)).catch(fail);
    if (!hit.who) return null;
    return this.pick(hit.token, hit.who.actor, { add: ev.shiftKey, toggle: true }).catch(fail);
  },

  /** A portrait's context click: that actor's sheet, for their owners and the GM. */
  _onContext(ev) {
    const hit = this._chip(ev);
    if (hit?.who?.actor?.isOwner) Compat.openSheet(hit.who.actor);
  }
};
