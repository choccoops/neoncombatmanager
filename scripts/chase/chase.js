import { MODULE_ID, LANG, HOOKS } from "../constants.js";
import { Settings } from "../settings.js";
import { Socket } from "../socket.js";
import { Rights } from "../rights.js";
import { Compat } from "../compat.js";
import { CPR } from "../cpr.js";
import { Cards } from "../combat/cards.js";
import { Conditions } from "../conditions/engine.js";
import { Registry } from "../conditions/registry.js";
import { Hack } from "../hack/hack.js";
import { Sources } from "../environment/sources.js";
import { Vehicles } from "../vehicle-source.js";
import { L, esc, slug, debounce } from "../util.js";
import * as Rules from "./rules.js";
import { variantFlag } from "../arsenal/attachments-data.js";
import { ChaseScene } from "./scene.js";

/** Combat flag (under the module scope): the chase (scripts/chase/rules.js). */
export const CHASE_FLAG = "chase";
const ICON = "icons/svg/wing.svg";
/** Vehicle actor flag (under the module scope): NOS tanks fired, { used, at (world time of the first) }. */
export const NOS_FLAG = "nos";

/**
 * Hot Pursuit (2070 Core Rules ch.11): a chase between vehicle tokens, played on the scene.
 *
 * - The GM puts the vehicles on the road, selects them and starts (the token controls, or /chase).
 *   Their tokens are the chase: a band of map squares ahead for every chase square (scene.js).
 *   Everyone aboard them joins the Initiative order and rolls.
 * - On someone's Turn their vehicle is marked with their name and seat, and the Action HUD gives
 *   them what their seat allows: the wheel positions and takes Chase Maneuvers, a seat with a
 *   mounted gun fires it, anyone else helps the driver, changes seats or leaps to another vehicle.
 * - An empty driver's seat means nobody's driving, whoever else is aboard: the vehicle keeps its
 *   square, and the GM is told (at the start, when it happens, at an obstacle, at the Round's end).
 * - When the Round turns, every vehicle positions at once: the tokens slide, a vehicle more than 8
 *   squares from everyone is gone, and the chase ends when fewer than two are left in it.
 * - The vehicle quickhacks (scripts/hack) bite: Emergency Brake and Engine Kill drop it back,
 *   Jammed Ignition keeps it from moving up, Throttle Surge makes it, Steering Lock fails Maneuvers,
 *   Kill Headlights is -2 in low light, and under a System Override the Netrunner drives.
 *
 * The chase lives on the combat (flags[MODULE].chase), written by the active GM; every client
 * draws from it. A driver's client rolls, and asks the GM to write what the roll decided.
 */
/** The upgrades mounted on a vehicle: [{ name, variant }] (the choice made on one that covers several, where it's been made). */
export const mounted = (vehicle) => Vehicles.upgrades(vehicle)
  .map((i) => ({ name: i.name, variant: variantFlag(i) }));

export const Chase = {
  get on() {
    return !!Settings.get("chaseGrid");
  },

  init() {
    Socket.on("chaseAct", (data, userId) => this._act(data, userId));
    Hooks.on("getSceneControlButtons", (controls) => Compat.addSceneTools(controls, [
      { name: "ncm-chase", title: `${LANG}.Chase.Title`, icon: "fa-solid fa-car-side", order: 113, visible: this.on && !!game.user?.isGM, onClick: () => this.menu() }
    ]));
    // "/chase" is the GM's menu.
    Hooks.on("chatMessage", (log, message) => {
      if (!this.on || !/^\/chase\s*$/i.test(String(message ?? ""))) return true;
      this.menu();
      return false;
    });
    ChaseScene.init(this);
    Hooks.on("updateCombat", (combat, changed) => {
      const keys = Object.keys(foundry.utils.flattenObject(changed ?? {}));
      if (keys.some((k) => k.includes(`flags.${MODULE_ID}.${CHASE_FLAG}`) || k.includes(`flags.${MODULE_ID}.-=${CHASE_FLAG}`))) this._onChase(combat);
      if ("round" in (changed ?? {})) this._onRound(combat).catch((err) => console.error(`${MODULE_ID} | chase`, err));
      if ("round" in (changed ?? {}) || "turn" in (changed ?? {})) this.refresh();
    });
    Hooks.on("deleteCombat", (combat) => {
      this._seen.delete(combat?.id);
      this.refresh();
    });
    if (game.ready) this._watch();
    else Hooks.once("ready", () => this._watch());
    // Someone gets in or out, a vehicle takes damage, a quickhack lands or wears off.
    const muster = debounce(() => this.muster().catch((err) => console.error(`${MODULE_ID} | chase`, err)), 200);
    this.wheelsSoon = debounce(() => this.wheels().catch((err) => console.error(`${MODULE_ID} | chase`, err)), 200);
    Vehicles.onChange(() => {
      if (!this.of()) return;
      if (Compat.isActiveGM) muster();
      this.wheelsSoon();
      this.refresh();
    });
    Hooks.on("updateActor", (actor) => {
      if (this.of() && Vehicles.isVehicle(actor)) this.refresh();
    });
    Hooks.on("canvasReady", () => { this._seeWheels(); });
    for (const h of ["createActiveEffect", "deleteActiveEffect", "updateActiveEffect", "updateCombatant"]) Hooks.on(h, () => this.refresh());
    Hooks.on(`${MODULE_ID}.refreshUI`, () => this.refresh());
  },

  ready() {
    this.refresh();
  },

  /* ---------------------------------------- */
  /*  Reading                                 */
  /* ---------------------------------------- */

  /** The chase on a combat (default: the one being viewed), or null. */
  of(combat = game.combat) {
    const c = combat?.flags?.[MODULE_ID]?.[CHASE_FLAG];
    return c && typeof c === "object" && c.vehicles ? c : null;
  },

  token(id) {
    return globalThis.canvas?.tokens?.get?.(id) ?? (globalThis.canvas?.tokens?.placeables ?? []).find((t) => t.id === id) ?? null;
  },

  /** The quickhack conditions on a vehicle that bite in a chase. */
  hacks(actor) {
    return Rules.HACKS.filter((id) => Conditions.has(id, actor));
  },

  /**
   * A vehicle in the chase as it stands: its token, who's at the wheel and the Skill they drive
   * with, its MOVE and SDP, the quickhacks on it and what they leave the driver, and how it positions.
   */
  info(id, chase = this.of()) {
    const token = this.token(id);
    const actor = token?.actor ?? null;
    const v = chase?.vehicles?.[id] ?? null;
    // An AV-4 Engine Upgrade in the air: it flies, and it's flown.
    const flying = !!actor?.flags?.[MODULE_ID]?.flying && Rules.wheelKit(mounted(actor).map((u) => u.name)).av4;
    const kind = flying ? "air" : Rules.kindOf(Vehicles.seats(actor), Vehicles.kind(actor));
    const surface = (v ? game.combat : null)?.flags?.[MODULE_ID]?.chaseSurface === "offroad" ? "offroad" : "pavement";
    const towing = !!actor?.flags?.[MODULE_ID]?.towing;
    const upgrades = mounted(actor);
    const hp = actor?.system?.derivedStats?.hp ?? {};
    const move = Number(actor?.system?.stats?.move?.value) || 0;
    const damaged = Rules.isDamaged(hp.value, hp.max);
    const conds = actor ? this.hacks(actor) : [];
    const seat = actor ? Hack.driver(actor) : null;
    // System Override: the Netrunner drives it, with Interface in place of the control Skill.
    const override = conds.includes("vhSystemOverride") ? (this._runner(id) ?? { actor: null, rank: 0 }) : null;
    const driver = override ? override.actor : seat;
    const skill = override ? "Interface" : Rules.CONTROL_SKILLS[kind];
    const lowLight = conds.includes("vhKillHeadlights") && this._lowLight(token);
    const tanks = actor ? this.tanks(actor) : null;
    return {
      id, token, actor, v, kind, skill, move, damaged, conds, driver, seat, override, lowLight, tanks,
      tanksLeft: tanks === null ? null : Rules.nosLeft(tanks, actor.flags?.[MODULE_ID]?.[NOS_FLAG], this._now()),
      plow: actor ? /combat plow/i.test(Hack._vehicle(actor).text) : false,
      crashControl: actor ? Rules.crashControl(Hack._vehicle(actor).text) : false,
      name: token?.name ?? actor?.name ?? id,
      img: token?.document?.texture?.src ?? actor?.img ?? ICON,
      occupants: actor ? Hack.occupants(actor) : [],
      limits: Rules.limits(conds, { kind, lowLight }),
      // What its upgrades add to the driver's Checks: by what the Check is for.
      gear: { maneuver: Rules.rideMods(upgrades, { what: "maneuver", kind, surface, towing }), position: Rules.rideMods(upgrades, { what: "position", kind, surface, towing }) },
      flying, towing, surface,
      positioning: Rules.positioning({ move, damaged, pit: !!v?.pit })
    };
  },

  /** What the rules need to know of every vehicle still in it. */
  _infos(chase) {
    return Object.fromEntries(Rules.active(chase).map(([id]) => {
      const i = this.info(id, chase);
      return [id, { move: i.move, damaged: i.damaged, limits: i.limits, driver: !!i.driver }];
    }));
  },

  /** May this user act for a vehicle's driver? */
  mayDrive(info) {
    return !!game.user?.isGM || !!info?.driver?.isOwner;
  },

  /** REF + the control Skill, as the driver has them (Interface, for a Netrunner in its systems). */
  base(info) {
    if (!info?.driver) return 0;
    return CPR.stat(info.driver, "ref") + (info.override ? info.override.rank : Number(CPR.skill(info.driver, info.skill)?.system?.level) || 0);
  },

  /** The Netrunner in a vehicle's systems (the one who has quickhacked it, else any linked): { actor, rank }, or null. */
  _runner(tokenId) {
    const linked = (globalThis.canvas?.tokens?.placeables ?? []).filter((t) => t?.actor && !Vehicles.isVehicle(t.actor) && Hack.state(t.actor).links[tokenId]);
    const t = linked.find((x) => Hack.state(x.actor).links[tokenId].hacked) ?? linked[0];
    return t ? { actor: t.actor, rank: Hack.rig(t.actor).rank } : null;
  },

  /** Is the light low where a vehicle is? (Kill Headlights only matters there.) */
  _lowLight(token) {
    try {
      return !!token?.document && Sources.lightAt(token.document) !== "bright";
    } catch {
      return false;
    }
  },

  _now() {
    return Number(game.time?.worldTime) || 0;
  },

  /** NOS tanks fitted: a count, or null when the vehicle lists nothing to go by (they aren't counted then). */
  tanks(actor) {
    const n = Rules.nosTanks([...(actor?.items ?? [])].filter((i) => ["itemUpgrade", "cyberware", "gear"].includes(i.type)).map((i) => ({ name: i.name, amount: i.system?.amount })));
    if (n) return n;
    const fitted = this._nos(actor);
    return fitted === null ? null : fitted ? 1 : 0;
  },

  /** A vehicle's SP stops its share; the rest comes off its SDP. Returns what got through. */
  async _hurt(actor, amount) {
    const taken = Math.max(0, (Number(amount) || 0) - CPR.armor(actor).body);
    if (taken) await CPR.damageHP(actor, taken, { reason: "chase" });
    return taken;
  },

  /**
   * GM: move someone aboard for whoever asked, to another vehicle or (seatId) another seat of theirs.
   * @returns {Promise<object>} { ok: true, driven: does the vehicle they were in still have a driver }, or { ok: false, message }
   */
  async _moveSeat(userId, who, from, to, seatId = null) {
    this._moving += 1;
    try {
      const may = Vehicles.mayMove(game.users?.get?.(userId), who, from, to);
      const done = may.ok ? await Vehicles.move(who, to, seatId, { from }) : may;
      if (!done.ok) return { ok: false, reason: done.reason, message: done.message };
      this._seeWheels();
    } finally {
      this._moving -= 1;
    }
    this.wheelsSoon();
    this.refresh();
    return { ok: true, driven: !!Vehicles.driver(from) };
  },

  /** Is a NOS fitted: true, false, or null when the vehicle lists nothing. */
  _nos(actor) {
    const text = Hack._vehicle(actor).text;
    if (/\bnos\b|nitro/i.test(text)) return true;
    return [...(actor?.items ?? [])].some((i) => i.type === "itemUpgrade") ? false : null;
  },

  _fail(key, data) {
    ui.notifications?.warn(L(`${LANG}.Chase.Error.${key}`, data));
    return null;
  },

  card(actor, { title, lines = [], tone = "cyan", buttons = [], img = ICON, whisper = null }) {
    return Cards.post({
      actor,
      kicker: L(`${LANG}.Chase.Kicker`),
      title,
      img,
      tone,
      body: lines.filter(Boolean).map((l) => `<p>${l}</p>`).join(""),
      buttons,
      whisper,
      flags: { chase: true }
    });
  },

  /** "3 squares (13–25 m/yds)" for a gap. */
  gapText(squares) {
    const b = Rules.band(squares);
    return b ? L(`${LANG}.Chase.Gap`, { squares: Math.max(0, squares), min: b.min, max: b.max }) : L(`${LANG}.Chase.GapLost`, { squares });
  },

  /* ---------------------------------------- */
  /*  The GM's side                           */
  /* ---------------------------------------- */

  async _write(combat, chase) {
    await combat.setFlag(MODULE_ID, CHASE_FLAG, chase);
    // The tokens stand where the chase says; a client that wrote it draws it too.
    await ChaseScene.layout(combat);
    this._onChase(combat);
    return chase;
  },

  /** The vehicle tokens to start with: the ones selected, else every one on the scene. */
  candidates() {
    const vehicles = (list) => [...(list ?? [])].filter((t) => t?.actor && Vehicles.isVehicle(t.actor));
    const picked = vehicles(globalThis.canvas?.tokens?.controlled);
    return picked.length ? picked : vehicles(globalThis.canvas?.tokens?.placeables);
  },

  /**
   * GM: start a chase between vehicle tokens (default: the selected ones, else every vehicle on
   * the scene). Each starts in the square its place along the road says (the one furthest back is
   * square 0, every five map squares ahead another), or the one given ({ <token id>: square }).
   * Everyone aboard joins the Initiative order and rolls.
   */
  async start(tokens = null, { squares = {}, combat = game.combat } = {}) {
    if (!game.user?.isGM) return this._fail("GmOnly");
    const list = [...(tokens ?? this.candidates())].filter((t) => t?.actor && Vehicles.isVehicle(t.actor));
    if (list.length < 2) return this._fail("TwoVehicles");
    combat ??= await this._combat();
    if (!combat) return this._fail("NoCombat");
    const placed = ChaseScene.squaresFor(list);
    const chase = Rules.create(foundry.utils.randomID(), list.map((t) => ({ id: t.id, square: squares[t.id] ?? placed[t.id] ?? 0 })));
    chase.at = Number(combat.round) || 0;
    await this._write(combat, chase);
    await this.card(null, {
      title: L(`${LANG}.Chase.Card.Started`),
      lines: [L(`${LANG}.Chase.Card.StartedText`, { list: list.map((t) => esc(t.name)).join(", ") }), L(`${LANG}.Chase.Card.SetGrid`)]
    });
    await this.muster(combat);
    this._warnNoDrivers(chase);
    return chase;
  },

  /** The names of the vehicles still in a chase with no one at the wheel. */
  driverless(chase = this.of()) {
    return chase ? Rules.active(chase).map(([id]) => this.info(id, chase)).filter((i) => i.actor && !i.driver).map((i) => i.name) : [];
  },

  /** Tell this GM which vehicles have no one at the wheel. */
  _warnNoDrivers(chase) {
    const list = this.driverless(chase);
    if (list.length) ui.notifications?.warn(L(`${LANG}.Chase.Error.NoDrivers`, { list: list.join(", ") }));
  },

  /** Moves the GM's client is making for someone: their own card says who left the wheel. */
  _moving: 0,

  /** token id -> was someone at the wheel, as this client last saw it. */
  _wheel: new Map(),

  /** Take in who's driving now. Returns the infos of those whose driver has gone since (`fresh`: only look at vehicles not seen yet). */
  _seeWheels({ fresh = false } = {}) {
    const chase = this.of();
    if (!chase || chase.ended) {
      this._wheel.clear();
      return [];
    }
    const gone = [];
    for (const [id] of Rules.active(chase)) {
      if (fresh && this._wheel.has(id)) continue;
      const info = this.info(id, chase);
      if (!info.actor) continue;
      if (this._wheel.get(id) && !info.driver && !info.override) gone.push(info);
      this._wheel.set(id, !!info.driver);
    }
    return gone;
  },

  /** The active GM: a driver has left the wheel to nobody. The GM's told, and a Round that waited on that driver goes on. */
  async wheels(combat = game.combat) {
    if (this._moving) return [];
    const gone = this._seeWheels();
    const chase = this.of(combat);
    if (!Compat.isActiveGM || !chase || chase.ended) return gone;
    for (const info of gone) await this.card(null, { title: L(`${LANG}.Chase.Card.NoDriver`, { name: esc(info.name) }), lines: [L(`${LANG}.Chase.Card.NoDriverText`)], tone: "yellow", img: info.img, whisper: Cards.gms() });
    if (chase.pending && !Rules.waiting(chase, this._infos(chase)).length) await this.endRound(combat);
    return gone;
  },

  /** A combat to run it in: the one being viewed, else a new one on this scene. */
  async _combat() {
    if (game.combat) return game.combat;
    const cls = globalThis.getDocumentClass?.("Combat") ?? globalThis.Combat;
    if (!cls?.create) return null;
    const combat = await cls.create({ scene: globalThis.canvas?.scene?.id ?? null, active: true });
    await combat?.activate?.();
    return combat ?? null;
  },

  /**
   * GM: put everyone aboard the chase's vehicles into the Initiative order (with their token when
   * they have one on the scene), and roll for those who haven't. A chase has no top of the order
   * for whoever started the engine: drivers roll like everyone else.
   */
  async muster(combat = game.combat) {
    const chase = this.of(combat);
    if (!chase || chase.ended || !Compat.isActiveGM || !Settings.get("chaseInitiative")) return [];
    const have = [...(combat.combatants ?? [])];
    const inIt = (actor) => have.some((c) => c.actorId === actor.id || c.actor === actor || c.actor?.id === actor.id);
    const add = [];
    for (const [id] of Rules.active(chase)) {
      for (const actor of this.info(id, chase).occupants) {
        if (inIt(actor) || add.some((a) => a.actorId === actor.id)) continue;
        const tok = actor.getActiveTokens?.()?.[0] ?? null;
        add.push({ actorId: actor.id, tokenId: tok?.id ?? null, sceneId: tok ? (globalThis.canvas?.scene?.id ?? null) : null, hidden: false });
      }
    }
    if (add.length && combat.createEmbeddedDocuments) await combat.createEmbeddedDocuments("Combatant", add);
    const aboard = new Set(Rules.active(chase).flatMap(([id]) => this.info(id, chase).occupants.map((a) => a.id)));
    const roll = [...(combat.combatants ?? [])].filter((c) => aboard.has(c.actorId ?? c.actor?.id) && (c.initiative === null || c.initiative === undefined)).map((c) => c.id);
    if (roll.length && combat.rollInitiative) await combat.rollInitiative(roll);
    return roll;
  },

  /** GM: end the chase. The vehicles stay where they are. */
  async end(combat = game.combat) {
    if (!game.user?.isGM || !this.of(combat)) return null;
    if (combat.unsetFlag) await combat.unsetFlag(MODULE_ID, CHASE_FLAG);
    else delete combat.flags[MODULE_ID][CHASE_FLAG];
    this._onChase(combat);
    await this.card(null, { title: L(`${LANG}.Chase.Card.Ended`), lines: [L(`${LANG}.Chase.Card.EndedText`)], tone: "yellow" });
    return true;
  },

  /** GM: move a vehicle by hand (setting the grid, a failed Maneuver's square back). */
  async shift(id, by, combat = game.combat) {
    const chase = this.of(combat);
    if (!game.user?.isGM || !chase?.vehicles?.[id]) return null;
    return this._write(combat, Rules.shift(chase, id, by));
  },

  /** GM: a vehicle leaves the chase ("stopped", "crash", "lost"), or comes back (null). */
  async setOut(id, why, combat = game.combat) {
    const chase = structuredClone(this.of(combat) ?? null);
    if (!game.user?.isGM || !chase?.vehicles?.[id]) return null;
    chase.vehicles[id].out = why || null;
    chase.ended = Rules.isOver(chase);
    await this._write(combat, chase);
    if (chase.ended) await this._over(chase);
    return chase;
  },

  /** GM: a vehicle's NOS tanks are full again. */
  async refill(id, combat = game.combat) {
    const actor = this.of(combat)?.vehicles?.[id] ? this.info(id).actor : null;
    if (!game.user?.isGM || !actor) return null;
    await actor.update({ [`flags.${MODULE_ID}.${NOS_FLAG}`]: { used: 0, at: null } });
    this.refresh();
    return true;
  },

  /** GM: add vehicle tokens to a running chase, level with the last one in it. */
  async add(tokens = this.candidates(), combat = game.combat) {
    const chase = structuredClone(this.of(combat) ?? null);
    if (!game.user?.isGM || !chase) return null;
    const back = Math.min(0, ...Rules.active(chase).map(([, v]) => v.square));
    for (const t of tokens) if (t?.actor && Vehicles.isVehicle(t.actor) && (!chase.vehicles[t.id] || chase.vehicles[t.id].out)) chase.vehicles[t.id] = Rules.blank(back);
    chase.ended = Rules.isOver(chase);
    await this._write(combat, chase);
    await this.muster(combat);
    this._warnNoDrivers(chase);
    return chase;
  },

  /** GM: something in the road. Every driver spends this Round's Action on a Maneuver against the DV. */
  async obstacle(dv = Rules.OBSTACLE_DVS[0], combat = game.combat) {
    const chase = structuredClone(this.of(combat) ?? null);
    if (!game.user?.isGM || !chase || chase.ended) return null;
    chase.obstacle = { id: foundry.utils.randomID(), dv: Number(dv) || Rules.OBSTACLE_DVS[0], done: [] };
    await this._write(combat, chase);
    const adrift = this.driverless(chase);
    await this.card(null, { title: L(`${LANG}.Chase.Card.Obstacle`, { dv: chase.obstacle.dv }), lines: [L(`${LANG}.Chase.Card.ObstacleText`), adrift.length ? L(`${LANG}.Chase.Card.ObstacleNoDriver`, { list: adrift.map(esc).join(", ") }) : null], tone: "yellow" });
    return chase;
  },

  /** The Round turned: position everyone, or wait for the drivers who haven't chosen. */
  async _onRound(combat) {
    const chase = this.of(combat);
    if (!chase || chase.ended || !Compat.isActiveGM || !this.on) return null;
    if (!((Number(combat.round) || 0) > (Number(chase.at) || 0))) return null;
    return this.endRound(combat);
  },

  /**
   * GM: the end of the Round. With every driver's choice in, the vehicles position; otherwise the
   * chase waits on them (`force`: don't wait; whoever hasn't chosen keeps pace).
   */
  async endRound(combat = game.combat, { force = false } = {}) {
    const chase = this.of(combat);
    if (!game.user?.isGM || !chase || chase.ended) return null;
    const infos = this._infos(chase);
    const wait = force ? [] : Rules.waiting(chase, infos);
    if (wait.length) {
      if (!chase.pending) {
        await this._write(combat, { ...structuredClone(chase), pending: true });
        await this.card(null, {
          title: L(`${LANG}.Chase.Card.Positioning`),
          lines: [L(`${LANG}.Chase.Card.WaitingOn`, { list: wait.map((id) => esc(this.info(id, chase).name)).join(", ") })],
          tone: "yellow"
        });
      }
      return null;
    }
    const names = Object.fromEntries(Object.keys(chase.vehicles).map((id) => [id, this.info(id, chase)]));
    const out = Rules.resolveRound(chase, infos);
    out.chase.pending = false;
    out.chase.at = Number(combat.round) || 0;
    await this._write(combat, out.chase);
    // An Emergency Brake has bitten: the hard stop is spent.
    for (const m of out.moves) {
      const i = names[m.id];
      if (m.why === "drift" && i.actor && i.conds.includes("vhEmergencyBrake")) await Conditions.remove(["vhEmergencyBrake"], i.actor);
    }
    const lines = out.moves.map((m) => {
      const i = names[m.id];
      const data = { name: esc(i.name), total: m.total ?? "", dv: m.dv ?? "", speed: m.speed ?? "", hack: esc(i.conds.filter((c) => c === "vhEmergencyBrake" || c === "vhEngineKill").map((c) => Registry.get(c)?.name ?? c).join(", ")) };
      return L(`${LANG}.Chase.Move.${m.why}`, data);
    });
    const front = Rules.active(out.chase).sort((a, b) => b[1].square - a[1].square);
    if (front.length > 1) {
      lines.push(front.slice(1).map(([id, v], n) => `${esc(names[front[n][0]].name)} → ${esc(names[id].name)}: ${this.gapText(Rules.gap(front[n][1], v))}`).join("<br>"));
    }
    await this.card(null, { title: L(`${LANG}.Chase.Card.Round`, { round: chase.round }), lines, tone: out.moves.some((m) => m.why === "crash") ? "red" : "cyan" });
    if (out.ended) await this._over(out.chase);
    return out;
  },

  _over() {
    return this.card(null, { title: L(`${LANG}.Chase.Card.Over`), lines: [L(`${LANG}.Chase.Card.OverText`)], tone: "pink" });
  },

  /** What a driver's client asks the GM to write. */
  async _act({ combat: combatId, op, id, intent, total, key, target, ok, actor: uuid, damage } = {}, userId = game.user?.id) {
    const combat = game.combats?.get?.(combatId) ?? game.combat;
    const now = this.of(combat);
    if (!now?.vehicles?.[id] || now.ended) return false;
    let chase = structuredClone(now);
    const v = chase.vehicles[id];
    v.help ??= { position: 0, maneuver: 0 };
    if (op === "leap") {
      const from = this.info(id, now);
      const to = now.vehicles[target] ? this.info(target, now) : null;
      const who = from.occupants.find((a) => a.uuid === uuid);
      if (!who || !to?.actor || to.v.out || id === target) return false;
      if (!Rules.leap({ squares: Rules.gap(from.v, to.v), close: !!from.v.close, move: CPR.stat(who, "move") }).ok) return false;
      const done = await this._moveSeat(userId, who, from.actor, to.actor);
      if (done.ok) await this.muster(combat);
      return done;
    }
    if (op === "seat") {
      const from = this.info(id, now);
      const who = from.occupants.find((a) => a.uuid === uuid);
      return who && target ? this._moveSeat(userId, who, from.actor, from.actor, target) : false;
    }
    // Positioning and Maneuvers are for whoever has the wheel: the driver's own player, or the GM.
    const gm = !!Rights.user(userId)?.isGM;
    const wheel = this.info(id, now);
    if (!gm && !Rights.may(userId, wheel.driver)) Rights.deny(userId, "chaseAct", `${op}: not ${wheel.name}'s driver`);
    if (op === "position") {
      const lim = wheel.limits;
      if (!gm && v.pos) return false;
      if (v.out || v.wild || !Rules.allowed(intent, lim)) return false;
      v.pos = { intent, total: intent === "up" ? Number(total) || 0 : null };
      if (intent === "up") v.help.position = 0;
      await this._write(combat, chase);
      // The last one the Round was waiting on: position now.
      if (chase.pending && !Rules.waiting(chase, this._infos(chase)).length) await this.endRound(combat);
      return true;
    }
    if (op === "maneuver") {
      if (key !== "obstacle" && !Rules.MANEUVERS[key]) return false;
      if (!gm) {
        // Made or not goes by the total against the Maneuver's own DV, and a ram does no more than its dice can.
        const dv = key === "obstacle" ? now.obstacle?.dv : Rules.MANEUVERS[key].dv;
        if (v.out || (key === "obstacle" && (!now.obstacle || (now.obstacle.done ?? []).includes(id)))) return false;
        ok = !wheel.limits.noManeuver && total !== null && Number(total) > dv;
        const most = [...Rules.ramDamage({ plow: wheel.plow, nos: !!v.nos }).matchAll(/(\d+)d(\d+)/g)].reduce((n, m) => n + m[1] * m[2], 0);
        if (damage) damage = Object.fromEntries([id, target].map((vid) => [vid, Math.max(0, Math.min(most, Number(damage[vid]) || 0))]));
      }
      v.help.maneuver = 0;
      if (key === "obstacle") {
        if (chase.obstacle) chase.obstacle.done = [...new Set([...(chase.obstacle.done ?? []), id])];
      } else if (ok || key === "nos") {
        // NOS kicks whether or not the driver keeps control of it.
        chase = Rules.applyManeuver(chase, key, id, target);
      }
      // What failing costs: a square, or the driver's control of it.
      if (!ok) {
        const cost = Rules.failure(key, { total, dv: key === "obstacle" ? now.obstacle?.dv : Rules.MANEUVERS[key]?.dv });
        chase = cost === "back" ? Rules.shift(chase, id, -1) : Rules.loseControl(chase, id);
      }
      await this._write(combat, chase);
      const mine = this.info(id, now);
      // A NOS tank is spent, where the vehicle's tanks can be counted.
      if (key === "nos" && mine.actor && mine.tanks) {
        const spent = mine.actor.flags?.[MODULE_ID]?.[NOS_FLAG] ?? null;
        const full = mine.tanksLeft >= mine.tanks;
        await mine.actor.update({ [`flags.${MODULE_ID}.${NOS_FLAG}`]: { used: full ? 1 : (Number(spent?.used) || 0) + 1, at: full ? this._now() : (spent?.at ?? this._now()) } });
      }
      // Ramming: each side's SP stops its share, the rest comes off its SDP.
      if (ok && key === "ram" && damage) {
        for (const vid of [id, target]) {
          const a = now.vehicles[vid] ? this.info(vid, now).actor : null;
          if (a && Number(damage[vid]) > 0) await this._hurt(a, damage[vid]);
        }
      }
      return true;
    }
    return false;
  },

  /* ---------------------------------------- */
  /*  The drivers' side                       */
  /* ---------------------------------------- */

  /** A driving Check for a vehicle's driver: the roll, what the quickhacks and a passenger's help add. null when cancelled. */
  async _drive(info, what, event) {
    // A Netrunner has no Skill called Interface: the Check is REF alone, and their Interface is added.
    const check = await CPR.skillCheck(info.driver, info.skill, { event, stat: "ref" });
    if (!check) return null;
    const help = Number(info.v?.help?.[what]) || 0;
    const rank = info.override ? info.override.rank : 0;
    const mods = [];
    if (info.override) mods.push(L(`${LANG}.Chase.Card.ModOverride`, { n: rank }));
    if (info.limits.mod) mods.push(L(`${LANG}.Chase.Card.ModHack`, { n: info.limits.mod }));
    if (help) mods.push(L(`${LANG}.Chase.Card.ModHelp`, { n: help }));
    // Tires, thrusters, a Stunt Frame, a trailer in tow.
    const gear = info.gear?.[what === "position" ? "position" : "maneuver"] ?? { value: 0, parts: [] };
    for (const g of gear.parts) mods.push(L(`${LANG}.Chase.Card.ModGear`, { name: esc(g.name), n: g.value > 0 ? `+${g.value}` : g.value }));
    return { total: (Number(check.total) || 0) + rank + info.limits.mod + help + gear.value, mods: mods.join(", ") };
  },

  _mine(id, combat) {
    const chase = this.of(combat);
    const info = chase?.vehicles?.[id] ? this.info(id, chase) : null;
    if (!info || chase.ended || info.v.out) return this._fail("NotInChase");
    if (!info.driver) return this._fail("NoDriver", { name: info.name });
    if (!this.mayDrive(info)) return this._fail("NotDriver", { name: info.name });
    if (!Socket.ready()) return null;
    return { chase, info };
  },

  /**
   * Positioning (not an Action): "up" rolls REF + the control Skill against the vehicle's DV (it
   * moves when the Round ends, with everyone's); "keep" and "slow" are free. Once a Round.
   */
  async position(id, intent, { event = null, combat = game.combat } = {}) {
    const mine = this._mine(id, combat);
    if (!mine) return null;
    const { info } = mine;
    if (info.v.wild) return this._fail("Block.wild", { name: info.name });
    if (info.v.pos) return this._fail("Positioned", { name: info.name });
    if (info.limits.forced) return this._fail("Forced", { name: info.name });
    if (!Rules.allowed(intent, info.limits)) return this._fail(intent === "up" ? "CantMoveUp" : "MustMoveUp", { name: info.name });
    let roll = null;
    if (intent === "up") {
      roll = await this._drive(info, "position", event);
      if (!roll) return null;
    }
    if (!(await Socket.request("chaseAct", { combat: combat.id, op: "position", id, intent, total: roll?.total ?? null }))) return this._fail("NotInChase");
    const p = info.positioning;
    await this.card(info.driver, {
      title: L(`${LANG}.Chase.Card.Intent.${intent}`, { name: esc(info.name) }),
      lines: intent === "up"
        ? [L(`${LANG}.Chase.Card.VsPositioning`, { skill: esc(info.skill), total: roll.total, dv: p.dv ?? "–", speed: p.speed ?? "–" }), roll.mods || null, L(`${LANG}.Chase.Card.AtRoundEnd`)]
        : [L(`${LANG}.Chase.Card.Free`)],
      img: info.img
    });
    return { intent, total: roll?.total ?? null };
  },

  /**
   * A Chase Maneuver (the driver's Action): Pull in Close, NOS, PIT, Pull Ahead, Ramming, or the
   * Maneuver an obstacle forces ("obstacle"). A Steering Lock fails it with no roll.
   */
  async maneuver(id, key, targetId = null, { event = null, combat = game.combat } = {}) {
    const mine = this._mine(id, combat);
    if (!mine) return null;
    const { chase, info } = mine;
    const obstacle = key === "obstacle";
    if (obstacle && (!chase.obstacle || (chase.obstacle.done ?? []).includes(id))) return this._fail("NoObstacle");
    const target = targetId ? this.info(targetId, chase) : null;
    if (obstacle && info.v.wild) return this._fail("Block.wild", { name: info.name });
    if (!obstacle) {
      const block = Rules.maneuverBlock(key, { limits: info.limits, me: info.v, target: target?.v ?? null, nos: key === "nos" ? this._nos(info.actor) : null, tanks: key === "nos" ? info.tanksLeft || (info.tanks ? 0 : null) : null });
      // The GM knows the vehicle better than its sheet does.
      if (block && !(block === "needs" && game.user.isGM)) return this._fail(`Block.${block}`, { name: info.name });
    }
    const dv = obstacle ? chase.obstacle.dv : Rules.MANEUVERS[key].dv;
    const name = L(`${LANG}.Chase.Maneuver.${key}`);
    let roll = null;
    let ok = false;
    if (!info.limits.noManeuver) {
      roll = await this._drive(info, "maneuver", event);
      if (!roll) return null;
      ok = roll.total > dv;
    }
    // Ramming: 6d6 to each side (a Combat Plow spares its own, and hits harder off the NOS).
    let damage = null;
    let ram = null;
    if (ok && key === "ram") {
      const dice = async (formula) => Number((await new Roll(formula).evaluate()).total) || 0;
      const formula = Rules.ramDamage({ plow: info.plow, nos: !!info.v.nos });
      const theirs = await dice(formula);
      const mine = info.plow ? 0 : await dice(Rules.RAM_DAMAGE);
      const through = (i, n) => Math.max(0, n - (i?.actor ? CPR.armor(i.actor).body : 0));
      damage = { [id]: mine, [targetId]: theirs };
      ram = { name: esc(info.name), mine, mineTaken: through(info, mine), target: esc(target?.name ?? ""), theirs, theirsTaken: through(target, theirs), formula };
    }
    const cost = ok ? null : Rules.failure(key, { total: roll?.total ?? null, dv });
    if (!(await Socket.request("chaseAct", { combat: combat.id, op: "maneuver", id, key, target: targetId, ok, total: roll?.total ?? null, damage }))) return this._fail("NotInChase");
    const lines = [roll ? L(`${LANG}.Chase.Card.VsManeuver`, { skill: esc(info.skill), total: roll.total, dv }) : L(`${LANG}.Chase.Card.SteeringLock`), roll?.mods || null];
    if (ok || key === "nos") lines.push(L(`${LANG}.Chase.Effect.${key}${ok ? "" : "Fail"}`, { name: esc(info.name), target: esc(target?.name ?? "") }));
    if (ram) lines.push(L(`${LANG}.Chase.Card.${info.plow ? "RamPlow" : "RamDamage"}`, ram));
    // A Crash Control System on either side of a ram: nobody aboard that one suffers Whiplash.
    if (ram) for (const i of [info, target]) if (i?.crashControl) lines.push(L(`${LANG}.Chase.Card.CrashControl`, { name: esc(i.name) }));
    if (cost) lines.push(L(`${LANG}.Chase.Card.${cost === "back" ? "DropsBack" : "LoseControl"}`, { name: esc(info.name) }));
    const gm = (action, label, icon) => ({ action, label: L(`${LANG}.Chase.Card.${label}`), icon, gm: true, data: { vehicle: id } });
    await this.card(info.driver, {
      title: L(`${LANG}.Chase.Card.${ok ? "ManeuverOk" : "ManeuverFail"}`, { name: esc(info.name), maneuver: esc(name) }),
      lines,
      tone: ok ? "cyan" : "pink",
      img: info.img,
      // Out of control, it's the GM's to move: back a square, into something, or out of the chase.
      buttons: cost === "control" ? [gm("chase-back", "BackButton", "fa-solid fa-backward-step"), gm("chase-hit", "HitButton", "fa-solid fa-car-burst"), gm("chase-spin", "SpinButton", "fa-solid fa-rotate")] : []
    });
    return { ok, total: roll?.total ?? null, dv, cost };
  },

  /**
   * A passenger helps the driver (their Action): Local Expert for the next Positioning Check,
   * Perception for the next Maneuver. The GM grants the Complementary +1 from the card.
   * @param {"position"|"maneuver"} what
   */
  async help(actor, id, what, { event = null, combat = game.combat } = {}) {
    if (!actor?.isOwner) return this._fail("NotYours");
    const chase = this.of(combat);
    const info = chase?.vehicles?.[id] ? this.info(id, chase) : null;
    if (!info || !info.occupants.includes(actor) || info.driver === actor) return this._fail("NotPassenger");
    if (info.override) return this._fail("Overridden", { name: info.name });
    if (!info.driver) return this._fail("NoDriver", { name: info.name });
    const skill = what === "position" ? ([...(actor.items ?? [])].find((i) => i.type === "skill" && slug(i.name).startsWith("localexpert") && Number(i.system?.level) > 0)?.name ?? "Local Expert") : "Perception";
    const check = await CPR.skillCheck(actor, skill, { event, stat: "int" });
    if (!check) return null;
    await this.card(actor, {
      title: L(`${LANG}.Chase.Card.Help.${what}`, { name: esc(actor.name), vehicle: esc(info.name) }),
      lines: [L(`${LANG}.Chase.Card.HelpText`, { skill: esc(skill), total: Number(check.total) || 0 })],
      buttons: [{ action: "chase-help", label: L(`${LANG}.Chase.Card.HelpButton`), icon: "fa-solid fa-plus", gm: true, data: { vehicle: id, what } }]
    });
    return check;
  },

  /** The vehicles someone aboard can leap to now: [{ from, to (infos), distance, reach }]. */
  leaps(actor, chase = this.of()) {
    if (!chase || chase.ended || !actor) return [];
    const move = CPR.stat(actor, "move");
    const live = Rules.active(chase).map(([id]) => this.info(id, chase));
    const out = [];
    for (const from of live.filter((i) => i.occupants.includes(actor))) {
      for (const to of live) {
        if (to === from || !to.actor) continue;
        const r = Rules.leap({ squares: Rules.gap(from.v, to.v), close: !!from.v.close, move });
        if (r.ok) out.push({ from, to, distance: r.distance, reach: r.reach });
      }
    }
    return out;
  },

  /**
   * Leap from one vehicle to another (a Move Action): it has to be within the leaper's MOVE,
   * measured from the far end of the range band, or the near end when their driver has Pulled in
   * Close. They land in the other vehicle's first free seat that doesn't drive, or any that's free.
   */
  async leap(actor, fromId, toId, { combat = game.combat } = {}) {
    if (!actor?.isOwner) return this._fail("NotYours");
    const chase = this.of(combat);
    const from = chase?.vehicles?.[fromId] ? this.info(fromId, chase) : null;
    const to = chase?.vehicles?.[toId] ? this.info(toId, chase) : null;
    if (!from || !to?.actor || chase.ended || from.v.out || to.v.out || fromId === toId || !from.occupants.includes(actor)) return this._fail("NotAboard");
    const r = Rules.leap({ squares: Rules.gap(from.v, to.v), close: !!from.v.close, move: CPR.stat(actor, "move") });
    if (!r.ok) return this._fail(r.distance === null ? "LeapLost" : "LeapFar", { name: to.name, distance: r.distance, reach: r.reach });
    if (!Vehicles.freeSeats(to.actor, actor).length) return this._fail("LeapFull", { name: to.name });
    const driving = from.seat === actor;
    const done = await Socket.request("chaseAct", { combat: combat.id, op: "leap", id: fromId, target: toId, actor: actor.uuid });
    if (!done?.ok) return done ? Vehicles.tell(done) : this._fail("NotAboard");
    await this.card(actor, {
      title: L(`${LANG}.Chase.Card.Leap`, { name: esc(actor.name), target: esc(to.name) }),
      lines: [
        L(`${LANG}.Chase.Card.LeapText`, { from: esc(from.name), distance: r.distance, reach: r.reach, edge: L(`${LANG}.Chase.Card.${from.v.close ? "LeapNear" : "LeapFarEnd"}`) }),
        driving && !done.driven ? L(`${LANG}.Chase.Card.LeapWheel`, { from: esc(from.name) }) : null
      ],
      img: to.img
    });
    return r;
  },

  /* ---------------------------------------- */
  /*  The Action HUD, cards and the window    */
  /* ---------------------------------------- */

  /** What a vehicle's driver can do now: Positioning choices and Maneuvers, as { key, label, sub?, icon, target? }. */
  options(info, chase) {
    const out = { position: [], maneuvers: [] };
    if (!info?.v || info.v.out || info.v.wild || chase.ended) return out;
    const lim = info.limits;
    const p = info.positioning;
    if (!info.v.pos && !lim.forced) {
      if (lim.up) out.position.push({ key: "up", label: L(`${LANG}.Chase.Hud.up`), sub: p.dv ? `DV${p.dv}` : "", icon: "fa-solid fa-angles-up" });
      if (lim.keep) out.position.push({ key: "keep", label: L(`${LANG}.Chase.Hud.keep`), icon: "fa-solid fa-equals" });
      if (lim.slow) out.position.push({ key: "slow", label: L(`${LANG}.Chase.Hud.slow`), icon: "fa-solid fa-angles-down" });
    }
    const man = (key, target = null) => ({ key, target: target?.id ?? null, label: target ? L(`${LANG}.Chase.Hud.At`, { maneuver: L(`${LANG}.Chase.Maneuver.${key}`), target: target.name }) : L(`${LANG}.Chase.Maneuver.${key}`), sub: `DV${Rules.MANEUVERS[key].dv}`, icon: { close: "fa-solid fa-compress", nos: "fa-solid fa-fire-flame-simple", pit: "fa-solid fa-rotate", ahead: "fa-solid fa-forward", ram: "fa-solid fa-car-burst" }[key] });
    if (chase.obstacle && !(chase.obstacle.done ?? []).includes(info.id)) out.maneuvers.push({ key: "obstacle", target: null, label: L(`${LANG}.Chase.Maneuver.obstacle`), sub: `DV${chase.obstacle.dv}`, icon: "fa-solid fa-triangle-exclamation", alert: true });
    out.maneuvers.push(man("close"));
    if (this._nos(info.actor) !== false && lim.up && info.tanksLeft !== 0) {
      const nos = man("nos");
      if (info.tanksLeft !== null) nos.sub = L(`${LANG}.Chase.Hud.NosSub`, { dv: Rules.MANEUVERS.nos.dv, left: info.tanksLeft, tanks: info.tanks });
      out.maneuvers.push(nos);
    }
    for (const [oid, o] of Rules.active(chase)) {
      if (oid === info.id || !Rules.adjacent(info.v, o)) continue;
      const t = this.info(oid, chase);
      for (const key of ["pit", "ahead", "ram"]) out.maneuvers.push(man(key, t));
    }
    return out;
  },

  /** The chase's vehicles an actor has to do with: the vehicle itself, or one they're aboard. */
  _rides(actor, chase) {
    return Rules.active(chase).map(([id]) => this.info(id, chase)).filter((i) => i.actor === actor || i.driver === actor || i.occupants.includes(actor));
  },

  /** The Turn entries for the Action HUD: Positioning and Maneuvers at the wheel, a hand for the driver from the other seats. */
  entries(actor) {
    const chase = this.on ? this.of() : null;
    if (!chase || !actor) return [];
    const out = [];
    for (const info of this._rides(actor, chase)) {
      const driving = info.actor === actor || info.driver === actor;
      if (driving && info.driver && this.mayDrive(info)) {
        const o = this.options(info, chase);
        const chosen = info.v.wild ? L(`${LANG}.Chase.Hud.Wild`) : info.v.pos ? L(`${LANG}.Chase.Hud.${info.v.pos.intent}`) : info.limits.forced ? L(`${LANG}.Chase.Hud.Forced`) : "";
        out.push({
          key: "chase:position", label: L(`${LANG}.Chase.Hud.Positioning`), sub: chosen || (info.positioning.dv ? `DV${info.positioning.dv}` : ""), icon: "fa-solid fa-flag-checkered",
          alert: !!chase.pending && !chosen, on: !!chosen, off: chase.ended,
          buttons: o.position.map((b) => ({ key: `chase:pos:${info.id}:${b.key}`, label: b.sub ? `${b.label} (${b.sub})` : b.label, icon: b.icon }))
        });
        out.push({
          key: "chase:maneuver", label: L(`${LANG}.Chase.Hud.Maneuver`), sub: info.v.wild ? L(`${LANG}.Chase.Hud.Wild`) : info.limits.noManeuver ? L(`${LANG}.Chase.Hud.Locked`) : "", icon: "fa-solid fa-road", alert: o.maneuvers.some((m) => m.alert), off: chase.ended,
          buttons: o.maneuvers.map((b) => ({ key: `chase:man:${info.id}:${b.key}:${b.target ?? ""}`, label: `${b.label} (${b.sub})`, icon: b.icon }))
        });
      } else if (info.driver && info.driver !== actor && info.actor !== actor && !chase.ended && !info.override) {
        out.push({
          key: "chase:help", label: L(`${LANG}.Chase.Hud.Help`), sub: info.name, icon: "fa-solid fa-handshake-angle",
          buttons: ["position", "maneuver"].map((what) => ({ key: `chase:help:${info.id}:${what}`, label: L(`${LANG}.Chase.Hud.HelpWith.${what}`), icon: what === "position" ? "fa-solid fa-map-signs" : "fa-solid fa-eye" }))
        });
      }
    }
    // A Move Action: over to another vehicle, when it's within their MOVE.
    const leaps = this.leaps(actor, chase);
    if (leaps.length) {
      out.push({
        key: "chase:leap", label: L(`${LANG}.Chase.Hud.Leap`), sub: L(`${LANG}.Chase.Hud.LeapSub`, { reach: leaps[0].reach }), icon: "fa-solid fa-person-running",
        buttons: leaps.map((l) => ({ key: `chase:leap:${l.from.id}:${l.to.id}`, label: L(`${LANG}.Chase.Hud.LeapTo`, { target: l.to.name, distance: l.distance }), icon: "fa-solid fa-person-running" }))
      });
    }
    for (const info of this._rides(actor, chase).filter((i) => i.actor !== actor)) {
      // A gun mounted on their seat is theirs to fire, with their own Skill.
      for (const gun of this.guns(info, actor)) {
        const modes = gun.system?.fireModes ?? {};
        const b = (mode, label, icon) => ({ key: `chase:fire:${info.id}:${gun.id}:${mode}`, label: L(`${LANG}.Hud.${label}`), icon });
        out.push({
          key: `chase:gun:${gun.id}`, label: gun.name, sub: L(`${LANG}.Chase.Hud.Mounted`, { vehicle: info.name }), img: gun.img,
          buttons: [b("attack", "Attack", "fa-solid fa-crosshairs"), ...(Number(modes.autoFire) > 0 ? [b("autofire", "Autofire", "fa-solid fa-burst")] : []), ...(modes.suppressiveFire ? [b("suppressive", "Suppressive", "fa-solid fa-wind")] : []), b("damage", "Damage", "fa-solid fa-droplet")]
        });
      }
      // A Move Action: another seat.
      const seats = this.freeSeats(info, actor);
      if (seats.length) {
        out.push({
          key: "chase:seat", label: L(`${LANG}.Chase.Hud.Seat`), sub: Vehicles.seatOf(info.actor, actor)?.name ?? "", icon: "fa-solid fa-chair",
          // No one's driving, and they could be.
          alert: !info.driver && !info.override && seats.some((p) => p.drives),
          buttons: seats.map((p) => ({ key: `chase:seat:${info.id}:${p.id}`, label: L(`${LANG}.Chase.Hud.SeatTo`, { seat: p.name ?? "" }), icon: "fa-solid fa-arrow-right-arrow-left" }))
        });
      }
    }
    if (game.user?.isGM && this._rides(actor, chase).length) out.push({ key: "chase:menu", run: "chase:menu", label: L(`${LANG}.Chase.Hud.Menu`), icon: "fa-solid fa-car-side" });
    return out;
  },

  /** Run an Action HUD entry: "chase:<what>:<vehicle token id>[:<arg>[:<target>]]". */
  run(actor, [what, id, arg, target], ctx = {}) {
    if (!this.on) return null;
    switch (what) {
      case "menu":
        return this.menu();
      case "fire":
        return this.fire(actor, id, arg, target || "attack", ctx);
      case "seat":
        return this.changeSeat(actor, id, arg, ctx);
      case "pos":
        return this.position(id, arg, ctx);
      case "man":
        return this.maneuver(id, arg, target || null, ctx);
      case "help":
        return this.help(actor, id, arg, ctx);
      case "leap":
        return this.leap(actor, id, arg, ctx);
      default:
        return null;
    }
  },

  /** A card's button: the GM grants a passenger's +1, or says what a vehicle out of control does (back a square, into something, out of the chase). */
  async click(message, btn) {
    if (!game.user.isGM) return null;
    const combat = game.combat;
    const chase = structuredClone(this.of(combat) ?? null);
    const id = btn.dataset.vehicle;
    if (!chase?.vehicles?.[id] || message?.getFlag?.(MODULE_ID, "done")) return null;
    if (btn.dataset.ncmAction === "chase-help") {
      const what = btn.dataset.what === "maneuver" ? "maneuver" : "position";
      chase.vehicles[id].help = { position: 0, maneuver: 0, ...(chase.vehicles[id].help ?? {}), [what]: 1 };
      await this._write(combat, chase);
    } else if (btn.dataset.ncmAction === "chase-back") await this.shift(id, -1, combat);
    else if (btn.dataset.ncmAction === "chase-spin") await this.setOut(id, "crash", combat);
    else if (btn.dataset.ncmAction === "chase-hit") {
      // Anything it hits counts as ramming.
      const info = this.info(id, chase);
      const rolled = Number((await new Roll(Rules.RAM_DAMAGE).evaluate()).total) || 0;
      const taken = info.actor ? await this._hurt(info.actor, rolled) : 0;
      await this.card(null, { title: L(`${LANG}.Chase.Card.Hit`, { name: esc(info.name) }), lines: [L(`${LANG}.Chase.Card.HitText`, { name: esc(info.name), rolled, taken, formula: Rules.RAM_DAMAGE }), info.crashControl ? L(`${LANG}.Chase.Card.CrashControl`, { name: esc(info.name) }) : null], tone: "red", img: info.img });
    } else return null;
    if (message?.setFlag) await message.setFlag(MODULE_ID, "done", true);
    return true;
  },

  /** combat id -> the chase as this client last saw it, to tell a start and an end from a move. */
  _seen: new Map(),

  /** What is running when the world loads is not a start. */
  _watch() {
    this._seen.clear();
    for (const combat of game.combats ?? []) {
      const chase = this.of(combat);
      if (chase) this._seen.set(combat.id, chase);
    }
  },

  /** A chase started, moved or ended on a combat. */
  _onChase(combat) {
    if (combat?.id) {
      const before = this._seen.get(combat.id) ?? null;
      const chase = this.of(combat);
      if (chase) this._seen.set(combat.id, chase);
      else this._seen.delete(combat.id);
      const what = Rules.chaseEvent(before, chase);
      if (what === "started") Hooks.callAll(HOOKS.chaseStarted, combat, chase);
      else if (what) Hooks.callAll(HOOKS.chaseEnded, combat, chase ?? before, { over: what === "over" });
    }
    this._seeWheels({ fresh: true });
    this.refresh();
  },

  refresh() {
    ChaseScene.redraw();
  },

  /* ---------------------------------------- */
  /*  Whose Turn, and where they sit          */
  /* ---------------------------------------- */

  /** The seat someone has in a vehicle, or null. */
  seatOf(vehicle, person) {
    return Vehicles.seatOf(vehicle, person);
  },

  /**
   * Whose Turn it is, when they're aboard a vehicle in the chase: { actor, info (their vehicle),
   * seat, role ("drive", "gun", "ride"), label ("Lattice · Passenger Seat") }, or null.
   */
  turn(combat = game.combat) {
    const chase = this.on ? this.of(combat) : null;
    const actor = combat?.combatant?.actor ?? null;
    if (!chase || chase.ended || !combat?.started || !actor) return null;
    const info = this._rides(actor, chase)[0];
    if (!info) return null;
    const seat = info.actor === actor ? null : Vehicles.seatOf(info.actor, actor);
    const role = Rules.seatRole(seat, { driving: info.actor === actor || info.driver === actor });
    return { actor, info, seat, role, label: seat?.name ? `${actor.name} · ${seat.name}` : actor.name };
  },

  /**
   * Who a user acts for when they pick a vehicle's token in a chase: whoever's Turn it is, if
   * they're aboard and the user's; else the user's driver; else the first of theirs aboard.
   */
  rider(token, combat = game.combat) {
    const chase = this.on ? this.of(combat) : null;
    if (!token || !chase?.vehicles?.[token.id] || chase.ended) return null;
    const info = this.info(token.id, chase);
    const mine = info.occupants.filter((a) => a.isOwner);
    const now = combat?.combatant?.actor ?? null;
    return mine.find((a) => a === now) ?? (info.driver?.isOwner ? info.driver : null) ?? mine[0] ?? null;
  },

  /** The token of the vehicle someone rides in the chase (they have none of their own while aboard). */
  rideToken(actor, combat = game.combat) {
    const chase = this.on ? this.of(combat) : null;
    if (!chase || chase.ended || !actor) return null;
    return this._rides(actor, chase).find((i) => i.actor !== actor)?.token ?? null;
  },

  /** For the Initiative carousel: the vehicle and seat someone aboard is in ("MaiMai · Passenger Seat"), or null. */
  rideLabel(actor, combat = game.combat) {
    const chase = this.on ? this.of(combat) : null;
    if (!chase || chase.ended || !actor) return null;
    const info = this._rides(actor, chase).find((i) => i.actor !== actor);
    if (!info) return null;
    const seat = Vehicles.seatOf(info.actor, actor);
    return seat?.name ? `${info.name} · ${seat.name}` : info.name;
  },

  /** The guns mounted on someone's seat: theirs to fire. */
  guns(info, actor) {
    const seat = info?.actor ? Vehicles.seatOf(info.actor, actor) : null;
    if (!seat) return [];
    return Vehicles.guns(info.actor, seat.id);
  },

  /** Fire a gun mounted on your seat, with your own Skill (as the vehicle sheet does): mode "attack", "autofire", "suppressive" or "damage". */
  async fire(actor, id, itemId, mode = "attack", { event = null, combat = game.combat } = {}) {
    if (!actor?.isOwner) return this._fail("NotYours");
    const chase = this.of(combat);
    const info = chase?.vehicles?.[id] ? this.info(id, chase) : null;
    const item = info ? this.guns(info, actor).find((i) => i.id === itemId) : null;
    if (!item || typeof item.createRoll !== "function") return this._fail("NotYourGun");
    const { Run } = await import("../hud/run.js");
    const kind = ["attack", "autofire", "suppressive", "damage"].includes(mode) ? mode : "attack";
    const fired = await Vehicles.fire(actor, item, { vehicle: info.actor, mode: kind, event });
    if (fired) return fired.ok ? fired.roll : Vehicles.tell(fired);
    return Run.roll(actor, item, () => (kind === "damage" ? item.createRoll("damage", actor, { damageType: "attack" }) : item.createRoll(kind, actor)), { event, token: info.token });
  },

  /** The seats someone could move to in their vehicle: not their own, and with room. */
  freeSeats(info, actor) {
    return info?.actor && Vehicles.seatOf(info.actor, actor) ? Vehicles.freeSeats(info.actor, actor) : [];
  },

  /** Change seats (a Move Action). Leaving the wheel leaves no one driving until someone slides in. */
  async changeSeat(actor, id, seatId, { combat = game.combat } = {}) {
    if (!actor?.isOwner) return this._fail("NotYours");
    const chase = this.of(combat);
    const info = chase?.vehicles?.[id] ? this.info(id, chase) : null;
    const to = info ? this.freeSeats(info, actor).find((p) => p.id === seatId) : null;
    if (!to) return this._fail("SeatFull");
    const wasDriving = info.seat === actor;
    const done = await Socket.request("chaseAct", { combat: combat.id, op: "seat", id, target: seatId, actor: actor.uuid });
    if (!done?.ok) return done ? Vehicles.tell(done) : this._fail("SeatFull");
    await this.card(actor, {
      title: L(`${LANG}.Chase.Card.Seat`, { name: esc(actor.name), seat: esc(to.name ?? ""), vehicle: esc(info.name) }),
      lines: [L(`${LANG}.Chase.Card.SeatText`), wasDriving && !done.driven ? L(`${LANG}.Chase.Card.LeapWheel`, { from: esc(info.name) }) : null],
      img: info.img
    });
    return true;
  },

  /* ---------------------------------------- */
  /*  The GM's menu                           */
  /* ---------------------------------------- */

  /** GM: start, add to, throw an obstacle into or end the chase; take the selected vehicles out or put them back. */
  async menu(combat = game.combat) {
    if (!game.user?.isGM) return this._fail("GmOnly");
    const chase = this.of(combat);
    const running = !!chase && !chase.ended;
    const picked = [...(globalThis.canvas?.tokens?.controlled ?? [])].filter((t) => t?.actor && Vehicles.isVehicle(t.actor));
    const inIt = picked.filter((t) => chase?.vehicles?.[t.id]);
    const B = (action, icon, data) => ({ action, label: L(`${LANG}.Chase.Menu.${action}`, data), icon });
    const buttons = [];
    if (!running) buttons.push(B("start", "fa-solid fa-flag-checkered"));
    else {
      if (picked.some((t) => !chase.vehicles[t.id] || chase.vehicles[t.id].out)) buttons.push(B("add", "fa-solid fa-plus"));
      for (const dv of Rules.OBSTACLE_DVS) buttons.push({ ...B("obstacle", "fa-solid fa-triangle-exclamation", { dv }), action: `obstacle:${dv}` });
      buttons.push(B("endRound", "fa-solid fa-forward-step"));
      if (inIt.some((t) => !chase.vehicles[t.id].out)) buttons.push(B("stopped", "fa-solid fa-hand"), B("crash", "fa-solid fa-car-burst"));
      if (inIt.length) buttons.push(B("refill", "fa-solid fa-fire-flame-simple"));
      // What's under the wheels: Racing Tires count on pavement, Offroad Tires off it.
      buttons.push(B(combat?.flags?.[MODULE_ID]?.chaseSurface === "offroad" ? "pavement" : "offroad", "fa-solid fa-road"));
    }
    if (chase) buttons.push(B("end", "fa-solid fa-xmark"));
    const pick = await Compat.DialogV2.wait({
      window: { title: L(`${LANG}.Chase.Title`) },
      content: `<p>${L(`${LANG}.Chase.Menu.${running ? "Running" : "Idle"}`, { n: picked.length })}</p>`,
      buttons,
      rejectClose: false
    });
    if (!pick) return null;
    const [what, arg] = String(pick).split(":");
    switch (what) {
      case "start":
        return this.start(picked.length ? picked : null, { combat });
      case "add":
        return this.add(picked, combat);
      case "obstacle":
        return this.obstacle(Number(arg), combat);
      case "endRound":
        return this.endRound(combat, { force: true });
      case "stopped":
      case "crash":
        for (const t of inIt) await this.setOut(t.id, what, combat);
        return true;
      case "refill":
        for (const t of inIt) await this.refill(t.id, combat);
        return true;
      case "end":
        return this.end(combat);
      case "offroad":
      case "pavement":
        await combat?.setFlag?.(MODULE_ID, "chaseSurface", what);
        return what;
      default:
        return null;
    }
  }
};
