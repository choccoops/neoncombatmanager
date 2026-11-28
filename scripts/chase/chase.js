import { MODULE_ID, LANG } from "../constants.js";
import { Settings } from "../settings.js";
import { Socket } from "../socket.js";
import { Compat } from "../compat.js";
import { CPR } from "../cpr.js";
import { Cards } from "../combat/cards.js";
import { Conditions } from "../conditions/engine.js";
import { Registry } from "../conditions/registry.js";
import { Hack } from "../hack/hack.js";
import { isVehicle, VAS } from "../cover/data.js";
import { L, esc, slug, debounce } from "../util.js";
import * as Rules from "./rules.js";

/** Combat flag (under the module scope): the chase (scripts/chase/rules.js). */
export const CHASE_FLAG = "chase";
const ICON = "icons/svg/wing.svg";
const HUB = "cpr-neon-hub";

/**
 * Hot Pursuit (2070 Core Rules ch.11): a chase between vehicle tokens on an abstract Chase Grid.
 *
 * - The GM starts it with the vehicles selected. Everyone aboard them (MMuton's vehicle sheet)
 *   joins the Initiative order and rolls, so passengers get their Turns too.
 * - Whoever's at the wheel positions (move up, keep pace, slow down) and takes Chase Maneuvers
 *   from the Action HUD or the Chase Grid window; passengers can help with a Complementary +1.
 * - When the Round turns, every vehicle positions at once: the grid moves, a vehicle more than 8
 *   squares from everyone is gone, and the chase ends when fewer than two are left in it.
 * - The vehicle quickhacks (scripts/hack) bite: Emergency Brake and Engine Kill drop it back,
 *   Jammed Ignition keeps it from moving up, Throttle Surge makes it, Steering Lock fails Maneuvers.
 *
 * The chase lives on the combat (flags[MODULE].chase), written by the active GM; every client
 * draws from it. A driver's client rolls, and asks the GM to write what the roll decided.
 */
export const Chase = {
  /** combat id -> chase id this client has opened the window for. */
  _shown: new Map(),
  app: null,

  get on() {
    return !!Settings.get("chaseGrid");
  },

  init() {
    Socket.on("chaseAct", (data, userId) => this._act(data, userId));
    Hooks.on("getSceneControlButtons", (controls) => Compat.addSceneTools(controls, [
      { name: "ncm-chase", title: `${LANG}.Chase.Title`, icon: "fa-solid fa-car-side", order: 113, visible: this.on, onClick: () => this.open() }
    ]));
    // "/chase" opens the window.
    Hooks.on("chatMessage", (log, message) => {
      if (!this.on || !/^\/chase\s*$/i.test(String(message ?? ""))) return true;
      this.open();
      return false;
    });
    Hooks.on("updateCombat", (combat, changed) => {
      const keys = Object.keys(foundry.utils.flattenObject(changed ?? {}));
      if (keys.some((k) => k.includes(`flags.${MODULE_ID}.${CHASE_FLAG}`) || k.includes(`flags.${MODULE_ID}.-=${CHASE_FLAG}`))) this._onChase(combat);
      if ("round" in (changed ?? {})) this._onRound(combat).catch((err) => console.error(`${MODULE_ID} | chase`, err));
      if ("round" in (changed ?? {}) || "turn" in (changed ?? {})) this.refresh();
    });
    Hooks.on("deleteCombat", (combat) => {
      this._shown.delete(combat.id);
      this.refresh();
    });
    // Someone gets in or out, a vehicle takes damage, a quickhack lands or wears off.
    const muster = debounce(() => this.muster().catch((err) => console.error(`${MODULE_ID} | chase`, err)), 200);
    Hooks.on("updateActor", (actor, changed) => {
      if (!this.of() || !isVehicle(actor)) return;
      if (changed?.flags?.[VAS] && Compat.isActiveGM) muster();
      this.refresh();
    });
    for (const h of ["createActiveEffect", "deleteActiveEffect", "updateActiveEffect", "updateCombatant"]) Hooks.on(h, () => this.refresh());
    Hooks.on(`${MODULE_ID}.refreshUI`, () => this.refresh());
  },

  ready() {
    for (const combat of game.combats ?? []) {
      const c = this.of(combat);
      if (c) this._shown.set(combat.id, c.id);
    }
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
    const seats = actor?.flags?.[VAS]?.positions ?? [];
    const kind = Rules.kindOf(seats, actor?.flags?.[HUB]?.vehicle2070?.kind ?? null);
    const hp = actor?.system?.derivedStats?.hp ?? {};
    const move = Number(actor?.system?.stats?.move?.value) || 0;
    const damaged = Rules.isDamaged(hp.value, hp.max);
    const conds = actor ? this.hacks(actor) : [];
    const driver = actor ? Hack.driver(actor) : null;
    const skill = Rules.CONTROL_SKILLS[kind];
    return {
      id, token, actor, v, kind, skill, move, damaged, conds, driver,
      name: token?.name ?? actor?.name ?? id,
      img: token?.document?.texture?.src ?? actor?.img ?? ICON,
      occupants: actor ? Hack.occupants(actor) : [],
      limits: Rules.limits(conds, { kind }),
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

  /** REF + the control Skill, as the driver has them. */
  base(driver, skill) {
    return CPR.stat(driver, "ref") + (Number(CPR.skill(driver, skill)?.system?.level) || 0);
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

  card(actor, { title, lines = [], tone = "cyan", buttons = [], img = ICON }) {
    return Cards.post({
      actor,
      kicker: L(`${LANG}.Chase.Kicker`),
      title,
      img,
      tone,
      body: lines.filter(Boolean).map((l) => `<p>${l}</p>`).join(""),
      buttons,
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
    // A client that wrote it draws it too (the update hook fires for everyone on a live world).
    this._onChase(combat);
    return chase;
  },

  /** The vehicle tokens to start with: the ones selected, else every one on the scene. */
  candidates() {
    const vehicles = (list) => [...(list ?? [])].filter((t) => t?.actor && isVehicle(t.actor));
    const picked = vehicles(globalThis.canvas?.tokens?.controlled);
    return picked.length ? picked : vehicles(globalThis.canvas?.tokens?.placeables);
  },

  /**
   * GM: start a chase between vehicle tokens (default: the selected ones, else every vehicle on
   * the scene), each in a square of its own choosing ({ <token id>: square }; default: all level).
   * Everyone aboard joins the Initiative order and rolls.
   */
  async start(tokens = null, { squares = {}, combat = game.combat } = {}) {
    if (!game.user?.isGM) return this._fail("GmOnly");
    const list = [...(tokens ?? this.candidates())].filter((t) => t?.actor && isVehicle(t.actor));
    if (list.length < 2) return this._fail("TwoVehicles");
    combat ??= await this._combat();
    if (!combat) return this._fail("NoCombat");
    const chase = Rules.create(foundry.utils.randomID(), list.map((t) => ({ id: t.id, square: squares[t.id] ?? 0 })));
    chase.at = Number(combat.round) || 0;
    await this._write(combat, chase);
    await this.card(null, {
      title: L(`${LANG}.Chase.Card.Started`),
      lines: [L(`${LANG}.Chase.Card.StartedText`, { list: list.map((t) => esc(t.name)).join(", ") }), L(`${LANG}.Chase.Card.SetGrid`)]
    });
    await this.muster(combat);
    return chase;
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

  /** GM: end the chase and take the grid away. */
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

  /** GM: add vehicle tokens to a running chase, level with the last one in it. */
  async add(tokens = this.candidates(), combat = game.combat) {
    const chase = structuredClone(this.of(combat) ?? null);
    if (!game.user?.isGM || !chase) return null;
    const back = Math.min(0, ...Rules.active(chase).map(([, v]) => v.square));
    for (const t of tokens) if (t?.actor && isVehicle(t.actor) && (!chase.vehicles[t.id] || chase.vehicles[t.id].out)) chase.vehicles[t.id] = Rules.blank(back);
    chase.ended = Rules.isOver(chase);
    await this._write(combat, chase);
    await this.muster(combat);
    return chase;
  },

  /** GM: something in the road. Every driver spends this Round's Action on a Maneuver against the DV. */
  async obstacle(dv = Rules.OBSTACLE_DVS[0], combat = game.combat) {
    const chase = structuredClone(this.of(combat) ?? null);
    if (!game.user?.isGM || !chase || chase.ended) return null;
    chase.obstacle = { id: foundry.utils.randomID(), dv: Number(dv) || Rules.OBSTACLE_DVS[0], done: [] };
    await this._write(combat, chase);
    await this.card(null, { title: L(`${LANG}.Chase.Card.Obstacle`, { dv: chase.obstacle.dv }), lines: [L(`${LANG}.Chase.Card.ObstacleText`)], tone: "yellow" });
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
  async _act({ combat: combatId, op, id, intent, total, key, target, ok } = {}) {
    const combat = game.combats?.get?.(combatId) ?? game.combat;
    const now = this.of(combat);
    if (!now?.vehicles?.[id] || now.ended) return false;
    let chase = structuredClone(now);
    const v = chase.vehicles[id];
    v.help ??= { position: 0, maneuver: 0 };
    if (op === "position") {
      const lim = this.info(id, now).limits;
      if (v.out || !Rules.allowed(intent, lim)) return false;
      v.pos = { intent, total: intent === "up" ? Number(total) || 0 : null };
      if (intent === "up") v.help.position = 0;
      await this._write(combat, chase);
      // The last one the Round was waiting on: position now.
      if (chase.pending && !Rules.waiting(chase, this._infos(chase)).length) await this.endRound(combat);
      return true;
    }
    if (op === "maneuver") {
      v.help.maneuver = 0;
      if (key === "obstacle") {
        if (chase.obstacle) chase.obstacle.done = [...new Set([...(chase.obstacle.done ?? []), id])];
      } else if (ok || key === "nos") {
        // NOS kicks whether or not the driver keeps control of it.
        chase = Rules.applyManeuver(chase, key, id, target);
      }
      await this._write(combat, chase);
      return true;
    }
    return false;
  },

  /* ---------------------------------------- */
  /*  The drivers' side                       */
  /* ---------------------------------------- */

  /** A driving Check for a vehicle's driver: the roll, what the quickhacks and a passenger's help add. null when cancelled. */
  async _drive(info, what, event) {
    const check = await CPR.skillCheck(info.driver, info.skill, { event, stat: "ref" });
    if (!check) return null;
    const help = Number(info.v?.help?.[what]) || 0;
    const mods = [];
    if (info.limits.mod) mods.push(L(`${LANG}.Chase.Card.ModHack`, { n: info.limits.mod }));
    if (help) mods.push(L(`${LANG}.Chase.Card.ModHelp`, { n: help }));
    return { total: (Number(check.total) || 0) + info.limits.mod + help, mods: mods.join(", ") };
  },

  _mine(id, combat) {
    const chase = this.of(combat);
    const info = chase?.vehicles?.[id] ? this.info(id, chase) : null;
    if (!info || chase.ended || info.v.out) return this._fail("NotInChase");
    if (!info.driver) return this._fail("NoDriver", { name: info.name });
    if (!this.mayDrive(info)) return this._fail("NotDriver", { name: info.name });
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
    if (info.v.pos) return this._fail("Positioned", { name: info.name });
    if (info.limits.forced) return this._fail("Forced", { name: info.name });
    if (!Rules.allowed(intent, info.limits)) return this._fail(intent === "up" ? "CantMoveUp" : "MustMoveUp", { name: info.name });
    let roll = null;
    if (intent === "up") {
      roll = await this._drive(info, "position", event);
      if (!roll) return null;
    }
    await Socket.request("chaseAct", { combat: combat.id, op: "position", id, intent, total: roll?.total ?? null });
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
    if (!obstacle) {
      const block = Rules.maneuverBlock(key, { limits: info.limits, me: info.v, target: target?.v ?? null, nos: key === "nos" ? this._nos(info.actor) : null });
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
    await Socket.request("chaseAct", { combat: combat.id, op: "maneuver", id, key, target: targetId, ok });
    const lines = [roll ? L(`${LANG}.Chase.Card.VsManeuver`, { skill: esc(info.skill), total: roll.total, dv }) : L(`${LANG}.Chase.Card.SteeringLock`), roll?.mods || null];
    if (ok || key === "nos") lines.push(L(`${LANG}.Chase.Effect.${key}${ok ? "" : "Fail"}`, { name: esc(info.name), target: esc(target?.name ?? "") }));
    if (ok && key === "ram") {
      const dice = async () => Number((await new Roll(Rules.RAM_DAMAGE).evaluate()).total) || 0;
      lines.push(L(`${LANG}.Chase.Card.RamDamage`, { name: esc(info.name), mine: await dice(), target: esc(target?.name ?? ""), theirs: await dice(), formula: Rules.RAM_DAMAGE }));
    }
    if (!ok) lines.push(L(`${LANG}.Chase.Card.${obstacle ? "ObstacleFail" : "LoseControl"}`));
    await this.card(info.driver, {
      title: L(`${LANG}.Chase.Card.${ok ? "ManeuverOk" : "ManeuverFail"}`, { name: esc(info.name), maneuver: esc(name) }),
      lines,
      tone: ok ? "cyan" : "pink",
      img: info.img,
      buttons: ok ? [] : [{ action: "chase-back", label: L(`${LANG}.Chase.Card.BackButton`), icon: "fa-solid fa-backward-step", gm: true, data: { vehicle: id } }]
    });
    return { ok, total: roll?.total ?? null, dv };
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

  /* ---------------------------------------- */
  /*  The Action HUD, cards and the window    */
  /* ---------------------------------------- */

  /** What a vehicle's driver can do now: Positioning choices and Maneuvers, as { key, label, sub?, icon, target? }. */
  options(info, chase) {
    const out = { position: [], maneuvers: [] };
    if (!info?.v || info.v.out || chase.ended) return out;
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
    if (this._nos(info.actor) !== false && lim.up) out.maneuvers.push(man("nos"));
    for (const [oid, o] of Rules.active(chase)) {
      if (oid === info.id || !Rules.adjacent(info.v, o)) continue;
      const t = this.info(oid, chase);
      for (const key of ["pit", "ahead", "ram"]) out.maneuvers.push(man(key, t));
    }
    return out;
  },

  /** The chase's vehicles an actor has to do with: the vehicle itself, or one they're aboard. */
  _rides(actor, chase) {
    return Rules.active(chase).map(([id]) => this.info(id, chase)).filter((i) => i.actor === actor || i.occupants.includes(actor));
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
        const chosen = info.v.pos ? L(`${LANG}.Chase.Hud.${info.v.pos.intent}`) : info.limits.forced ? L(`${LANG}.Chase.Hud.Forced`) : "";
        out.push({
          key: "chase:position", label: L(`${LANG}.Chase.Hud.Positioning`), sub: chosen || (info.positioning.dv ? `DV${info.positioning.dv}` : ""), icon: "fa-solid fa-flag-checkered",
          alert: !!chase.pending && !chosen, on: !!chosen, off: chase.ended,
          buttons: o.position.map((b) => ({ key: `chase:pos:${info.id}:${b.key}`, label: b.sub ? `${b.label} (${b.sub})` : b.label, icon: b.icon }))
        });
        out.push({
          key: "chase:maneuver", label: L(`${LANG}.Chase.Hud.Maneuver`), sub: info.limits.noManeuver ? L(`${LANG}.Chase.Hud.Locked`) : "", icon: "fa-solid fa-road", alert: o.maneuvers.some((m) => m.alert), off: chase.ended,
          buttons: o.maneuvers.map((b) => ({ key: `chase:man:${info.id}:${b.key}:${b.target ?? ""}`, label: `${b.label} (${b.sub})`, icon: b.icon }))
        });
      } else if (info.driver && info.driver !== actor && info.actor !== actor && !chase.ended) {
        out.push({
          key: "chase:help", label: L(`${LANG}.Chase.Hud.Help`), sub: info.name, icon: "fa-solid fa-handshake-angle",
          buttons: ["position", "maneuver"].map((what) => ({ key: `chase:help:${info.id}:${what}`, label: L(`${LANG}.Chase.Hud.HelpWith.${what}`), icon: what === "position" ? "fa-solid fa-map-signs" : "fa-solid fa-eye" }))
        });
      }
    }
    if (out.length) out.push({ key: "chase:open", run: "chase:open", label: L(`${LANG}.Chase.Title`), icon: "fa-solid fa-car-side" });
    return out;
  },

  /** Run an Action HUD entry: "chase:<what>:<vehicle token id>[:<arg>[:<target>]]". */
  run(actor, [what, id, arg, target], ctx = {}) {
    if (!this.on) return null;
    switch (what) {
      case "open":
        return this.open();
      case "pos":
        return this.position(id, arg, ctx);
      case "man":
        return this.maneuver(id, arg, target || null, ctx);
      case "help":
        return this.help(actor, id, arg, ctx);
      default:
        return null;
    }
  },

  /** A card's button: the GM grants a passenger's +1, or drops a vehicle back a square. */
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
    else return null;
    if (message?.setFlag) await message.setFlag(MODULE_ID, "done", true);
    return true;
  },

  /** A chase started (or ended) on a combat: show it to this client. */
  _onChase(combat) {
    const chase = this.of(combat);
    if (chase && this.on && combat === game.combat && this._shown.get(combat.id) !== chase.id) {
      this._shown.set(combat.id, chase.id);
      this.open().catch((err) => console.error(`${MODULE_ID} | chase`, err));
    }
    if (!chase) this._shown.delete(combat.id);
    this.refresh();
  },

  refresh() {
    if (this.app?.rendered) this.app.render();
  },

  /** Open the Chase Grid window. */
  async open() {
    if (typeof document === "undefined" || !globalThis.foundry?.applications?.api?.ApplicationV2) return null;
    const { ChaseApp } = await import("./chase-app.js");
    return ChaseApp.open();
  },

  /** Everything the window draws. */
  context(combat = game.combat) {
    const chase = this.of(combat);
    const gm = !!game.user?.isGM;
    if (!chase) return { chase: null, gm, candidates: gm ? this.candidates().map((t) => ({ id: t.id, name: t.name })) : [] };
    const infos = Object.fromEntries(Object.keys(chase.vehicles).map((id) => [id, this.info(id, chase)]));
    const live = Rules.active(chase).sort((a, b) => b[1].square - a[1].square);
    const rows = Object.keys(chase.vehicles).sort((a, b) => (chase.vehicles[a].out ? 1 : 0) - (chase.vehicles[b].out ? 1 : 0) || chase.vehicles[b].square - chase.vehicles[a].square).map((id) => {
      const i = infos[id];
      const mine = !i.v.out && !!i.driver && this.mayDrive(i);
      const o = mine ? this.options(i, chase) : { position: [], maneuvers: [] };
      const aboard = i.occupants.filter((a) => a !== i.driver && a.isOwner);
      return {
        id, name: i.name, img: i.img, out: i.v.out, outText: i.v.out ? L(`${LANG}.Chase.Out.${i.v.out}`) : "",
        driver: i.driver?.name ?? L(`${LANG}.Chase.NoDriver`), hasDriver: !!i.driver,
        skill: i.skill, speed: i.positioning.speed, dv: i.positioning.dv, crash: i.positioning.crash, damaged: i.damaged, pit: !!i.v.pit, close: !!i.v.close,
        handsFull: !!i.driver && this.base(i.driver, i.skill) < Rules.HANDS_FULL,
        help: (i.v.help?.position ? [L(`${LANG}.Chase.HelpChip.position`)] : []).concat(i.v.help?.maneuver ? [L(`${LANG}.Chase.HelpChip.maneuver`)] : []),
        hacks: i.conds.map((c) => ({ name: Registry.get(c)?.name ?? c, img: Registry.get(c)?.img ?? "", hint: Registry.get(c)?.hint ?? "" })),
        chosen: i.v.pos ? L(`${LANG}.Chase.Hud.${i.v.pos.intent}`) : i.limits.forced && !i.v.out ? L(`${LANG}.Chase.Hud.Forced`) : "",
        waiting: !!chase.pending && !i.v.pos && !i.limits.forced && !!i.driver && !i.v.out,
        gaps: i.v.out ? [] : live.filter(([o2]) => o2 !== id).map(([o2, w]) => ({ name: infos[o2].name, text: this.gapText(Rules.gap(i.v, w)), ahead: w.square > i.v.square, adjacent: Rules.adjacent(i.v, w) })),
        position: o.position, maneuvers: o.maneuvers,
        helpers: !i.v.out && i.driver && !chase.ended ? aboard.map((a) => ({ uuid: a.uuid, name: a.name })) : []
      };
    });
    return {
      chase, gm, rows,
      round: chase.round, ended: !!chase.ended, pending: !!chase.pending,
      obstacle: chase.obstacle ? { dv: chase.obstacle.dv } : null,
      obstacleDvs: Rules.OBSTACLE_DVS,
      squares: Rules.squares(chase).map((s) => ({ ...s, vehicles: s.ids.map((id) => ({ id, name: infos[id].name, img: infos[id].img })) }))
    };
  }
};
