import { MODULE_ID, TEMPLATE_PATH, LANG } from "../constants.js";
import { Compat } from "../compat.js";
import { Settings } from "../settings.js";
import { Hack } from "../hack/hack.js";
import { debounce, L } from "../util.js";
import { Chase } from "./chase.js";
import { Rides } from "./rides.js";
import { Occupants } from "./occupants.js";
import { maySee, pickRide, view } from "./gauge-data.js";

const ID = "ncm-dash-gauge";
/** Token changes that can't change a dash: where it stands and how it's turned. */
const MOVES = new Set(["_id", "x", "y", "elevation", "rotation", "sort"]);
/** Whatever can change what a dash reads, or whose it is. */
const WATCH = [
  // SDP, SP, flags (NOS, spike strips, NewDash, a Netrunner's links), who's in which seat
  "updateActor",
  // magazines, armor ablated or swapped, upgrades mounted, a Neuroport installed
  "createItem", "updateItem", "deleteItem",
  // driving by Personal Link, No NewDash, the quickhacks that bite in a chase
  "createActiveEffect", "updateActiveEffect", "deleteActiveEffect",
  // whose gauge: the token picked, the vehicles on the scene, the user's character
  "controlToken", "createToken", "deleteToken", "canvasReady", "updateUser",
  // the chase
  "createCombat", "updateCombat", "deleteCombat",
  `${MODULE_ID}.refreshUI`
];

/**
 * The NewDash gauge: the vehicle's diagnostics on screen for whoever's linked to it. Its driver
 * (or a suit's pilot) and anyone aboard with a Neuroport see their ride's SDP, SP, MOVE, what its
 * weapons, NOS and spike strips have left, and a warning when a Netrunner they know of is in its
 * systems; the GM sees the same for the ride of the token they've picked.
 *
 * Plain DOM on the page (no Application window), like the carousel, so it's the same on v12 and
 * v13: one small box against the right edge of the play area, under the Alert countdown. Only the
 * box takes clicks. The rules of what's shown are in scripts/chase/gauge-data.js.
 */
export const Gauge = {
  el: null,
  _html: null,

  init() {
    const soon = debounce(() => this.render().catch((err) => console.error(`${MODULE_ID} | NewDash gauge`, err)), 80);
    this.soon = soon;
    for (const h of WATCH) Hooks.on(h, () => soon());
    // A token's name or look, not every step it takes.
    Hooks.on("updateToken", (doc, changed) => {
      if (Object.keys(changed ?? {}).some((k) => !MOVES.has(k))) soon();
    });
    Hooks.on("collapseSidebar", () => setTimeout(() => this.place(), 250));
    if (typeof window !== "undefined") window.addEventListener?.("resize", debounce(() => this.place(), 100));
  },

  /** On for the world (the GM's setting) and for this user (their own). */
  get enabled() {
    return !!Settings.get("dashGauge") && !!Settings.get("dashGaugeShow");
  },

  get collapsed() {
    return !!Settings.get("dashGaugeCollapsed");
  },

  /**
   * Whose dash this user reads: { token (the ride's), vehicle, actor (who reads it; the GM's may
   * be null), gm }, or null. A player: the ride of the one token they've picked (their own
   * character aboard it, when it's the ride's token), else of their assigned character, when
   * they're at its wheel or aboard with a Neuroport. The GM: the ride of the token they've picked,
   * its own or the one it's aboard.
   */
  target() {
    const controlled = globalThis.canvas?.tokens?.controlled ?? [];
    const token = controlled.length === 1 ? controlled[0] : null;
    if (game.user?.isGM) {
      if (!token?.actor) return null;
      if (Rides._isRide(token.actor)) return Rides.hasNewDash(token.actor) ? { token, vehicle: token.actor, actor: null, gm: true } : null;
      const ride = pickRide(Rides.aboard(token.actor).filter((r) => Rides.hasNewDash(r.vehicle)));
      return ride ? { token: ride.token, vehicle: ride.vehicle, actor: token.actor, gm: true } : null;
    }
    const who = [];
    if (token?.actor) {
      if (Rides._isRide(token.actor)) {
        const rider = Occupants.rider(token) ?? Chase.rider(token) ?? Rides.rider(token);
        if (rider) who.push({ actor: rider, only: token });
      } else if (token.actor.isOwner) who.push({ actor: token.actor });
    }
    if (game.user?.character) who.push({ actor: game.user.character });
    for (const { actor, only } of who) {
      const port = Rides.hasNeuroport(actor);
      const rides = Rides.aboard(actor).filter((r) => (!only || r.token === only) && maySee({ dash: Rides.hasNewDash(r.vehicle), aboard: true, driving: r.driving, port }));
      const ride = pickRide(rides);
      if (ride) return { token: ride.token, vehicle: ride.vehicle, actor, gm: false };
    }
    return null;
  },

  /** What the template draws for a target (default: this user's), or null with nothing to show. */
  context(target = this.target()) {
    const v = target ? view(Rides.dash(target.token), { name: target.token.name ?? target.vehicle.name, collapsed: this.collapsed }) : null;
    if (!v) return null;
    const unit = globalThis.canvas?.scene?.grid?.units || "m";
    const K = `${LANG}.Gauge`;
    return {
      ...v,
      id: target.token.id,
      gm: target.gm,
      kicker: L(`${K}.${v.suit ? "Suit" : "Title"}`),
      icon: v.suit ? "fa-solid fa-user-astronaut" : "fa-solid fa-gauge-high",
      band: L(`${K}.Band.${v.sdp.band}`),
      spTip: L(`${K}.${v.sp.ablated ? "SpAblated" : "SpWhole"}`, { value: v.sp.value, full: v.sp.full, lost: v.sp.ablated }),
      unit,
      chaseText: v.chase ? (v.chase.out ? L(`${K}.ChaseOut`) : L(`${K}.Chase`, { speed: v.chase.speed, dv: v.chase.dv })) : "",
      linkedTip: v.linked ? L(`${K}.Linked`, { who: v.driver ?? "" }) : "",
      intruderNames: v.intruders.join(", "),
      collapseTip: L(`${K}.${v.collapsed ? "Expand" : "Collapse"}`)
    };
  },

  async render() {
    if (typeof document === "undefined") return null;
    const data = this.enabled ? this.context() : null;
    if (!data) return this.remove();
    const html = await Compat.renderTemplate(`${TEMPLATE_PATH}/dash-gauge.hbs`, data);
    if (!this.el) {
      this.el = document.createElement("aside");
      this.el.id = ID;
      this.el.addEventListener("click", (ev) => this._onClick(ev));
      document.body.append(this.el);
      this._html = null;
    }
    this.el.className = `neon-combat ncm-dash-gauge is-${data.tone}${data.collapsed ? " is-collapsed" : ""}${data.sdp.destroyed ? " is-destroyed" : ""}`;
    this.el.dataset.token = data.id;
    // Nothing changed: leave the page alone (a tooltip that's open stays open).
    if (html !== this._html) {
      this.el.innerHTML = html;
      this._html = html;
    }
    this.place();
    return this.el;
  },

  /**
   * Against the right edge of the play area (left of the sidebar, wherever it ends), under the
   * Alert countdown; pulled in on a window too narrow or too short to hold it there.
   */
  place() {
    if (!this.el || typeof window === "undefined") return;
    const middle = document.getElementById("ui-middle")?.getBoundingClientRect?.();
    const box = this.el.getBoundingClientRect();
    const edge = middle?.width ? window.innerWidth - middle.right + 12 : 328;
    const right = Math.max(8, Math.min(edge, window.innerWidth - box.width - 8));
    const top = Math.max(8, Math.min(250, window.innerHeight - box.height - 96));
    this.el.style.setProperty("--ncm-dg-right", `${Math.round(right)}px`);
    this.el.style.setProperty("--ncm-dg-top", `${Math.round(top)}px`);
  },

  remove() {
    this.el?.remove();
    this.el = null;
    this._html = null;
    return null;
  },

  async _onClick(ev) {
    const btn = ev.target.closest?.("[data-ncm]");
    if (!btn) return null;
    ev.preventDefault();
    ev.stopPropagation();
    if (btn.dataset.ncm === "collapse") {
      await Settings.set("dashGaugeCollapsed", !this.collapsed);
      return this.render();
    }
    if (btn.dataset.ncm === "card") return this.openCard();
    return null;
  },

  /** The full readout, as the card the Action HUD's NewDash line posts. */
  openCard(target = this.target()) {
    if (!target) return null;
    // The GM reads any ride's; as someone aboard when there is someone, else on their own word.
    if (target.gm) return Rides.showDash(target.actor ?? Hack.driver(target.vehicle), target.token.id, { gm: true });
    return Rides.showDash(target.actor, target.token.id);
  }
};
