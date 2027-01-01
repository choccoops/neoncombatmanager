import { MODULE_ID, LANG } from "../constants.js";
import { CPR } from "../cpr.js";
import { Socket } from "../socket.js";
import { Rights } from "../rights.js";
import { Cards } from "../combat/cards.js";
import { Hack } from "../hack/hack.js";
import { Conditions } from "../conditions/engine.js";
import { Vehicles } from "../vehicle-source.js";
import { Compat } from "../compat.js";
import { L, esc, debounce } from "../util.js";
import * as Rules from "./rules.js";
import { Chase, NOS_FLAG } from "./chase.js";
import { hasNewDash, hasNeuroport, isSuit, linkBlock, rounds, LINK_DRIVE, NO_DASH } from "./newdash.js";

const ICON = "icons/svg/wing.svg";
/** Vehicle actor flag (under the module scope): its Security Upgrade's locks are sealed. */
export const LOCK_FLAG = "locked";
/** Vehicle actor flag (under the module scope): spike strips dropped since they were last reloaded, { used }. */
export const STRIP_FLAG = "strips";

/** Spike strips still aboard: one per install, less the ones dropped. */
export const stripsLeft = (installed, used) => Math.max(0, (Number(installed) || 0) - Math.max(0, Number(used) || 0));

/** What an upgrade's name says a Security Upgrade's bypass DV is: Simple 15, Complex 17, Advanced 21; Hardwired Locks on it, +2. */
export function securityDv(names = []) {
  const all = names.map((x) => String(x ?? ""));
  const n = all.find((x) => /^security (upgrade|system)/i.test(x));
  if (!n) return null;
  return (/advanced/i.test(n) ? 21 : /complex/i.test(n) ? 17 : 15) + (all.some((x) => /^hardwired locks/i.test(x)) ? 2 : 0);
}

/** The upgrades by name on a vehicle that are things its driver uses: { nos, plow, strips, security }. */
export function driverKit(names = []) {
  const count = (re) => names.filter((n) => re.test(String(n ?? ""))).length;
  return { nos: count(/^nos\b|nitro/i), plow: count(/^combat plow/i) > 0, strips: count(/^deployable spike strip/i), security: securityDv(names) };
}

/** Ramming outside a chase (Core Rules Ch.11): 6d6 to both, and 2d6 more off a Combat Plow when the NOS fired this Round. */
export const ramFormula = ({ plow = false, nos = false } = {}) => (plow && nos ? "8d6" : "6d6");
export const SPIKE = { dv: 17, damage: "4d6" };

/**
 * Aboard a vehicle, in a chase or not: what the seat you're in lets you do, on the Action HUD.
 * The wheel fires the NOS, rams, drops spike strips and works the locks; a seat with a gun on it
 * fires it; a suit's pilot fires the weapons built into its cyberware. (In a chase the chase's own
 * Positioning, Maneuvers, help, seats and leaps are added by scripts/chase/chase.js.)
 *
 * The NewDash (scripts/chase/newdash.js): the driver with a Neuroport drives by Personal Link (a
 * condition on them, gone when they leave the wheel), the dash reads out what's counted here, and
 * a vehicle without one costs its driver -2 to Drive Land Vehicle (a condition, kept by the GM's
 * client as people take and leave the wheel).
 */
export const Rides = {
  init() {
    Socket.on("rideKeep", async ({ vehicle: uuid, actor, key, value }, userId) => {
      const vehicle = await fromUuid(uuid);
      if (!vehicle || !this.KEPT[key]?.(value) || !(Rights.may(userId, vehicle) || (await this._drives(userId, actor, vehicle)))) Rights.deny(userId, "rideKeep", `${key} on ${vehicle?.name}`);
      await vehicle.update({ [`flags.${MODULE_ID}.${key}`]: value });
      return true;
    });
    // An Optical Camo Chassis is its driver's to switch.
    Rights.rule("driver", (userId, by, vehicle, { add = [], remove = [], options = {} }) => [...add, ...remove].every((id) => id === "chromeCloak") && !Object.keys(options).length && this._drives(userId, by.actor, vehicle));
    const sync = debounce((prune) => this.sync({ prune }).catch((err) => console.error(`${MODULE_ID} | NewDash`, err)), 150);
    // Someone takes or leaves a seat, or a vehicle leaves the scene.
    Vehicles.onChange(() => {
      sync(true);
      // What a seat allows is on the Action HUD of whoever's in it, not only of the vehicle.
      Hooks.callAll(`${MODULE_ID}.refreshUI`);
    });
    Hooks.on("updateActor", (actor, changed) => {
      if (changed?.flags?.[MODULE_ID]?.newDash !== undefined) sync(true);
    });
    Hooks.on("deleteToken", (doc) => {
      if (this._isRide(doc?.actor)) sync(true);
    });
    // A scene opens: whoever's at a wheel here gets what's theirs (nothing is taken off for a vehicle that's elsewhere).
    Hooks.on("canvasReady", () => { sync(false); });
  },

  _isRide(vehicle) {
    return Vehicles.isVehicle(vehicle);
  },

  /** Does a vehicle have a NewDash? (Every one does, unless a flag or its entry's text says "No NewDash".) */
  hasNewDash(vehicle) {
    return hasNewDash(vehicle?.actor ?? vehicle);
  },

  /** Can this character drive by Personal Link: a Neuroport (or a Neural Link) installed? */
  hasNeuroport(actor) {
    return hasNeuroport(actor?.items ?? []);
  },

  /** Is this character driving through their Personal Link (hands free)? */
  linked(actor) {
    return !!actor && Conditions.has(LINK_DRIVE, actor);
  },

  /**
   * The GM's client keeps the drivers' conditions in step with the seats on this scene: driving by
   * Personal Link ends away from the wheel of a NewDash (or without the Neuroport), and a vehicle
   * with no NewDash marks whoever drives it.
   * @param {object} [o] - prune: false only adds (a scene that's just opened)
   */
  async sync({ prune = true } = {}) {
    if (!Compat.isActiveGM) return null;
    const drivers = new Map();
    for (const token of globalThis.canvas?.tokens?.placeables ?? []) {
      const vehicle = token?.actor;
      const driver = this._isRide(vehicle) ? Hack.driver(vehicle) : null;
      if (!driver) continue;
      const d = drivers.get(driver) ?? { dash: false, bare: false };
      if (hasNewDash(vehicle)) d.dash = true;
      else d.bare = true;
      drivers.set(driver, d);
    }
    const changed = [];
    for (const actor of new Set([...drivers.keys(), ...(prune ? Conditions._actorsInPlay() : [])])) {
      const d = drivers.get(actor);
      if (prune && Conditions.has(LINK_DRIVE, actor) && !(d?.dash && hasNeuroport(actor.items ?? []))) {
        await Conditions.remove(LINK_DRIVE, actor);
        changed.push(actor);
      }
      const bare = !!d?.bare;
      if (Conditions.has(NO_DASH, actor) !== bare && (bare || prune)) {
        await Conditions.toggle(NO_DASH, actor, { active: bare });
        changed.push(actor);
      }
    }
    if (changed.length) Hooks.callAll(`${MODULE_ID}.refreshUI`);
    return changed;
  },

  /** The vehicles on the scene someone is aboard: [{ token, vehicle, seat, driving }]. */
  aboard(actor) {
    if (!actor) return [];
    const out = [];
    for (const token of globalThis.canvas?.tokens?.placeables ?? []) {
      const vehicle = token?.actor;
      if (vehicle === actor || !Vehicles.isVehicle(vehicle)) continue;
      const seat = Vehicles.seatOf(vehicle, actor);
      if (seat) out.push({ token, vehicle, seat, driving: Hack.driver(vehicle) === actor });
    }
    return out;
  },

  /** Who a user acts for when they pick a vehicle's token outside a chase: its driver if theirs, else the first of theirs aboard. */
  rider(token) {
    const vehicle = token?.actor;
    if (!Vehicles.isVehicle(vehicle)) return null;
    const mine = Hack.occupants(vehicle).filter((a) => a.isOwner);
    const driver = Hack.driver(vehicle);
    return (driver?.isOwner ? driver : null) ?? mine[0] ?? null;
  },

  _inChase(token) {
    const chase = Chase.on ? Chase.of() : null;
    return !!chase && !chase.ended && !!chase.vehicles?.[token.id] && !chase.vehicles[token.id].out;
  },

  _names(vehicle) {
    return Vehicles.upgrades(vehicle).map((i) => i.name);
  },

  /** The guns on a seat: mounted on it, and for whoever controls a suit, the weapons in its installed cyberware. */
  guns(ride, actor) {
    const built = ride.driving && !ride.vehicle.flags?.["cpr-neon-hub"]?.vehicle2070 ? Vehicles.builtIn(ride.vehicle) : [];
    return [...Vehicles.guns(ride.vehicle, ride.seat.id), ...built];
  },

  _fail(key, data) {
    ui.notifications?.warn(L(`${LANG}.Ride.Error.${key}`, data));
    return null;
  },

  card(actor, { title, lines = [], tone = "cyan", buttons = [], img = ICON }) {
    return Cards.post({ actor, kicker: L(`${LANG}.Ride.Kicker`), title, img, tone, body: lines.filter(Boolean).map((l) => `<p>${l}</p>`).join(""), buttons, flags: { ride: true } });
  },

  /** NOS tanks: { tanks, left } (null tanks: the vehicle lists none to count). */
  tanks(vehicle) {
    const tanks = Chase.tanks(vehicle);
    return { tanks, left: tanks === null ? null : Rules.nosLeft(tanks, vehicle.flags?.[MODULE_ID]?.[NOS_FLAG], Chase._now()) };
  },

  /** The Action HUD's entries for someone aboard. */
  entries(actor) {
    const out = [];
    for (const ride of this.aboard(actor)) {
      const chasing = this._inChase(ride.token);
      const id = ride.token.id;
      const dash = hasNewDash(ride.vehicle);
      // The chase lists a seat's mounted guns itself.
      for (const gun of this.guns(ride, actor).filter((g) => !(chasing && g.type === "weapon"))) {
        const modes = gun.system?.fireModes ?? {};
        const b = (mode, label, icon) => ({ key: `ride:fire:${id}:${gun.id}:${mode}`, label: L(`${LANG}.Hud.${label}`), icon });
        out.push({
          key: `ride:gun:${gun.id}`, label: gun.name, sub: L(`${LANG}.Chase.Hud.Mounted`, { vehicle: ride.token.name }), img: gun.img,
          buttons: [b("attack", "Attack", "fa-solid fa-crosshairs"), ...(Number(modes.autoFire) > 0 ? [b("autofire", "Autofire", "fa-solid fa-burst")] : []), ...(modes.suppressiveFire ? [b("suppressive", "Suppressive", "fa-solid fa-wind")] : []), b("damage", "Damage", "fa-solid fa-droplet")]
        });
      }
      if (ride.driving) {
        const kit = driverKit(this._names(ride.vehicle));
        const buttons = [];
        if (kit.nos && !chasing) {
          const t = this.tanks(ride.vehicle);
          buttons.push({ key: `ride:nos:${id}`, label: L(`${LANG}.Ride.Hud.Nos`, { left: t.left ?? kit.nos, tanks: t.tanks ?? kit.nos }), icon: "fa-solid fa-fire-flame-simple", off: t.left === 0 });
        }
        if (!chasing) buttons.push({ key: `ride:ram:${id}`, label: L(`${LANG}.Ride.Hud.${kit.plow ? "RamPlow" : "Ram"}`), icon: "fa-solid fa-car-burst" });
        if (kit.strips) {
          const used = Number(ride.vehicle.flags?.[MODULE_ID]?.[STRIP_FLAG]?.used) || 0;
          const left = stripsLeft(kit.strips, used);
          buttons.push({ key: `ride:strip:${id}`, label: L(`${LANG}.Ride.Hud.Strip`, { dv: SPIKE.dv, left, total: kit.strips }), icon: "fa-solid fa-road-spikes", off: !left });
          if (used > 0) buttons.push({ key: `ride:restrip:${id}`, label: L(`${LANG}.Ride.Hud.Restrip`, { cost: 10 * Math.min(used, kit.strips) }), icon: "fa-solid fa-rotate" });
        }
        // A trailer in tow, an AV-4 Engine in the air, an Optical Camo Chassis.
        const wheel = Rules.wheelKit(this._names(ride.vehicle));
        const vf = ride.vehicle.flags?.[MODULE_ID] ?? {};
        if (wheel.hitch) buttons.push({ key: `ride:tow:${id}`, label: L(`${LANG}.Ride.Hud.Tow`), icon: "fa-solid fa-trailer", on: !!vf.towing });
        if (wheel.av4) buttons.push({ key: `ride:fly:${id}`, label: L(`${LANG}.Ride.Hud.Fly`), icon: "fa-solid fa-plane-up", on: !!vf.flying });
        if (wheel.camo) buttons.push({ key: `ride:cloak:${id}`, label: L(`${LANG}.Ride.Hud.Cloak`), icon: "fa-solid fa-user-secret", on: Conditions.has("chromeCloak", ride.vehicle) });
        // A NewDash and a Neuroport: drive through the Personal Link, hands free.
        if (dash && hasNeuroport(actor.items ?? [])) buttons.push({ key: `ride:link:${id}`, label: L(`${LANG}.Ride.Hud.Link`), icon: "fa-solid fa-brain", on: this.linked(actor) });
        if (kit.security) buttons.push({ key: `ride:lock:${id}`, label: L(`${LANG}.Ride.Hud.${ride.vehicle.flags?.[MODULE_ID]?.[LOCK_FLAG] ? "Unlock" : "Lock"}`), icon: ride.vehicle.flags?.[MODULE_ID]?.[LOCK_FLAG] ? "fa-solid fa-lock-open" : "fa-solid fa-lock" });
        if (buttons.length) out.push({ key: "ride:wheel", label: L(`${LANG}.Ride.Hud.Wheel`), sub: ride.token.name, icon: "fa-solid fa-car-side", buttons });
      }
      // The NewDash, for the driver and anyone aboard whose Neuroport is linked to it: what it reads out.
      if (dash && (ride.driving || hasNeuroport(actor.items ?? []))) {
        const d = this.dash(ride.token);
        out.push({ key: `ride:dash:${id}`, run: `ride:dash:${id}`, label: L(`${LANG}.Ride.Hud.Dash`), sub: L(`${LANG}.Ride.Hud.DashSub`, { sdp: d.sdp.value, max: d.sdp.max, sp: d.sp, move: d.move }), icon: "fa-solid fa-gauge-high", alert: d.intruders.length > 0 });
      }
      out.push({ key: `ride:sheet:${id}`, run: `ride:sheet:${id}`, label: L(`${LANG}.Ride.Hud.Sheet`, { vehicle: ride.token.name }), sub: ride.seat.name ?? "", icon: "fa-solid fa-id-card" });
    }
    return out;
  },

  _ride(actor, id, { driver = false } = {}) {
    const ride = this.aboard(actor).find((r) => r.token.id === id);
    if (!actor?.isOwner) return this._fail("NotYours");
    if (!ride) return this._fail("NotAboard");
    if (driver && !ride.driving) return this._fail("NotDriver", { name: ride.token.name });
    return ride;
  },

  /** Fire a gun on your seat (or built into the suit you pilot) with your own Skill. */
  async fire(actor, id, itemId, mode = "attack", { event = null } = {}) {
    const ride = this._ride(actor, id);
    const item = ride ? this.guns(ride, actor).find((i) => i.id === itemId) : null;
    if (!ride) return null;
    if (!item || typeof item.createRoll !== "function") return this._fail("NotYourGun");
    const { Run } = await import("../hud/run.js");
    const kind = ["attack", "autofire", "suppressive", "damage"].includes(mode) ? mode : "attack";
    const fired = await Vehicles.fire(actor, item, { vehicle: ride.vehicle, mode: kind, event });
    if (fired) return fired.ok ? fired.roll : Vehicles.tell(fired);
    return Run.roll(actor, item, () => (kind === "damage" ? item.createRoll("damage", actor, { damageType: "attack" }) : item.createRoll(kind, actor)), { event, token: ride.token });
  },

  /** What a driver may keep on the vehicle they drive, whoever owns it. */
  KEPT: {
    [NOS_FLAG]: (v) => Number.isInteger(v?.used) && v.used >= 0,
    [STRIP_FLAG]: (v) => Number.isInteger(v?.used) && v.used >= 0,
    [LOCK_FLAG]: (v) => typeof v === "boolean",
    towing: (v) => typeof v === "boolean",
    flying: (v) => typeof v === "boolean"
  },

  /** Keep something on the vehicle: written here when it's this user's, else by the GM for its driver. */
  async _keep(ride, actor, key, value) {
    if (ride.vehicle.isOwner) return ride.vehicle.update({ [`flags.${MODULE_ID}.${key}`]: value });
    return Socket.request("rideKeep", { vehicle: ride.vehicle.uuid, actor: actor.uuid, key, value });
  },

  /** Is this who drives that vehicle, and this user's? */
  async _drives(userId, uuid, vehicle) {
    const who = await fromUuid(uuid);
    const driver = Vehicles.isVehicle(vehicle) ? Hack.driver(vehicle) : null;
    return !!driver && driver.uuid === who?.uuid && Rights.may(userId, who);
  },

  /** Fire the NOS (an Action): an extra Move Action this Turn, and a tank is spent. */
  async nos(actor, id) {
    const ride = this._ride(actor, id, { driver: true });
    if (!ride) return null;
    const t = this.tanks(ride.vehicle);
    if (t.left === 0) return this._fail("NosEmpty", { name: ride.token.name });
    if (t.tanks) {
      const spent = ride.vehicle.flags?.[MODULE_ID]?.[NOS_FLAG] ?? null;
      const full = t.left >= t.tanks;
      await this._keep(ride, actor, NOS_FLAG, { used: full ? 1 : (Number(spent?.used) || 0) + 1, at: full ? Chase._now() : (spent?.at ?? Chase._now()), round: game.combat?.round ?? null, combat: game.combat?.id ?? null });
    }
    await this.card(actor, {
      title: L(`${LANG}.Ride.Card.Nos`, { name: esc(ride.token.name) }),
      lines: [L(`${LANG}.Ride.Card.NosText`, { move: CPR.stat(ride.vehicle, "move") }), t.tanks ? L(`${LANG}.Ride.Card.NosLeft`, { left: Math.max(0, t.left - 1), tanks: t.tanks }) : null],
      img: ride.token.document?.texture?.src ?? ICON
    });
    return true;
  },

  /** Did this vehicle's NOS fire this Round of this encounter? */
  _nosNow(vehicle) {
    const f = vehicle.flags?.[MODULE_ID]?.[NOS_FLAG];
    return !!game.combat && f?.combat === game.combat.id && f?.round === game.combat.round;
  },

  /** Ram what's targeted: the damage is the driver's to roll, from the card, for both sides (a Combat Plow spares their own). */
  async ram(actor, id) {
    const ride = this._ride(actor, id, { driver: true });
    if (!ride) return null;
    const kit = driverKit(this._names(ride.vehicle));
    const targets = [...(game.user?.targets ?? [])].filter((t) => t.id !== id);
    const formula = ramFormula({ plow: kit.plow, nos: this._nosNow(ride.vehicle) });
    const hit = [...targets.map((t) => t.id), ...(kit.plow ? [] : [id])];
    // Barbed Wire Trim on the plow, into someone on foot: 5s count as 6s for a Critical Injury.
    const barbed = Rules.wheelKit(this._names(ride.vehicle)).barbed && targets.some((t) => t.actor && CPR.isMeat(t.actor));
    await this.card(actor, {
      title: L(`${LANG}.Ride.Card.Ram`, { name: esc(ride.token.name), target: esc(targets.map((t) => t.name).join(", ") || L(`${LANG}.Ride.Card.Something`)) }),
      lines: [
        L(`${LANG}.Ride.Card.RamText`, { formula }), L(`${LANG}.Ride.Card.${kit.plow ? "RamPlow" : "RamBoth"}`), L(`${LANG}.Ride.Card.Whiplash`), barbed ? L(`${LANG}.Ride.Card.Barbed`) : null,
        // A Crash Control System on either side: nobody aboard that one suffers it.
        ...[{ name: ride.token.name, actor: ride.vehicle }, ...targets].filter((t) => Rules.crashControl(this._names(t.actor))).map((t) => L(`${LANG}.Ride.Card.CrashControl`, { name: esc(t.name) }))
      ],
      tone: "red", img: ride.token.document?.texture?.src ?? ICON,
      buttons: [this._damageButton(L(`${LANG}.Ride.Card.RamName`), formula, hit, barbed ? 5 : 0)]
    });
    return { formula, targets: hit, ...(barbed ? { barbed } : {}) };
  },

  /** Drop a Deployable Spike Strip (an Action): whoever's tailing rolls to steer round it, or takes it in a weak point. */
  async strip(actor, id) {
    const ride = this._ride(actor, id, { driver: true });
    if (!ride) return null;
    const installed = driverKit(this._names(ride.vehicle)).strips;
    const used = Number(ride.vehicle.flags?.[MODULE_ID]?.[STRIP_FLAG]?.used) || 0;
    const left = stripsLeft(installed, used);
    if (!left) return this._fail("NoStrips", { name: ride.token.name });
    await this._keep(ride, actor, STRIP_FLAG, { used: used + 1 });
    const targets = [...(game.user?.targets ?? [])].filter((t) => t.id !== id).map((t) => t.id);
    await this.card(actor, {
      title: L(`${LANG}.Ride.Card.Strip`, { name: esc(ride.token.name) }),
      lines: [L(`${LANG}.Ride.Card.StripText`, { dv: SPIKE.dv, formula: SPIKE.damage }), L(`${LANG}.Ride.Card.StripLeft`, { left: left - 1, total: installed }), L(`${LANG}.Ride.Card.StripRefill`)],
      tone: "yellow", img: ride.token.document?.texture?.src ?? ICON,
      buttons: [this._damageButton(L(`${LANG}.Ride.Card.StripName`), SPIKE.damage, targets)]
    });
    return true;
  },

  /** Reload the spike strips (stopped, 10eb each): they're all aboard again. */
  async restrip(actor, id) {
    const ride = this._ride(actor, id, { driver: true });
    if (!ride) return null;
    const used = Number(ride.vehicle.flags?.[MODULE_ID]?.[STRIP_FLAG]?.used) || 0;
    if (!used) return false;
    const n = Math.min(used, driverKit(this._names(ride.vehicle)).strips);
    await this._keep(ride, actor, STRIP_FLAG, { used: 0 });
    await this.card(actor, { title: L(`${LANG}.Ride.Card.Restrip`, { name: esc(ride.token.name) }), lines: [L(`${LANG}.Ride.Card.RestripText`, { n, cost: 10 * n })], img: ride.token.document?.texture?.src ?? ICON });
    return true;
  },

  /** Seal or open a Security Upgrade's locks. */
  async lock(actor, id) {
    const ride = this._ride(actor, id, { driver: true });
    if (!ride) return null;
    const dv = driverKit(this._names(ride.vehicle)).security;
    if (!dv) return this._fail("NoSecurity", { name: ride.token.name });
    const on = !ride.vehicle.flags?.[MODULE_ID]?.[LOCK_FLAG];
    await this._keep(ride, actor, LOCK_FLAG, on);
    await this.card(actor, { title: L(`${LANG}.Ride.Card.${on ? "Locked" : "Unlocked"}`, { name: esc(ride.token.name) }), lines: [on ? L(`${LANG}.Ride.Card.LockText`, { dv }) : null], img: ride.token.document?.texture?.src ?? ICON });
    return on;
  },

  /** A switch at the wheel kept on the vehicle: a trailer in tow ("towing"), an AV-4 Engine in the air ("flying"). */
  async flag(actor, id, key) {
    const ride = this._ride(actor, id, { driver: true });
    if (!ride) return null;
    const on = !ride.vehicle.flags?.[MODULE_ID]?.[key];
    await this._keep(ride, actor, key, on);
    await this.card(actor, { title: L(`${LANG}.Ride.Card.${key}.${on ? "On" : "Off"}`, { name: esc(ride.token.name) }), lines: [on ? L(`${LANG}.Ride.Card.${key}.Text`) : null], img: ride.token.document?.texture?.src ?? ICON });
    Hooks.callAll(`${MODULE_ID}.refreshUI`);
    return on;
  },

  /**
   * Drive by Personal Link, or take the wheel in hand again: for a driver with a Neuroport, in a
   * vehicle with a NewDash. While it's on their hands are free, and a Netrunner who isn't plugged
   * into the vehicle has to go through their Neuroport (scripts/hack/hack.js).
   */
  async link(actor, id) {
    const ride = this._ride(actor, id, { driver: true });
    if (!ride) return null;
    const on = !this.linked(actor);
    const block = on ? linkBlock({ dash: hasNewDash(ride.vehicle), port: hasNeuroport(actor.items ?? []) }) : null;
    if (block) return this._fail(block === "noDash" ? "NoDash" : "NoPort", { name: ride.token.name, who: actor.name });
    await Conditions.toggle(LINK_DRIVE, actor, { active: on });
    await this.card(actor, { title: L(`${LANG}.Ride.Card.Link.${on ? "On" : "Off"}`, { name: esc(ride.token.name), who: esc(actor.name) }), lines: [on ? L(`${LANG}.Ride.Card.Link.Text`) : null], img: ride.token.document?.texture?.src ?? ICON });
    Hooks.callAll(`${MODULE_ID}.refreshUI`);
    return on;
  },

  /** Is this ride a powered suit (ACPA): by its flags, its kind, or a hand-made one's chrome and name (scripts/chase/newdash.js)? */
  isSuit(vehicle) {
    return isSuit(vehicle);
  },

  /** GM: say a ride is (true) or isn't (false) a powered suit, or (null) go back to working it out. */
  async setSuit(vehicle, value = true) {
    if (!vehicle || !game.user.isGM) return null;
    if (value === null) await vehicle.unsetFlag(MODULE_ID, "suit");
    else await vehicle.setFlag(MODULE_ID, "suit", !!value);
    return this.isSuit(vehicle);
  },

  /**
   * What a vehicle's NewDash reads out, from what's counted: its SDP and SP (as it stands, and
   * whole), its MOVE (and how it positions in a chase), the rounds in each onboard weapon (and in
   * the weapons built into a suit), NOS tanks and spike strips left, the Netrunners in its systems
   * that those aboard know of, who drives it and whether they're on the Personal Link. Nothing the
   * module doesn't track (fuel, pressures) is made up. null without a NewDash.
   */
  dash(token) {
    const vehicle = token?.actor;
    if (!vehicle || !hasNewDash(vehicle)) return null;
    const hp = vehicle.system?.derivedStats?.hp ?? {};
    const kit = driverKit(this._names(vehicle));
    const t = this.tanks(vehicle);
    const p = this._inChase(token) ? Chase.info(token.id).positioning : null;
    const driver = Hack.driver(vehicle);
    const suit = this.isSuit(vehicle);
    const items = [...(vehicle.items ?? [])];
    return {
      sdp: { value: Number(hp.value) || 0, max: Number(hp.max) || 0 },
      sp: CPR.armor(vehicle).body,
      spMax: CPR.armorFull(vehicle).body,
      move: CPR.stat(vehicle, "move"),
      chase: p ? { speed: p.speed ?? null, dv: p.dv ?? null } : null,
      weapons: items.filter((i) => i.type === "weapon").map((w) => ({ name: w.name, rounds: rounds(w) })),
      built: suit ? Vehicles.builtIn(vehicle).map((w) => ({ name: w.name, rounds: rounds(w) })) : [],
      nos: t.tanks ? { left: t.left, tanks: t.tanks } : null,
      strips: kit.strips ? { left: stripsLeft(kit.strips, vehicle.flags?.[MODULE_ID]?.[STRIP_FLAG]?.used), total: kit.strips } : null,
      intruders: Hack.intruders(token).map((x) => x.runner.name),
      driver: driver?.name ?? null,
      linked: this.linked(driver),
      suit
    };
  },

  /**
   * The dash, read out as a card for whoever asked (and the GM): it changes nothing.
   * @param {object} [o] - gm: the GM reads any ride's, aboard or not (the card is the GM's alone)
   */
  async showDash(actor, id, { gm = false } = {}) {
    const asGM = gm && !!game.user?.isGM;
    let ride = null;
    if (asGM) {
      const token = Chase.token(id);
      if (!this._isRide(token?.actor)) return null;
      ride = { token, vehicle: token.actor, driving: true };
    } else ride = this._ride(actor, id);
    if (!ride) return null;
    const d = this.dash(ride.token);
    if (!d) return this._fail("NoDash", { name: ride.token.name });
    if (!asGM && !ride.driving && !hasNeuroport(actor.items ?? [])) return this._fail("NotLinked", { name: ride.token.name });
    const K = `${LANG}.Ride.Card.Dash`;
    const driver = Hack.driver(ride.vehicle);
    const lines = [
      L(`${K}.Body`, { sdp: d.sdp.value, max: d.sdp.max, sp: d.sp }),
      `${L(`${K}.Move`, { move: d.move })}${d.chase ? ` ${d.chase.speed === null ? L(`${K}.ChaseOut`) : L(`${K}.Chase`, { speed: d.chase.speed, dv: d.chase.dv })}` : ""}`,
      ...d.weapons.map((w) => (w.rounds ? L(`${K}.Rounds`, { weapon: esc(w.name), value: w.rounds.value, max: w.rounds.max }) : L(`${K}.NoRounds`, { weapon: esc(w.name) }))),
      d.nos ? L(`${K}.Nos`, d.nos) : null,
      d.strips ? L(`${K}.Strips`, d.strips) : null,
      d.intruders.length ? L(`${K}.Intruders`, { names: esc(d.intruders.join(", ")) }) : L(`${K}.NoIntruders`),
      this.linked(driver) ? L(`${K}.Linked`, { who: esc(driver.name) }) : null
    ];
    await Cards.post({
      actor: asGM ? ride.vehicle : actor, kicker: L(`${LANG}.Ride.Hud.Dash`), title: esc(ride.token.name), img: ride.token.document?.texture?.src ?? ICON, tone: d.intruders.length ? "red" : "cyan",
      body: lines.filter(Boolean).map((l) => `<p>${l}</p>`).join(""), whisper: asGM ? Cards.gms() : Cards.owners(actor), flags: { ride: true }
    });
    return d;
  },

  /** An Optical Camo Chassis: the driver cloaks the vehicle, or drops it. */
  async cloak(actor, id) {
    const ride = this._ride(actor, id, { driver: true });
    if (!ride) return null;
    const on = !Conditions.has("chromeCloak", ride.vehicle);
    await Conditions.toggle("chromeCloak", ride.vehicle, { active: on, by: { why: "driver", actor: actor.uuid } });
    await this.card(actor, { title: L(`${LANG}.Ride.Card.Cloak.${on ? "On" : "Off"}`, { name: esc(ride.token.name) }), lines: [on ? L(`${LANG}.Ride.Card.Cloak.Text`) : null], img: ride.token.document?.texture?.src ?? ICON });
    return on;
  },

  _damageButton(title, formula, tokenIds, critFace = 0) {
    return { action: "ride-damage", label: L(`${LANG}.Hack.Card.DamageButton`, { formula }), icon: "fa-solid fa-dice-d6", owner: true, data: { title, formula, targets: tokenIds.filter(Boolean).join(","), ...(critFace ? { crit: critFace } : {}) } };
  },

  /** A card's Roll damage: Cyberpunk RED's damage card, armor and all, with an Apply button per token. */
  async click(message, btn, event, actor) {
    if (btn.dataset.ncmAction !== "ride-damage" || !actor) return null;
    const ids = String(btn.dataset.targets ?? "").split(",").filter(Boolean);
    const tokens = (globalThis.canvas?.tokens?.placeables ?? []).filter((t) => ids.includes(t.id));
    return CPR.damageCard(actor, { title: btn.dataset.title, formula: btn.dataset.formula, targets: tokens, net: false, critFace: Number(btn.dataset.crit) || 0 });
  },

  /** Run an Action HUD entry: "ride:<what>:<vehicle token id>[:<item id>[:<mode>]]". */
  run(actor, [what, id, arg, mode], ctx = {}) {
    switch (what) {
      case "fire":
        return this.fire(actor, id, arg, mode || "attack", ctx);
      case "nos":
        return this.nos(actor, id);
      case "ram":
        return this.ram(actor, id);
      case "strip":
        return this.strip(actor, id);
      case "restrip":
        return this.restrip(actor, id);
      case "lock":
        return this.lock(actor, id);
      case "tow":
        return this.flag(actor, id, "towing");
      case "fly":
        return this.flag(actor, id, "flying");
      case "cloak":
        return this.cloak(actor, id);
      case "link":
        return this.link(actor, id);
      case "dash":
        return this.showDash(actor, id);
      case "sheet":
        return this.aboard(actor).find((r) => r.token.id === id)?.vehicle?.sheet?.render?.(true) ?? null;
      default:
        return null;
    }
  }
};
