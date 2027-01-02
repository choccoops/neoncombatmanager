import { MODULE_ID, LANG } from "../constants.js";
import { Compat } from "../compat.js";
import { Settings } from "../settings.js";
import { Dv } from "../arsenal/dv.js";
import { DvDisplay } from "../arsenal/dv-display.js";
import { Diwako, storedSetting } from "../arsenal/diwako.js";
import { Occupants } from "../chase/occupants.js";
import { debounce, esc, L } from "../util.js";
import { OLD_KEYS, carryPlan, modeOn, place } from "./hover-data.js";
import { baseOf, CONCEALED_FLAG, coverBetween, dvOf, gateOf, lineBetween, selected, systemOk, underPointer } from "./hover-facts.js";
import { dvHtml, healthText, intelHtml, rangeHtml } from "./hover-view.js";

/** Called before the info is drawn: (token, snapshot, { user, tier }); add lines to snapshot.extra. */
export const HOVER_HOOK = `${MODULE_ID}.hoverInfo`;
/** The other module with a hover panel: while it's on, its parts show and ours that do the same don't. */
export const OTHER_ID = "mmutons-cpr-hover-info";
/** Its switch for each part, and whether that part is on in it when nobody has said. */
const OTHER = { intel: ["showHoverInfo", true], dv: ["showDVDisplay", true], range: ["showDistanceDisplay", true], line: ["showTargetLine", false] };
const ID = "ncm-hover";
const CLAIM = "ncm-hover";
/** The key held this long is a look, not a switch. */
const PEEK = 500;

const T = (k, d) => L(`${LANG}.HoverInfo.${k}`, d);
const clone = (v) => foundry.utils.deepClone(v);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const frame = (fn) => (typeof requestAnimationFrame === "function" ? requestAnimationFrame(fn) : setTimeout(fn, 0));
const firstTarget = () => [...(game.user?.targets ?? [])][0] ?? null;

/**
 * Tactical hover info: point at a token and see how far it is, what it is (as much as you may
 * know) and what your weapons need to hit it. The rules are in hover-data.js, the reading in
 * hover-facts.js, the words in hover-view.js; this is when it shows, and where. Plain DOM over the
 * map, like the occupants' portraits. It only ever reads: no document is changed.
 */
export const Hover = {
  el: null,
  /** The tokens Foundry says are hovered. Its highlight key hovers them all: the pointer decides. */
  under: new Set(),
  /** What's showing: { token, from, snap, pinned, aimed }. */
  open: null,
  /** `<token>|<selected token>` -> its snapshot, until something changes. */
  cache: new Map(),
  /** Every opening, refresh and closing takes a number: an answer that comes back to a newer one is dropped. */
  turn: 0,
  _timer: null,

  init() {
    game.keybindings.register(MODULE_ID, "hoverPin", {
      name: `${LANG}.HoverInfo.Key`, hint: `${LANG}.HoverInfo.KeyHint`, editable: [],
      onDown: (ctx) => this.keyDown(ctx), onUp: () => this.keyUp()
    });
    DvDisplay.gate = (token) => gateOf(token, { from: selected() }).open;
    Hooks.on("hoverToken", (token, on) => this.onHover(token, on));
    Hooks.on("targetToken", (user) => {
      if (user?.id === game.user?.id && this.open?.aimed && firstTarget() !== this.open.token) this.unpin();
    });
    // What's known has changed: forget it, and look again.
    for (const h of ["updateToken", "updateActor", "createItem", "updateItem", "deleteItem", "createActiveEffect", "updateActiveEffect", "deleteActiveEffect",
      "controlToken", "combatStart", "updateCombat", "deleteCombat", "createWall", "updateWall", "deleteWall", "createToken", "updateScene", "updateUser",
      "createRollTable", "updateRollTable", "deleteRollTable", "updateSetting", `${MODULE_ID}.dvChanged`, `${MODULE_ID}.hoverChanged`, `${MODULE_ID}.refreshUI`,
      `${MODULE_ID}.coverChanged`, `${MODULE_ID}.linksChanged`, `${MODULE_ID}.conditionsChanged`]) Hooks.on(h, () => this.changed());
    for (const h of [`${MODULE_ID}.dvChanged`, `${MODULE_ID}.hoverChanged`]) Hooks.on(h, () => this.syncDv());
    // It may have walked out of sight, or under a cloak.
    Hooks.on("sightRefresh", () => this.check());
    Hooks.on("refreshToken", (token, flags) => {
      // Something is being dragged.
      if (token?.isPreview) return this.open && !this.open.pinned ? this.close() : null;
      if (!this.open || (token !== this.open.token && token !== this.open.from)) return null;
      if (!this.check()) return null;
      if (flags?.refreshPosition || flags?.refreshElevation) this.changed();
      return this.placeSoon();
    });
    Hooks.on("drawMeasuredTemplate", (t) => t?.isPreview && this.open && !this.open.pinned && this.close());
    Hooks.on("renderTokenHUD", () => this.open && !this.open.pinned && this.close());
    for (const h of ["canvasPan", `${MODULE_ID}.occupantsDrawn`]) Hooks.on(h, () => this.placeSoon());
    for (const h of ["destroyToken", "deleteToken"]) Hooks.on(h, (t) => this.gone(t));
    Hooks.on("canvasTearDown", () => {
      this.under.clear();
      this.cache.clear();
      this.close();
    });
    Hooks.on("getHeaderControlsItemSheetV2", (sheet, controls) => {
      const b = this.itemControl(sheet?.item ?? sheet?.document, sheet);
      if (b) controls.unshift(b);
    });
    this._again = debounce(() => this.refresh(), 60);
  },

  /* ---------------------------------------- */
  /*  What runs here                          */
  /* ---------------------------------------- */

  /** Does the other module do this part itself? A part it has switched off is free for ours. */
  otherHas(part) {
    if (!game.modules.get(OTHER_ID)?.active) return false;
    const [key, def] = OTHER[part];
    try {
      return !!(game.settings.get(OTHER_ID, key) ?? def);
    } catch {
      return true;
    }
  },

  /** Is the hover info on at this table, and which of its parts are ours to draw? */
  get active() {
    const features = { intel: false, range: false, line: false, dv: false };
    if (!systemOk()) return { on: false, reason: "system", features };
    if (!Settings.get("hoverEnabled")) return { on: false, reason: "off", features };
    for (const k of Object.keys(features)) features[k] = !this.otherHas(k);
    features.dv &&= !Diwako.owns("dv") && !!Settings.get("arsenalDvDisplay");
    return { on: Object.values(features).some(Boolean), reason: game.modules.get(OTHER_ID)?.active ? "thirdParty" : null, features };
  },

  /** Which parts this player has showing now. */
  shows() {
    const { on, features: f } = this.active;
    const fight = !!game.combat?.started;
    const mode = (part, key) => on && f[part] && modeOn(Settings.get(key), fight);
    return { intel: mode("intel", "hoverIntel"), range: mode("range", "hoverRange"), line: mode("line", "hoverLine"), dv: this.dvHere && (!Settings.get("dvOnlyInCombat") || fight) };
  },

  /** Do DVs show in the panel for this player (whether or not there's a fight on)? Not under another display's claim. */
  get dvHere() {
    return this.active.features.dv && !!Settings.get("dvShow") && Settings.get("dvWhere") !== "canvas" && ![...DvDisplay.claims].some((c) => c !== CLAIM);
  },

  /** The labels on the map stay away while the panel has the DVs to itself, or the other module draws its own. */
  syncDv() {
    const a = this.active;
    const mine = (a.features.dv && Settings.get("dvWhere") === "panel") || (a.reason === "thirdParty" && this.otherHas("dv"));
    if (mine === DvDisplay.claims.has(CLAIM)) return mine;
    if (mine) DvDisplay.claim(CLAIM);
    else DvDisplay.release(CLAIM);
    return mine;
  },

  /* ---------------------------------------- */
  /*  Pointing                                */
  /* ---------------------------------------- */

  onHover(token, on) {
    if (!token || token.isPreview) return;
    if (on) this.under.add(token);
    else {
      this.under.delete(token);
      if (this.open?.token === token && !this.open.pinned) this.close();
    }
    this.soon();
  },

  /** Once the pointer has rested. */
  soon() {
    clearTimeout(this._timer);
    this._timer = null;
    if (!this.under.size || this.open?.pinned) return;
    this._timer = setTimeout(() => {
      this._timer = null;
      this.pick();
    }, Number(Settings.get("hoverDelay")) || 0);
  },

  /** Open on the token the pointer is really over. */
  pick() {
    if (this.open?.pinned || Compat.canvasBusy) return null;
    const token = [...this.under].reverse().find((t) => !t.destroyed && underPointer(t));
    if (!token) return null;
    return this.open?.token === token ? this.open : this.show(token);
  },

  /** Is what's showing still theirs to see? Closes it when it isn't. */
  check() {
    if (!this.open) return false;
    const { token, from } = this.open;
    if (!token.destroyed && gateOf(token, { from }).open) return true;
    this.close();
    return false;
  },

  changed() {
    this.cache.clear();
    if (this.check()) this._again?.();
  },

  gone(t) {
    const id = t?.id;
    for (const u of [...this.under]) if (u.id === id) this.under.delete(u);
    this.cache.clear();
    if (this.open?.token.id === id) this.close();
    else if (this.open?.from?.id === id) this._again?.();
  },

  /* ---------------------------------------- */
  /*  Pinning                                 */
  /* ---------------------------------------- */

  /** Keep a token's info up, or (null) let it go. Whether it's up. */
  pin(token = null, { aimed = firstTarget() === token } = {}) {
    if (!token) {
      this.unpin();
      return false;
    }
    if (!this.active.on || !gateOf(token, { from: selected() }).open) return false;
    this._focus ??= globalThis.document?.activeElement ?? null;
    this.show(token, { pinned: true, aimed });
    return true;
  },

  unpin() {
    if (!this.open?.pinned) return;
    const back = this._focus;
    this._focus = null;
    this.close();
    if (back?.isConnected) back.focus?.({ preventScroll: true });
    this.soon();
  },

  /** The key: a tap switches the info on this user's target (or what they point at) on or off; held, it goes with the key. */
  keyDown(ctx) {
    if (ctx?.repeat) return true;
    if (this.open?.pinned) {
      this.unpin();
      this._down = null;
      return true;
    }
    const token = firstTarget() ?? this.open?.token ?? [...this.under].find(underPointer) ?? null;
    if (!token || !this.pin(token)) {
      if (!token) ui.notifications.info(T("NoTarget"));
      return true;
    }
    this._down = Date.now();
    return true;
  },

  keyUp() {
    const held = this._down ? Date.now() - this._down : 0;
    this._down = null;
    if (held >= PEEK) this.unpin();
    return true;
  },

  /* ---------------------------------------- */
  /*  Working it out                          */
  /* ---------------------------------------- */

  /** Listeners of the hook get a copy; only the lines they add come back. */
  async extras(token, snap, user = game.user) {
    const copy = clone(snap);
    try {
      Hooks.callAll(HOVER_HOOK, token, copy, { user, tier: snap.tier });
    } catch (err) {
      console.error(`${MODULE_ID} | ${HOVER_HOOK}`, err);
    }
    return Array.isArray(copy.extra) ? copy.extra.filter((x) => x && typeof x === "object") : snap.extra;
  },

  /**
   * What a user would be told of a token, as plain data; null when that's nothing. For another
   * player than this one, whether they can see the token isn't known here: pass visible: true if so.
   */
  async snapshot(token, { from, user = game.user, visible } = {}) {
    let source = from === undefined && user === game.user ? selected(user) : from ?? null;
    if (source && !source.actor?.testUserPermission?.(user, "OWNER")) source = null;
    const snap = baseOf(token, { from: source, user, visible });
    if (!snap) return null;
    snap.dv = await dvOf(token, { from: source, user }).catch(() => []);
    if (snap.range) snap.range.cover = this.cover(token, source, snap, user);
    // The tables took a moment: it may have been hidden in it.
    if (!gateOf(token, { from: source, user, ...(visible === undefined ? {} : { visible }) }).open) return null;
    snap.extra = await this.extras(token, snap, user);
    return snap;
  },

  cover(token, from, snap, user = game.user) {
    try {
      return coverBetween(from, token, { user, full: snap.tier === "full" });
    } catch (err) {
      console.warn(`${MODULE_ID} | hover info, cover`, err);
      return null;
    }
  },

  /** Open on a token: what's known at once first, then the DVs if their tables take a while, then the cover. */
  async show(token, { pinned = false, aimed = false } = {}) {
    const turn = ++this.turn;
    const shows = this.shows();
    if (!Object.values(shows).some(Boolean) && !pinned) return null;
    const from = selected();
    const key = `${token.id}|${from?.id ?? ""}`;
    let snap = this.cache.get(key);
    const known = !!snap;
    // Kept answers go through the gate again like any other.
    if (known && !gateOf(token, { from }).open) snap = null;
    if (!known) snap = baseOf(token, { from });
    if (!snap) {
      this.close();
      return null;
    }
    // Someone else's panel doesn't wait on screen for this one's answers.
    if (this.open && this.open.token !== token) this.remove();
    this.open = { token, from, snap, pinned, aimed, fresh: true };
    if (known) return this.draw();
    snap.extra = await this.extras(token, snap);
    const late = () => turn !== this.turn || !this.check();
    const rows = dvOf(token, { from }).catch((err) => {
      console.warn(`${MODULE_ID} | hover info, DVs`, err);
      return [];
    });
    const quick = await Promise.race([rows, wait(16)]);
    if (late()) return null;
    if (quick) snap.dv = quick;
    this.draw();
    if (!quick) {
      snap.dv = await rows;
      if (late()) return null;
      this.draw();
    }
    await wait(0);
    if (late()) return null;
    if (snap.range) {
      snap.range.cover = this.cover(token, from, snap);
      if (snap.range.cover) this.draw();
    }
    this.cache.set(key, snap);
    return this.open;
  },

  /** What's open, worked out again and drawn in one go. */
  async refresh() {
    if (!this.check()) return null;
    const turn = ++this.turn;
    const { token } = this.open;
    const from = selected();
    const snap = await this.snapshot(token, { from });
    if (turn !== this.turn || !this.check()) return null;
    if (!snap) return this.close();
    this.cache.set(`${token.id}|${from?.id ?? ""}`, snap);
    Object.assign(this.open, { from, snap });
    return this.draw();
  },

  /* ---------------------------------------- */
  /*  Drawing                                 */
  /* ---------------------------------------- */

  host() {
    if (this.el) return this.el;
    const el = document.createElement("div");
    el.id = ID;
    el.className = "neon-combat ncm-hover";
    el.innerHTML = '<svg class="ncm-hv-line" aria-hidden="true"><line></line></svg><div class="ncm-hv-range"></div><section class="ncm-hv-intel"></section><section class="ncm-hv-dv"></section><p class="ncm-hv-live" aria-live="polite"></p>';
    el.addEventListener("click", (ev) => ev.target.closest?.('[data-hover="close"]') && this.unpin());
    el.addEventListener("keydown", (ev) => {
      if (ev.key !== "Escape" || !this.open?.pinned) return;
      ev.preventDefault();
      ev.stopPropagation();
      this.unpin();
    });
    document.body.append(el);
    const part = (c) => el.querySelector(`.ncm-hv-${c}`);
    this.el = el;
    this.parts = { line: part("line"), range: part("range"), intel: part("intel"), dv: part("dv"), live: part("live") };
    // Over the interface rather than the map: Foundry may not say the pointer left the token.
    this._off = (ev) => {
      if (this.open && !this.open.pinned && ev.target !== (canvas?.app?.canvas ?? canvas?.app?.view) && !el.contains(ev.target)) this.close();
    };
    globalThis.document.addEventListener?.("pointerover", this._off);
    return el;
  },

  draw() {
    const o = this.open;
    if (!o) return null;
    const shows = this.shows();
    const { snap, pinned } = o;
    const intel = shows.intel ? intelHtml(snap, { pinned }) : "";
    const several = (canvas?.tokens?.controlled?.length ?? 0) > 1;
    const html = {
      range: shows.range ? rangeHtml(snap) : "", intel,
      dv: shows.dv ? dvHtml(snap, { pinned, from: several ? o.from?.document?.name ?? o.from?.name : "", close: pinned && !intel }) : ""
    };
    o.line = shows.line && lineBetween(o.from, o.token, snap.range);
    if (!Object.values(html).some(Boolean) && !o.line) {
      // Nothing to say yet: what's still being read may have something.
      this.remove();
      return o;
    }
    const el = this.host();
    for (const [k, v] of Object.entries(html)) {
      if (this.parts[k].innerHTML !== v) this.parts[k].innerHTML = v;
      this.parts[k].hidden = !v;
    }
    this.parts.line.toggleAttribute("hidden", !o.line);
    this.parts.intel.dataset.disposition = snap.disposition ?? "";
    el.dataset.palette = Settings.get("hoverPalette") === "safe" ? "safe" : "neon";
    el.style.setProperty("--ncm-hv-scale", String(Number(Settings.get("hoverScale")) || 1));
    el.classList.toggle("is-pinned", !!pinned);
    if (o.fresh) el.classList.toggle("is-fading", !!Settings.get("fxMotion"));
    if (pinned) {
      const name = snap.name ?? L(`${LANG}.Carousel.Unknown`);
      el.setAttribute("role", "region");
      el.setAttribute("aria-label", T("Region", { name }));
      el.setAttribute("tabindex", "-1");
      el.removeAttribute("aria-hidden");
      if (o.fresh) {
        el.focus?.({ preventScroll: true });
        const said = [name, snap.intel && shows.intel ? healthText(snap.health, snap.kind === "vehicle") : ""].filter(Boolean).join(". ");
        // A live region speaks what changes in it, not what it's born with.
        setTimeout(() => this.open === o && this.parts && (this.parts.live.textContent = said), 50);
      }
    } else {
      el.setAttribute("aria-hidden", "true");
      for (const a of ["role", "aria-label", "tabindex"]) el.removeAttribute(a);
    }
    o.fresh = false;
    this.place();
    return o;
  },

  placeSoon() {
    if (!this.open || !this.el || this._frame) return;
    this._frame = true;
    frame(() => {
      this._frame = false;
      this.place();
    });
  },

  /** Beside the token where it's drawn now; nothing is worked out again. */
  place() {
    const o = this.open;
    if (!o || !this.el) return null;
    const rect = Compat.tokenRect(o.token);
    if (!rect) return null;
    const size = (p) => (p.hidden ? null : { w: Math.ceil(p.offsetWidth || 0), h: Math.ceil(p.offsetHeight || 0) });
    const { range, intel, dv, line } = this.parts;
    const labelled = DvDisplay.shown.has(o.token.id) || (Dv.diwako && Dv.prefs().show && (!Dv.prefs().onlyInCombat || game.combat?.started));
    const at = place({
      rect, sizes: { range: size(range), intel: size(intel), dv: size(dv) }, screen: { w: window.innerWidth, h: window.innerHeight },
      occupants: Occupants.boxOf(o.token), labels: labelled ? (Dv.prefs().right ? "right" : "left") : null
    });
    for (const [k, p] of Object.entries(at)) if (p) Object.assign(this.parts[k].style, { left: `${p.x}px`, top: `${p.y}px` });
    const other = o.line ? Compat.tokenRect(o.from) : null;
    if (other) {
      const l = line.querySelector("line");
      for (const [k, v] of Object.entries({ x1: other.x + other.w / 2, y1: other.y + other.h / 2, x2: rect.x + rect.w / 2, y2: rect.y + rect.h / 2 })) l?.setAttribute(k, String(Math.round(v)));
    }
    return at;
  },

  remove() {
    if (this._off) globalThis.document?.removeEventListener?.("pointerover", this._off);
    this._off = null;
    this.el?.remove();
    this.el = this.parts = null;
  },

  close() {
    this.turn++;
    this.open = null;
    this._again?.cancel?.();
    this.remove();
    return null;
  },

  /* ---------------------------------------- */
  /*  The GM's word on an item                */
  /* ---------------------------------------- */

  /** The item sheet's header control: keep it off the panel for those it doesn't belong to, or don't. GM. */
  itemControl(item, sheet = null) {
    if (!game.user?.isGM || !item || !(["weapon", "armor"].includes(item.type) || (item.type === "cyberware" && item.system?.isWeapon))) return null;
    const on = !!item.flags?.[MODULE_ID]?.[CONCEALED_FLAG];
    return {
      label: `${LANG}.HoverInfo.${on ? "Reveal" : "Conceal"}`, icon: `fa-solid ${on ? "fa-eye" : "fa-eye-slash"}`, action: "ncmConcealItem",
      onClick: async () => {
        await item.setFlag(MODULE_ID, CONCEALED_FLAG, !item.flags?.[MODULE_ID]?.[CONCEALED_FLAG]);
        // A sheet draws its header menu once, as it opens: asked for its window again, it says what the next click does.
        await sheet?.render?.({ window: {} });
      }
    };
  },

  /* ---------------------------------------- */
  /*  Beside the other hover module           */
  /* ---------------------------------------- */

  /** Its settings, once it's off: each browser's, and the world's by the GM. Only where nobody has chosen here. Returns what changed. */
  async carryOver() {
    const done = [];
    if (game.modules.get(OTHER_ID)?.active) return done;
    for (const scope of ["client", "world"]) {
      const world = scope === "world";
      const carried = world ? Settings.get("hoverCarried") ?? {} : null;
      if (world ? !Compat.isActiveGM || carried.at : Settings.get("hoverCarriedClient")) continue;
      const old = Object.fromEntries(OLD_KEYS[scope].map((k) => [k, storedSetting(OTHER_ID, scope, k)]).filter(([, v]) => v !== undefined));
      if (!Object.keys(old).length) continue;
      const wrote = {};
      for (const [key, value] of Object.entries(carryPlan(scope, old))) {
        const now = Settings.get(key);
        if (storedSetting(MODULE_ID, scope, key) !== undefined || now !== Settings.def(key)?.default || now === value) continue;
        await Settings.set(key, value);
        wrote[key] = value;
      }
      done.push(...Object.keys(wrote));
      if (world) await Settings.set("hoverCarried", { ...carried, at: Date.now(), settings: wrote });
      else await Settings.set("hoverCarriedClient", true);
    }
    return done;
  },

  async ready() {
    let carried = [];
    try {
      carried = await this.carryOver();
    } catch (err) {
      console.error(`${MODULE_ID} | hover info settings`, err);
    }
    this.syncDv();
    if (!Compat.isActiveGM) return carried;
    if (carried.length) ui.notifications.info(T("Carried", { list: carried.map((k) => L(`${LANG}.Settings.${k}.name`)).join(", ") }));
    const kept = Settings.get("hoverCarried") ?? {};
    const other = game.modules.get(OTHER_ID);
    if (other?.active && !kept.noticed) {
      ui.notifications.info(T("OtherOn", { module: esc(other.title ?? OTHER_ID) }), { permanent: true });
      await Settings.set("hoverCarried", { ...kept, noticed: true });
    }
    return carried;
  },

  /* ---------------------------------------- */
  /*  For the console                         */
  /* ---------------------------------------- */

  /** Why a token's info shows what it does. */
  async why(token = this.open?.token ?? canvas?.tokens?.hover ?? firstTarget()) {
    const active = this.active;
    const out = { ...active, inCombat: !!game.combat?.started, selected: selected()?.name ?? null, token: token?.name ?? null };
    const part = (name, key) => (!active.on ? active.reason : !active.features[name] ? "another module" : !modeOn(Settings.get(key), out.inCombat) ? `setting: ${Settings.get(key)}` : null);
    const why = {
      intel: part("intel", "hoverIntel"), range: part("range", "hoverRange") ?? (selected() ? null : "nothing selected"), line: part("line", "hoverLine") ?? (selected() ? null : "nothing selected"),
      dv: this.shows().dv ? (selected() ? null : "nothing selected") : Diwako.owns("dv") ? "another module" : `setting: ${Settings.get("dvWhere")}`
    };
    out.parts = Object.fromEntries(Object.entries(why).map(([k, reason]) => [k, { shown: !reason, reason }]));
    if (!token) return out;
    out.gate = gateOf(token, { from: selected() });
    out.pointerOver = underPointer(token);
    out.snapshot = await this.snapshot(token);
    out.tier = out.snapshot?.tier ?? null;
    out.dvs = await Dv.why(token);
    return out;
  }
};
