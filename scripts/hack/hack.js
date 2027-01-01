import { MODULE_ID, LANG } from "../constants.js";
import { Settings } from "../settings.js";
import { Socket } from "../socket.js";
import { Rights } from "../rights.js";
import { Compat } from "../compat.js";
import { CPR } from "../cpr.js";
import { Cards } from "../combat/cards.js";
import { Ladder } from "../roller/ladder.js";
import { Humanity } from "../humanity/humanity.js";
import { Conditions } from "../conditions/engine.js";
import { Registry } from "../conditions/registry.js";
import { L, esc, slug, debounce } from "../util.js";
import { squaresBetween } from "../arsenal/timing.js";
import { Dv } from "../arsenal/dv.js";
import { Far } from "../senses/far.js";
import { Levels } from "../senses/levels.js";
import { Vehicles } from "../vehicle-source.js";
import { hasNewDash, isSuit, jackInBlock, LINK_DRIVE } from "../chase/newdash.js";
import { Occupants } from "../chase/occupants.js";
import { linkKey, parseLinkKey } from "../chase/occupants-data.js";
import * as Rules from "./rules.js";
import { arrival } from "./fx-plan.js";
import { HackFx } from "./fx.js";
import { RANGE_MODES, edgeDistance, linkEnds, metres, nearPoint, portRangeOf, reachVerdict } from "./range-data.js";

/**
 * Actor flag (under the module scope): { links: { <link key>: link }, cooldowns: { <item id>: cd },
 * lockouts: { <link key>: until } }. A link key is the target's token id; for someone aboard a
 * vehicle with no token of their own it's "<vehicle token id>~<actor id>" (occupants-data.js).
 * A link made plugged in to the vehicle the Netrunner rides (a direct connection) says `direct`.
 */
export const HACK_FLAG = "hack";
const PATH = `flags.${MODULE_ID}.${HACK_FLAG}`;
// Cyberpunk RED's own Netrunning status icon (the Netrunning condition uses it too).
const ICON = "systems/cyberpunk-red-core/icons/compendium/status/netrunning.svg";
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Quickhacking in the field (Core Rules ch.10, Part 1), from the Action HUD: Jack In (or Ghost
 * Jack In) to the token you target, Breach its Passwalls, run the quickhacks slotted in your deck,
 * Jack Out; the target can try to kick you out. Each step rolls, posts a card and plays its
 * animation (fx.js) by what the roll decided.
 *
 * Who's in whose Neuroport lives on the Netrunner's actor (the HACK_FLAG), so their player writes
 * it; what happens to the target (conditions, damage) and a target kicking them out goes through
 * the GM.
 *
 * Range and line of sight (the "Reach" section below): Jack In, Breach and a quickhack each need the
 * target within the deck's range and in sight, measured to its token (someone aboard a vehicle
 * with no token of their own: to the vehicle's); a link whose target leaves range, or dies, drops.
 * The world setting `hackRange` enforces it, only warns, or leaves it to the table.
 *
 * Left to the table: counting NET Actions, a direct connection by cord to someone on foot, sight
 * between floors, Pathfinder bonuses, and Self-ICE: Defender's uses an hour.
 */
export const Hack = {
  /** Tests shorten the wait for the upload to arrive. */
  wait,

  get on() {
    return !!Settings.get("hackFlow");
  },

  init() {
    HackFx.init();
    Socket.on("hackState", async ({ actor, update }, userId) => {
      const doc = await fromUuid(actor);
      const safe = Object.fromEntries(Object.entries(update ?? {}).filter(([k]) => k.startsWith(`${PATH}.`)));
      if (doc && !Rights.may(userId, doc) && !Object.entries(safe).every(([k, v]) => this._throwsOut(userId, k, v))) Rights.deny(userId, "hackState", doc.name);
      if (doc && Object.keys(safe).length) await doc.update(safe);
      return true;
    });
    // (only what a quickhack does to the Netrunner themself goes this way)
    Socket.on("hackDamage", async ({ actor, amount }, userId) => {
      const doc = await fromUuid(actor);
      if (doc && !Rights.may(userId, doc)) Rights.deny(userId, "hackDamage", doc.name);
      return doc ? CPR.damageHP(doc, amount, { reason: "quickhack" }) : 0;
    });
    // The Awareness Ladder is the GM's to move: Memory Wipe a step down, a failed Ghost Jack In a step up.
    Socket.on("hackLadder", async ({ dir, wipe }, userId) => {
      if (!Rights.user(userId)?.isGM && ((dir < 0 && !wipe) || ![...game.actors, ...(canvas?.tokens?.placeables ?? []).map((t) => t.actor)].some((a) => a && Rights.may(userId, a) && this.rig(a).deck))) Rights.deny(userId, "hackLadder");
      const combat = game.combat?.started ? game.combat : null;
      if (!combat || !Settings.get("awarenessLadder")) return null;
      const before = Ladder.level(combat);
      if (wipe && !Rules.wipeCalms(before)) return { before, after: before };
      await Ladder.step(combat, dir < 0 ? -1 : 1);
      return { before, after: Ladder.level(combat) };
    });
    Rights.rule("quickhack", (userId, by, target, ask) => this._hacks(userId, by, target, ask));
    // A Manual System Reboot, by someone aboard: the quickhacks on the vehicle go.
    Rights.rule("reboot", async (userId, by, target, { remove = [] }) => {
      const who = await fromUuid(by.actor);
      return remove.length > 0 && Rights.may(userId, who) && this._aboard(target, who) && remove.every((id) => Registry.get(id)?.category === "quickhack" && id.startsWith("vh"));
    });
    // Cyberpsychosis runs out: the 2d6 Humanity Loss it leaves behind.
    Hooks.on(`${MODULE_ID}.conditionExpired`, (actor, c) => {
      if (c?.id !== "qhCyberpsychosis" || !Compat.isActiveGM || !this.on) return;
      Humanity.take(actor, "2d6", { key: `qh-${Date.now()}`, reason: L(`${LANG}.Hack.Card.PsychosisOver`) }).catch((err) => console.warn(`${MODULE_ID} | Cyberpsychosis' Humanity Loss`, err));
    });
    // A target that leaves the scene takes its links with it: its own, and those to the people aboard it.
    Hooks.on("deleteToken", (doc) => {
      if (!Compat.isActiveGM) return;
      this._prune((k) => k.tokenId === doc.id);
    });
    // Someone gets out of a vehicle: the links to them as its occupant go.
    Vehicles.onChange((vehicle) => {
      soon();
      if (!Compat.isActiveGM) return;
      const aboard = this.occupants(vehicle).map((a) => a.id);
      const mine = (canvas?.tokens?.placeables ?? []).filter((t) => t.actor === vehicle).map((t) => t.id);
      if (mine.length) this._prune((k) => k.occupant && mine.includes(k.tokenId) && !aboard.includes(k.actorId));
    });
    // A link ends when its target is out of range or dead, or the cord comes out: looked at as tokens move, as seats change, as someone dies.
    const soon = debounce(() => this.sweep().catch((err) => console.warn(`${MODULE_ID} | quickhack range`, err)), 300);
    this.sweepSoon = soon;
    Hooks.on("updateToken", (doc, changed) => {
      if (["x", "y", "elevation"].some((k) => changed?.[k] !== undefined)) soon();
    });
    Hooks.on("createActiveEffect", (effect) => {
      if (effect?.statuses?.has?.("dead")) soon();
    });
    Hooks.on("updateCombat", (combat, changed) => {
      if (changed?.turn !== undefined || changed?.round !== undefined) soon();
    });
  },

  /* ---------------------------------------- */
  /*  What a player's client may ask for      */
  /* ---------------------------------------- */

  /** A token (document) by its id, on whichever scene it's on: the asker needn't be on the GM's. */
  _tokenDoc(id) {
    const here = canvas?.tokens?.get?.(id);
    if (here) return here.document ?? here;
    for (const scene of game.scenes ?? []) {
      const doc = scene.tokens?.get?.(id);
      if (doc) return doc;
    }
    return null;
  },

  /** Is this actor aboard this vehicle? */
  _aboard(vehicle, actor) {
    return !!actor && Vehicles.isVehicle(vehicle) && this.occupants(vehicle).some((a) => a === actor || a.uuid === actor.uuid);
  },

  /** Throwing a Netrunner out of your own Neuroport (Eject), or of the vehicle you're aboard (Reboot): the link, and the lockout after it. Nothing else of theirs. */
  _throwsOut(userId, path, value) {
    const [, what, key] = path.slice(PATH.length + 1).match(/^(links|lockouts)\.(?:-=)?(.+)$/) ?? [];
    if (!what || (what === "links" && !(path.includes(".links.-=") && value === null))) return false;
    if (what === "lockouts" && !(Number(value) <= game.time.worldTime + Rules.LOCKOUT_SECONDS)) return false;
    const k = parseLinkKey(key);
    const host = this._tokenDoc(k.tokenId)?.actor;
    if (!host) return false;
    if (k.occupant) return this.occupants(host).some((a) => a.id === k.actorId && Rights.may(userId, a));
    return Rights.may(userId, host) || (Vehicles.isVehicle(host) && this.occupants(host).some((a) => Rights.may(userId, a)));
  },

  /** A quickhack landing: one slotted in the asker's own deck, through a Neuroport they're in with its Passwalls down (or near enough for it to spread). */
  async _hacks(userId, { runner: uuid, link: key, hack }, target, { add = [], remove = [], options = {} }) {
    const runner = await fromUuid(uuid);
    const link = Rights.may(userId, runner) ? this.state(runner).links[key] : null;
    const rig = link ? this.rig(runner) : null;
    const q = rig?.hacks.find((h) => h.key === hack);
    if (!q || Number(link.walls) > 0) return false;
    const flags = Object.keys(options?.flags?.[MODULE_ID] ?? {});
    if (Object.keys(options ?? {}).some((k) => k !== "flags") || flags.some((k) => k !== "burnAtStart")) return false;
    const k = parseLinkKey(key);
    const at = this._tokenDoc(k.tokenId);
    const victim = k.occupant ? (at?.actor ? this.occupants(at.actor).find((a) => a.id === k.actorId) : null) : at?.actor;
    if (!victim) return false;
    const direct = victim === target || victim.uuid === target.uuid;
    if (remove.length) return direct && !add.length && hack === "speedwarecrash" && remove.every((id) => Registry.get(id)?.category === "chrome" && Registry.get(id)?.chrome?.kind !== "berserk");
    const does = hack === "overheat" ? [q.condition, "onFireMild", "onFireStrong"] : [q.condition];
    if (!add.length || !add.every((id) => does.includes(id))) return false;
    if (direct) return true;
    if (!Rules.spread(hack, rig.hardware)) return false;
    const grid = at.parent?.grid ?? {};
    const size = Number(grid.size) || 100;
    const reach = Rules.SPREAD_METRES / (Number(grid.distance) || 2) + 1;
    return [...(at.parent?.tokens ?? [])].some((t) => t.id !== at.id && (t.actor === target || t.actor?.uuid === target.uuid) && Math.max(Math.abs(t.x - at.x), Math.abs(t.y - at.y)) / size <= reach + Math.max(Number(t.width) || 1, Number(at.width) || 1));
  },

  /** Drop every Netrunner's links whose key (parsed) the test picks. */
  _prune(gone) {
    for (const r of this._runners()) {
      const keys = Object.keys(this.state(r.actor).links).filter((key) => gone(parseLinkKey(key)));
      if (keys.length) this._write(r.actor, Object.fromEntries(keys.map((key) => [`${PATH}.links.-=${key}`, null])));
    }
  },

  /* ---------------------------------------- */
  /*  State                                   */
  /* ---------------------------------------- */

  state(actor) {
    const f = actor?.flags?.[MODULE_ID]?.[HACK_FLAG] ?? {};
    return { links: f.links ?? {}, cooldowns: f.cooldowns ?? {}, lockouts: f.lockouts ?? {} };
  },

  async _write(actor, update) {
    if (actor.isOwner) return actor.update(update);
    return Socket.request("hackState", { actor: actor.uuid, update });
  },

  now() {
    const c = game.combat?.started ? game.combat : null;
    return { combat: c?.id ?? null, round: c?.round ?? 0, turn: c?.turn ?? 0, time: game.time.worldTime, roundSeconds: Number(Settings.get("roundSeconds")) || 3 };
  },

  /** The Netrunner's rig: the deck they run, their Netrunner role and Interface, the quickhacks slotted. */
  rig(actor) {
    const items = [...(actor?.items ?? [])];
    const decks = items.filter((i) => i.type === "cyberdeck");
    const deck = decks.find((i) => i.system?.equipped === "equipped") ?? decks.find((i) => i.system?.isInstalled) ?? null;
    const role = items.find((i) => i.type === "role" && i.id === actor?.system?.roleInfo?.activeNetRole)
      ?? items.find((i) => i.type === "role" && /netrunner/i.test(i.name ?? "")) ?? null;
    const slotted = deck ? (deck.system?.installedItems?.list ?? []).map((id) => actor.items.get(id)).filter(Boolean) : [];
    const hacks = slotted.map((i) => Rules.quickhackOf(i)).filter(Boolean);
    // A Cybersuite's built-in quickhacks (Neon At Home knows which): no item, no slot.
    for (const name of deck ? this._builtIn(actor) : []) {
      const q = Rules.quickhackNamed(name);
      if (q && !hacks.some((h) => h.key === q.key)) hacks.push(q);
    }
    const hardware = slotted.filter((i) => i.type === "itemUpgrade").map((i) => i.name ?? "");
    return { deck, role, rank: Number(role?.system?.rank) || 0, hacks, hardware, heatSink: hardware.some((n) => /heat sink/i.test(n)), overclock: hardware.some((n) => /overclock/i.test(n)) };
  },

  /** The names of the quickhacks built in to the Cybersuite holding the deck, from Neon At Home. */
  _builtIn(actor) {
    try {
      const home = game.modules?.get?.(Rules.HOME_ID);
      const list = home?.active ? home.api?.rig?.(actor)?.builtIn : null;
      return Array.isArray(list) ? list.map((q) => q?.name).filter(Boolean) : [];
    } catch (err) {
      console.warn(`${MODULE_ID} | couldn't read the Cybersuite's quickhacks`, err);
      return [];
    }
  },

  /** A quickhack's picture: its condition's, else the Program's own, else the Netrunning icon. */
  _img(actor, q) {
    return (q?.condition ? Registry.get(q.condition)?.img : null) ?? actor?.items?.get?.(q?.id)?.img ?? ICON;
  },

  /**
   * The Neuroports this character is in (on this scene): [{ id (the link's key), link, token,
   * actor, name (what this user calls them), occupant }]. For someone aboard a vehicle with no token of their own, `token` is
   * the vehicle's (what range is measured to and the animations are drawn to) and `actor` is them;
   * once they're out of it, the link no longer shows (and Jack Out clears it).
   */
  links(actor) {
    return Object.entries(this.state(actor).links)
      .map(([id, link]) => {
        const k = parseLinkKey(id);
        const token = canvas?.tokens?.get?.(k.tokenId) ?? null;
        const who = !k.occupant ? token?.actor ?? null : token?.actor ? this.occupants(token.actor).find((a) => a.id === k.actorId) ?? null : null;
        // (someone aboard: what this user calls them now, not what the link was made under)
        const name = !k.occupant ? token?.name ?? "" : (who && token && Occupants.on ? Occupants.label(token, who) : "") || link?.name || who?.name || "";
        return { id, link, token, actor: who, name, occupant: k.occupant };
      })
      .filter((l) => l.link && l.token && (!l.occupant || l.actor));
  },

  /**
   * Everyone on the scene who could be in someone's Neuroport: each token (as it is), and whoever
   * rides in a vehicle with no token of their own, as { id (their link key as an occupant), name,
   * actor, center, ride (the vehicle's token) }.
   */
  _runners() {
    const all = canvas?.tokens?.placeables ?? [];
    const out = all.filter((t) => t.actor);
    const seen = new Set(out.map((t) => t.actor));
    for (const t of all) {
      for (const a of t.actor ? this.occupants(t.actor) : []) {
        if (seen.has(a)) continue;
        seen.add(a);
        out.push({ id: linkKey(t.id, a.id), name: a.name, actor: a, center: t.center, ride: t });
      }
    }
    return out;
  },

  /**
   * What a card open to the table calls someone: for someone aboard a vehicle and concealed from
   * anyone, their vehicle and seat (whoever posts the card); else the name given, or their own.
   */
  _called(actor, name = null) {
    return (actor ? Occupants.alias(actor) : null) ?? name ?? actor?.name ?? "";
  },

  /** The same for a link's target. */
  _calledOf(l) {
    return l.occupant ? this._called(l.actor, l.name) : l.name;
  },

  /** The token an animation is drawn from or to for one of the above. */
  _fxId(runner) {
    return runner?.ride?.id ?? runner?.id ?? null;
  },

  /** The link keys someone answers to: their token's id (the one given, else theirs on the scene), and as an occupant of each vehicle they're aboard. */
  keysOf(actor, token = null) {
    const own = token?.object ?? token ?? tokensOf(actor)[0] ?? null;
    const keys = own?.id && own.actor === actor ? [own.id] : [];
    for (const t of canvas?.tokens?.placeables ?? []) {
      if (t.actor && t.actor !== actor && this.occupants(t.actor).includes(actor)) keys.push(linkKey(t.id, actor.id));
    }
    return keys;
  },

  /**
   * Netrunners in this token's Neuroport that its owner knows about: [{ runner, link, key }]
   * (runner: their token, or the stand-in _runners gives someone with none).
   * @param {Token|null} token - whose Neuroport, by their token
   * @param {string[]} [keys] - the link keys to look under instead (keysOf: someone aboard a vehicle)
   */
  intruders(token, keys = null) {
    const ks = keys ?? (token?.id ? [token.id] : []);
    if (!ks.length) return [];
    return this._runners()
      .flatMap((r) => ks.map((key) => ({ runner: r, link: this.state(r.actor).links[key] ?? null, key })))
      .filter((x) => x.link && x.link.aware && !x.link.ghost);
  },

  /** The token someone acts from: the one given, else theirs on the scene, else the vehicle's they ride in. */
  _token(actor, token) {
    return token?.object ?? token ?? tokensOf(actor)[0] ?? this._rideToken(actor) ?? null;
  },

  _rideToken(actor) {
    return (canvas?.tokens?.placeables ?? []).find((t) => t.actor && t.actor !== actor && this.occupants(t.actor).includes(actor)) ?? null;
  },

  /** A Netrunner's id as the target's Eject finds them: their own token's, else their key as an occupant of the vehicle they act from. */
  _runnerId(actor, me) {
    if (!me) return "";
    return me.actor === actor ? me.id : linkKey(me.id, actor.id);
  },

  _squares(a, b) {
    return a && b ? squaresBetween(a.center, b.center, canvas.grid.size) : 0;
  },

  /* ---------------------------------------- */
  /*  Reach: range and line of sight          */
  /* ---------------------------------------- */

  /** The world's word on range and line of sight: "enforce", "warn" or "off". */
  get rangeMode() {
    const m = String(Settings.get("hackRange") ?? "enforce");
    return RANGE_MODES.includes(m) ? m : "enforce";
  },

  /**
   * How far the Netrunner's deck reaches to a Neuroport or vehicle, in metres (Core Rules ch.10,
   * Range by Connection). Neon At Home's answer when it's on (it knows how the deck is connected);
   * else the same rule from what's here: a Cybersuite installed, the deck's Hardware.
   */
  reach(actor, rig = this.rig(actor)) {
    try {
      const home = game.modules?.get?.(Rules.HOME_ID);
      const port = home?.active ? Number(home.api?.rig?.(actor)?.range?.port) : NaN;
      if (Number.isFinite(port) && port > 0) return port;
    } catch (err) {
      console.warn(`${MODULE_ID} | couldn't read the deck's range`, err);
    }
    const suite = !!Rules.suiteOf(actor?.items ?? []) || [...(actor?.items ?? [])].some((i) => i.type === "cyberware" && i.system?.isInstalled && /cybersuite/i.test(i.name ?? ""));
    return portRangeOf(suite ? "suite" : "hand", rig.hardware);
  },

  /** Metres between two tokens' nearest edges, as the arsenal measures (heights, floors, a chase's range bands). */
  _metres(a, b) {
    const half = (Number(canvas?.grid?.size) || 100) / 2;
    const box = (t) => {
      const w = Number(t.w) || half * 2;
      const h = Number(t.h) || half * 2;
      return { x: t.center.x - w / 2, y: t.center.y - h / 2, w, h };
    };
    const pb = nearPoint(box(b), a.center, half);
    const pa = nearPoint(box(a), pb, half);
    return edgeDistance(Dv.distance(a, b), Compat.measure(a.center, b.center), Compat.measure(pa, nearPoint(box(b), pa, half)));
  },

  /** Does a wall stand between two tokens? To the target's middle, or to its nearest edge. On another floor or in a linked area, the map's walls aren't between them. */
  _walled(a, b) {
    try {
      if (Levels.apart(a, b) || Far.distance(a, b) !== null) return false;
      if (typeof CONFIG?.Canvas?.polygonBackends?.sight?.testCollision !== "function") return false;
      const hit = (to) => !!CONFIG.Canvas.polygonBackends.sight.testCollision(a.center, to, { type: "sight", mode: "any" });
      if (!hit(b.center)) return false;
      const half = (Number(canvas?.grid?.size) || 100) / 2;
      const w = Number(b.w) || half * 2;
      const h = Number(b.h) || half * 2;
      return w <= half * 2 && h <= half * 2 ? true : hit(nearPoint({ x: b.center.x - w / 2, y: b.center.y - h / 2, w, h }, a.center, half));
    } catch {
      return false;
    }
  },

  /**
   * Can the Netrunner's deck reach a token from where they act: { ok, why: "range"|"sight"|null,
   * over, distance, range, same }. Aboard the vehicle itself, or aboard with the target, they're in
   * range and in sight (`same`); with no token to measure from or to, nothing's refused.
   */
  reachTo(actor, me, tt, rig = this.rig(actor)) {
    const range = this.reach(actor, rig);
    if (!me?.center || !tt?.center) return { ok: true, why: null, over: 0, distance: null, range, same: false };
    if (me.id === tt.id) return { ok: true, why: null, over: 0, distance: 0, range, same: true };
    const distance = this._metres(me, tt);
    return { ...reachVerdict({ distance, range, sight: !this._walled(me, tt) }), distance, range, same: false };
  },

  /** A reach as the HUD says it: "12 m / 6 m", and what's wrong with it. */
  _reachText(r) {
    if (!r || r.same || r.distance === null) return "";
    const at = L(`${LANG}.Hack.Hud.Reach`, { distance: metres(r.distance), range: metres(r.range) });
    return r.ok ? at : `${at} · ${L(`${LANG}.Hack.Hud.${r.why === "range" ? "OutOfRange" : "NoSight"}`)}`;
  },

  /**
   * A step that needs the target in range and in sight (Jack In, and sight for a Breach or a
   * quickhack): out of either, a card to the Netrunner saying which and by how much, and no roll.
   * In the "warn" setting the card warns and it goes ahead; the GM can run it anyway.
   * @returns {Promise<boolean>} true when the step goes ahead
   */
  async _reaches(actor, r, names) {
    if (r.ok || this.rangeMode === "off") return true;
    const warn = this.rangeMode === "warn";
    const go = warn || !!game.user?.isGM;
    await this.card(actor, {
      title: L(`${LANG}.Hack.Card.${r.why === "range" ? "OutOfRange" : "NoSight"}`, names),
      lines: [
        r.why === "range" ? L(`${LANG}.Hack.Card.OutOfRangeText`, { distance: metres(r.distance), range: metres(r.range), over: metres(r.over) }) : L(`${LANG}.Hack.Card.NoSightText`, names),
        L(`${LANG}.Hack.Card.${warn ? "ReachWarned" : go ? "ReachGm" : "ReachRefused"}`)
      ],
      tone: "pink",
      secret: true
    });
    return go;
  },

  /** What ends this link now, if anything: { why: "dead"|"cord"|"range"|null, reach }. */
  _ends(actor, me, l, rig = this.rig(actor)) {
    const reach = this.reachTo(actor, me, l.token, rig);
    const off = this.rangeMode === "off";
    const why = linkEnds({ dead: !!l.actor && Conditions.has("dead", l.actor), direct: !off && !!l.link.direct, plugged: !!me && me.id === l.token.id, reach: off ? null : reach });
    return { why, reach };
  },

  /**
   * A link ends on its own (Core Rules ch.10: "You stay connected until ejected, out of range, you
   * leave, or they die"): it's gone, with a card for the Netrunner, and for the table when the
   * target knew they were in. Out of range, or the cord out, is being booted some other way than
   * your own Jack Out: an unsafe Jack Out, and no hacking them again for an hour (as an Eject).
   * A Kirama Entry or Advanced Deck makes it a safe one: no lockout.
   */
  async _drop(actor, me, l, { why, reach }) {
    HackFx.send("jackOut", { runner: me?.id, target: l.token.id, ghosted: !!l.link.ghost });
    const deck = why !== "dead" && Rules.safeExit(this.rig(actor).deck) ? this.rig(actor).deck : null;
    const unsafe = why !== "dead" && !deck;
    await this._write(actor, { [`${PATH}.links.-=${l.id}`]: null, ...(unsafe ? { [`${PATH}.lockouts.${l.id}`]: game.time.worldTime + Rules.LOCKOUT_SECONDS } : {}) });
    this._warned.delete(`${actor.id}:${l.id}`);
    await this.card(actor, {
      title: L(`${LANG}.Hack.Card.Dropped`, { name: esc(actor.name), target: esc(this._calledOf(l)) }),
      lines: [L(`${LANG}.Hack.Card.Dropped${why === "dead" ? "Dead" : why === "cord" ? "Cord" : "Range"}`, { target: esc(this._calledOf(l)), distance: metres(reach?.distance), range: metres(reach?.range), over: metres(reach?.over) }), unsafe ? L(`${LANG}.Hack.Card.DroppedUnsafe`, { target: esc(this._calledOf(l)), minutes: Math.round(Rules.LOCKOUT_SECONDS / 60) }) : null,
        deck ? L(`${LANG}.Hack.Card.SafeExit`, { deck: esc(deck.name) }) : null],
      tone: "pink",
      secret: !l.link.aware || !!l.link.ghost
    });
    return true;
  },

  /** The links a warning has gone out for (the "warn" setting says it once, till they're back in range). */
  _warned: new Set(),

  /**
   * Before a link is used (a Breach, a quickhack): one that has ended is dropped (dead, the cord
   * out, out of range; in the "warn" setting out of range only warns), and one out of sight is
   * refused till sight is back (the book ends no link for that).
   * @returns {Promise<boolean>} true when the step goes ahead
   */
  async _holds(actor, me, l, names, rig) {
    const end = this._ends(actor, me, l, rig);
    if (end.why === "dead" || (end.why && this.rangeMode === "enforce")) return (await this._drop(actor, me, l, end), false);
    // (the "warn" setting: the cord's out, or they're out of range, and it goes ahead)
    if (end.why === "cord") return (await this.card(actor, { title: L(`${LANG}.Hack.Card.OutOfRange`, names), lines: [L(`${LANG}.Hack.Card.DroppedCord`, names), L(`${LANG}.Hack.Card.ReachWarned`)], tone: "pink", secret: true }), true);
    return this._reaches(actor, end.reach, names);
  },

  /**
   * The GM's look at every link on the scene, as tokens move, seats change and people die: the
   * ones that have ended are dropped. In the "warn" setting a link out of range gets its warning
   * once; with the setting off, only the dead end links.
   * @returns {Promise<number>} how many dropped
   */
  async sweep() {
    if (!this.on || !Compat.isActiveGM) return 0;
    const mode = this.rangeMode;
    const seen = new Set();
    let n = 0;
    for (const r of this._runners()) {
      if (seen.has(r.actor)) continue;
      seen.add(r.actor);
      const links = this.links(r.actor);
      if (!links.length) continue;
      const rig = this.rig(r.actor);
      const me = this._token(r.actor, null);
      for (const l of links) {
        const end = this._ends(r.actor, me, l, rig);
        const key = `${r.actor.id}:${l.id}`;
        if (!end.why) this._warned.delete(key);
        else if (end.why === "dead" || mode === "enforce") {
          await this._drop(r.actor, me, l, end);
          n++;
        } else if (!this._warned.has(key)) {
          this._warned.add(key);
          const names = { name: esc(r.actor.name), target: esc(this._calledOf(l)) };
          await this.card(r.actor, {
            title: L(`${LANG}.Hack.Card.OutOfRange`, names),
            lines: [end.why === "cord" ? L(`${LANG}.Hack.Card.DroppedCord`, names) : L(`${LANG}.Hack.Card.OutOfRangeText`, { distance: metres(end.reach.distance), range: metres(end.reach.range), over: metres(end.reach.over) }), L(`${LANG}.Hack.Card.LinkWarned`)],
            tone: "pink",
            secret: true
          });
        }
      }
    }
    return n;
  },

  /* ---------------------------------------- */
  /*  Rolls                                   */
  /* ---------------------------------------- */

  /** A d10 as Cyberpunk RED rolls it: a 10 adds another d10, a 1 takes one away. */
  async d10() {
    return (await this.d10x()).total;
  },

  /** The same, with the dice it showed: { total, faces }. */
  async d10x() {
    const roll = async () => Number((await new Roll("1d10").evaluate()).total) || 0;
    const first = await roll();
    if (first !== 10 && first !== 1) return { total: first, faces: [first] };
    const second = await roll();
    return { total: first === 10 ? first + second : first - second, faces: [first, second] };
  },

  /** Someone's side of a contest, rolled for them and shown: base + 1d10. */
  async contest(actor, title, base, { secret = false } = {}) {
    const d = await this.d10x();
    const total = base + d.total;
    await CPR.showPlain(actor, { title, base, faces: d.faces, total, secret });
    return total;
  },

  /**
   * The Netrunner's Interface Check, through Cyberpunk RED's own roll on their deck (its dialog,
   * modifiers, LUCK and criticals; Cloak for a Ghost) when it's there; else Interface + 1d10.
   * @returns {Promise<number|null>} the total; null when the dialog was closed
   */
  async interfaceCheck(actor, rig, { title, ability = "backdoor", event = null, mods = [], secret = false } = {}) {
    // A RAM Manager's answer to the Check that failed before this one (the card's Hardware line names it too).
    const ram = this._ram(actor);
    if (ram) mods.push({ value: Number(ram.value), source: String(ram.source ?? "") });
    const extra = mods.filter((m) => Number(m?.value));
    const bonus = extra.reduce((n, m) => n + Number(m.value), 0);
    let roll = null;
    try {
      if (rig.deck && rig.role && typeof rig.deck.createRoll === "function") {
        roll = rig.deck.createRoll("interfaceAbility", actor, { interfaceAbility: ability, cyberdeck: rig.deck, netRoleItem: rig.role });
      }
    } catch (err) {
      console.warn(`${MODULE_ID} | Interface roll`, err);
    }
    if (!roll || typeof roll.roll !== "function") return this.contest(actor, title, rig.rank + bonus, { secret });
    roll.rollTitle = title;
    // A Feen-X or a RAM Recoup: half of what the Wound State (and, for the Recoup, Critical Injuries) takes off comes back.
    const relief = Rules.penaltyRelief(Rules.hackGear(actor.items));
    if (relief && Array.isArray(roll.mods)) {
      const { Arsenal } = await import("../arsenal/arsenal.js");
      const back = Rules.halvedBack(roll.mods, relief.kinds, (m) => Arsenal.penaltyKind(actor, m));
      if (back) {
        const mod = { value: back, source: relief.source };
        mods.push(mod);
        extra.push(mod);
      }
    }
    // Deck Hardware that helps this roll, as modifiers in Cyberpunk RED's dialog (or added on after).
    let added = false;
    if (extra.length && typeof roll.addMod === "function") {
      roll.addMod(extra.map((m) => ({ value: Number(m.value), source: String(m.source ?? "") })));
      added = true;
    }
    const ev = event ?? { type: "click", ctrlKey: false, metaKey: false };
    if (typeof roll.handleRollDialog === "function" && !(await roll.handleRollDialog(ev, actor, rig.deck))) return null;
    await roll.roll();
    const luck = Number(roll.luck);
    if (Number.isInteger(luck) && luck > 0) {
      const have = CPR.stat(actor, "luck");
      await actor.update({ "system.stats.luck.value": have - Math.min(luck, have) });
    }
    // The roll itself, in chat: Cyberpunk RED's own card, as a roll from the sheet shows.
    await CPR.showRoll(actor, roll, { item: rig.deck, secret });
    return (Number(roll.resultTotal) || 0) + (added ? 0 : extra.reduce((n, m) => n + Number(m.value), 0));
  },

  /** The fight's clock as the Netrunner stands in it: { combat, round, turn, myTurn }. */
  _clock(actor) {
    const c = game.combat?.started ? game.combat : null;
    if (!c) return { combat: null, round: 0, turn: 0, myTurn: null };
    const mine = (c.turns ?? []).findIndex((t) => (t.actor?.id ?? t.actorId) === actor?.id);
    return { combat: c.id, round: Number(c.round) || 0, turn: Number(c.turn) || 0, myTurn: mine >= 0 ? mine : null };
  },

  /** The bonus a RAM Manager holds for this Netrunner's next Interface Check: { value, source }, or null. */
  _ram(actor) {
    const ram = actor?.flags?.[MODULE_ID]?.[HACK_FLAG]?.ram;
    return Rules.ramLive(ram, this._clock(actor)) && Rules.hackGear(actor.items).manager ? ram : null;
  },

  /**
   * An Interface Check came out: one that succeeds uses up a waiting RAM bonus; one that fails
   * sets it for the next (a RAM Manager after a quickhack or a Breach, with a RAM Reallocator after
   * any), and the chrome then rests 20 Rounds.
   * @param {"quickhack"|"breach"|"other"} what
   * @returns {Promise<{ value, source }|null>} the bonus this failure left, if any
   */
  async _ramAfter(actor, ok, what = "other") {
    const gear = Rules.hackGear(actor?.items);
    if (!gear.manager) return null;
    const st = actor.flags?.[MODULE_ID]?.[HACK_FLAG] ?? {};
    if (ok) {
      if (st.ram) await this._write(actor, { [`${PATH}.-=ram`]: null });
      return null;
    }
    if (Rules.ramLive(st.ram, this._clock(actor))) return null;
    const boost = Rules.ramBoost(gear, what);
    const now = this.now();
    if (!boost || Rules.cooldownLeft(st.ramCool, now) > 0) return null;
    await this._write(actor, { [`${PATH}.ram`]: { ...boost, combat: now.combat, round: now.round }, [`${PATH}.ramCool`]: Rules.startCooldown(Rules.RAM_COOLDOWN, now) });
    return boost;
  },

  /** A card's line for the bonus a failed Check left. */
  _ramLine(boost) {
    return boost ? L(`${LANG}.Hack.Card.Ram`, { item: esc(boost.source), n: boost.value }) : null;
  },

  /** Who's at the wheel of a vehicle, or null: parked, or everyone aboard is in another seat. */
  driver(vehicle) {
    return Vehicles.driver(vehicle);
  },

  /** Everyone aboard a vehicle, the first seat first. */
  occupants(vehicle) {
    return Vehicles.crew(vehicle).map((p) => p.actor);
  },

  /** What an Interface roll is against, for a Cybersuite's perk: a vehicle, a drone, a security device's body, or a person. */
  _targetKind(actor) {
    if (Vehicles.isVehicle(actor)) return "vehicle";
    if (actor?.flags?.[MODULE_ID]?.securityDevice) return "device";
    return Rules.isDrone(actor) ? "drone" : "person";
  },

  /** A vehicle as the Needs of a vehicle quickhack see it. */
  _vehicle(actor) {
    const items = [...(actor?.items ?? [])];
    return {
      kind: Rules.vehicleKind(Vehicles.seats(actor), Vehicles.kind(actor)),
      text: [...items.filter((i) => i.type === "itemUpgrade" || i.type === "cyberware" || i.type === "gear").map((i) => i.name ?? ""), String(actor?.system?.information?.description ?? "").replace(/<[^>]+>/g, " ")].join(" ").trim(),
      weapons: items.filter((i) => i.type === "weapon").length,
      driver: !!this.driver(actor),
      // on the wire: driving by Personal Link, or piloting a powered suit (always plugged in)
      linked: !!this.driver(actor) && (Conditions.has(LINK_DRIVE, this.driver(actor)) || isSuit(actor))
    };
  },

  /** Damage dice, each its own roll; a Byteforce's built-in quickhacks roll the lowest again. */
  async _damage(formula, { reroll = false } = {}) {
    return Rules.rollDice(formula, async (sides) => Number((await new Roll(`1d${sides}`).evaluate()).total) || 0, { rerollLowest: reroll });
  },

  /** A line for the card: what the deck's Hardware added. */
  _modLine(mods) {
    return mods.length ? L(`${LANG}.Hack.Card.Hardware`, { list: mods.map((m) => `${esc(m.source)} +${m.value}`).join(", ") }) : null;
  },

  /** Damage to the Netrunner themself (Counter-ICE Feedback, an overclocked deck). */
  async _hurtSelf(actor, amount) {
    if (!(amount > 0)) return 0;
    return actor.isOwner ? CPR.damageHP(actor, amount, { reason: "quickhack" }) : Socket.request("hackDamage", { actor: actor.uuid, amount });
  },

  /** Ask the GM's client to move the Awareness Ladder. */
  async _ladder(dir, { wipe = false } = {}) {
    try {
      return await Socket.request("hackLadder", { dir, wipe });
    } catch (err) {
      console.warn(`${MODULE_ID} | the Ladder`, err);
      return null;
    }
  },

  /** Who else stands close enough to the target for a quickhack to jump to: no Self-ICE, not the Netrunner. */
  nearby(target, me) {
    const g = canvas?.scene?.grid ?? {};
    const metres = Number(g.distance) || 2;
    const reach = Rules.SPREAD_METRES / metres;
    return (canvas?.tokens?.placeables ?? []).filter((t) => t.actor && t.id !== target.id && t.id !== me?.id
      && this._squares(target, t) <= reach && !Rules.passwalls(t.actor.items) && !Rules.hasDefender(t.actor.items));
  },

  /** Pick up to `max` of them (a dialog; tests replace it). */
  async pickOthers(candidates, max, title) {
    if (!candidates.length || !max) return [];
    const content = `<div class="ncm-levels"><p class="hint">${L(`${LANG}.Hack.Spread.Hint`, { n: max })}</p>${candidates.map((t) => `<p><label class="checkbox"><input type="checkbox" name="who" value="${t.id}"> ${esc(t.name)}</label></p>`).join("")}</div>`;
    const ids = await Compat.DialogV2.prompt({
      window: { title },
      content,
      ok: { label: L(`${LANG}.Hack.Spread.Ok`), callback: (event, button) => [...button.form.querySelectorAll("input[name=who]:checked")].map((i) => i.value) },
      rejectClose: false
    });
    return candidates.filter((t) => (ids ?? []).includes(t.id)).slice(0, max);
  },

  /** The WILL a target resists a Netrunner with: 2 at least on the sheet, less whatever lowers it. */
  will(target) {
    const now = CPR.stat(target, "will");
    const sheet = Number(target?._source?.system?.stats?.will?.value ?? now) || 0;
    // (mode 2 adds; any other kind of change gives the STAT its number)
    const set = [...(target?.appliedEffects ?? [])].some((e) => (e.changes ?? []).some((c) => c.key === "system.stats.will.value" && Number(c.mode) !== 2));
    return Rules.resistWill(sheet, now, set);
  },

  /** What a target rolls against a Jack In or a rattled port: WILL + 1d10; a Netrunner against a Ghost, Interface + 1d10. */
  async resist(target, { ghost = false } = {}) {
    const rank = this.rig(target).rank;
    const base = ghost && rank ? rank : this.will(target);
    // A Polska Watchdog notices Ghosts.
    const dog = ghost ? Rules.watchdog(target.items) : 0;
    const netrunner = ghost && !!rank;
    const total = await this.contest(target, L(`${LANG}.Hack.Roll.${netrunner ? "ResistInterface" : "ResistWill"}`), base + dog, { secret: ghost });
    return { total, netrunner, watchdog: dog };
  },

  /* ---------------------------------------- */
  /*  Cards                                   */
  /* ---------------------------------------- */

  /** A card for a step. Ghosted and unnoticed: only the GM and the Netrunner's players get it. */
  card(actor, { title, lines = [], tone = "cyan", secret = false, buttons = [], img = ICON }) {
    return Cards.post({
      actor,
      kicker: L(`${LANG}.Hack.Kicker`),
      title,
      img,
      tone,
      body: lines.filter(Boolean).map((l) => `<p>${l}</p>`).join(""),
      buttons,
      whisper: secret ? Cards.owners(actor) : null,
      flags: { hack: true }
    });
  },

  /** A vehicle's way to throw Netrunners out: whoever's driving (or the GM) reboots it. */
  _rebootButton(vehicleToken, driver) {
    return { action: "hack-reboot", label: L(`${LANG}.Hack.Card.RebootButton`), icon: "fa-solid fa-power-off", owner: true, data: { actor: driver?.uuid ?? vehicleToken.actor?.uuid ?? "", vehicle: vehicleToken.id } };
  },

  _ejectButton(runnerToken, target) {
    return { action: "hack-eject", label: L(`${LANG}.Hack.Card.EjectButton`), icon: "fa-solid fa-user-slash", owner: true, data: { actor: target.uuid, runner: typeof runnerToken === "string" ? runnerToken : runnerToken?.id ?? "" } };
  },

  /* ---------------------------------------- */
  /*  The steps                               */
  /* ---------------------------------------- */

  /** The one token the user targets, as the Neuroport to act on. */
  _targeted() {
    const targets = [...(game.user.targets ?? [])];
    return targets.length === 1 ? targets[0] : null;
  },

  /**
   * Whose Neuroport (or which vehicle) to act on: { token, actor, name, key, occupant }. The token
   * given (a macro's), someone aboard it when `occupant` names them, else what the user means
   * (Occupants.meant: the one token they target, or the occupant they picked on a vehicle's token).
   */
  _aim(target = null, occupant = null) {
    const token = target?.object ?? target ?? null;
    if (token && occupant) return Occupants.as(token, occupant);
    if (token) return token.actor ? { token, actor: token.actor, name: token.name, key: token.id, occupant: false } : null;
    return Occupants.meant();
  },

  _fail(key, data) {
    ui.notifications?.warn(L(`${LANG}.Hack.Error.${key}`, data));
    return null;
  },

  /**
   * Jack In (or Ghost Jack In) to the targeted token.
   * @returns {Promise<object|null>} { won, aware, ghosted, walls } or null when it didn't happen
   */
  async jackIn(actor, { token = null, ghost = false, event = null, target = null, occupant = null } = {}) {
    const rig = this.rig(actor);
    if (!rig.deck) return this._fail("NoDeck", { name: esc(actor.name) });
    const aim = this._aim(target, occupant);
    const victim = aim?.actor;
    if (!victim) return this._fail("NoTarget");
    // The token it's measured and drawn to: theirs, or the vehicle's they ride in.
    const tt = aim.token;
    const linkId = aim.key;
    const me = this._token(actor, token);
    // (a Netrunner aboard a vehicle acts from its token: that's not themself)
    if (victim === actor || (!aim.occupant && me?.actor === actor && tt.id === me.id)) return this._fail("Self");
    const st = this.state(actor);
    if (st.links[linkId]) return this._fail("AlreadyIn", { target: esc(aim.name) });
    const now = this.now();
    const locked = Number(st.lockouts[linkId]) || 0;
    if (locked > now.time) return this._fail("LockedOut", { target: esc(aim.name), minutes: Math.ceil((locked - now.time) / 60) });
    // (the cards are the table's to read: someone aboard and concealed goes by their vehicle and seat)
    const names = { name: esc(actor.name), target: esc(aim.occupant ? this._called(victim, aim.name) : aim.name) };
    // In range and in sight, at the moment of the Jack In: else no roll, and no NET Action spent.
    const reach = this.reachTo(actor, me, tt, rig);
    if (!(await this._reaches(actor, reach, names))) return null;
    // A vehicle's NewDash: none, and there's nothing to jack in to; a driver on the Personal Link is in the way.
    if (Vehicles.isVehicle(victim) && (await this._dashRefuses(actor, tt, names))) return null;

    // The basic firewall: Interface 1-2 has to beat DV6 first; failing doesn't alert them.
    const fw = Rules.firewallDv(rig.rank);
    if (fw !== null) {
      const total = await this.interfaceCheck(actor, rig, { title: L(`${LANG}.Hack.Roll.Firewall`), event, secret: true });
      if (total === null) return null;
      const left = await this._ramAfter(actor, total > fw);
      if (!(total > fw)) {
        await this.card(actor, { title: L(`${LANG}.Hack.Card.Firewall`, names), lines: [L(`${LANG}.Hack.Card.VsDv`, { total, dv: fw }), L(`${LANG}.Hack.Card.FirewallHint`), this._ramLine(left)], tone: "pink", secret: true });
        return null;
      }
    }

    // A vehicle: against whoever's driving; parked, there's no one to notice and no roll.
    const vehicle = Vehicles.isVehicle(victim);
    const driver = vehicle ? this.driver(victim) : victim;
    const suite = Rules.suiteOf(actor.items);
    const jackMods = [...(ghost ? Rules.rollMods("ghost", rig.hardware) : []), ...Rules.suiteMods(suite, { step: "jackIn", target: this._targetKind(victim) })];
    let attack = null;
    let defense = { total: null, netrunner: false, watchdog: 0 };
    let out = { won: true, aware: false, ghosted: !!ghost };
    if (driver) {
      attack = await this.interfaceCheck(actor, rig, { title: L(`${LANG}.Hack.Roll.${ghost ? "Ghost" : "JackIn"}`), ability: ghost ? "cloak" : "backdoor", event, mods: jackMods, secret: !!ghost });
      if (attack === null) return null;
      defense = await this.resist(driver, { ghost });
      out = Rules.jackIn({ attack, defense: defense.total, ghost });
    }
    const ramLeft = driver ? await this._ramAfter(actor, out.won) : null;
    const walls = vehicle ? Rules.driveIce(victim.items) : Rules.passwalls(victim.items);
    const link = { scene: canvas?.scene?.id ?? null, name: aim.name, ghost: out.ghosted, aware: out.aware, walls, total: walls, at: null, vehicle, hacked: false, ...(aim.occupant ? { occupant: victim.uuid } : {}), ...(reach.same ? { direct: true } : {}) };
    await this._write(actor, { [`${PATH}.links.${linkId}`]: link });

    const key = ghost ? (out.ghosted ? "Ghosted" : "GhostFail") : out.won ? "JackedIn" : "JackedInKnown";
    // A failed Ghost Jack In: their group climbs a step. Counter-ICE Feedback bites whoever loses the Jack In.
    const climbed = ghost && !out.ghosted ? await this._ladder(1) : null;
    const bite = !out.won && !vehicle ? Rules.feedback(victim.items) : null;
    const bitten = bite ? Number((await new Roll("1d6").evaluate()).total) || 0 : 0;
    await this.card(actor, {
      title: L(`${LANG}.Hack.Card.${key}`, names),
      lines: [
        driver ? L(`${LANG}.Hack.Card.${defense.netrunner ? "VsInterface" : "VsWill"}`, { attack, defense: defense.total }) : L(`${LANG}.Hack.Card.${Vehicles.crew(victim).length ? "NoWheel" : "Parked"}`),
        vehicle && driver ? L(`${LANG}.Hack.Card.Driver`, { name: esc(this._called(driver)) }) : null,
        defense.watchdog ? L(`${LANG}.Hack.Card.Watchdog`, { n: defense.watchdog }) : null,
        L(`${LANG}.Hack.Card.Cost`, { n: ghost ? 2 : 1 }),
        walls ? L(`${LANG}.Hack.Card.Walls`, { n: walls, dv: Rules.breachDv(walls) }) : L(`${LANG}.Hack.Card.NoWalls`),
        aim.occupant ? L(`${LANG}.Occupants.Card.Aboard`, { ride: esc(tt.name), seat: esc(aim.seat ?? "") }) : null,
        this._modLine(jackMods),
        ghost && !out.ghosted ? (climbed && climbed.after !== climbed.before ? L(`${LANG}.Hack.Card.LadderUp`, { level: L(`${LANG}.Ladder.${climbed.after}`) }) : L(`${LANG}.Hack.Card.LadderStep`)) : null,
        bite ? L(`${LANG}.Hack.Card.Feedback`, { item: esc(bite), amount: bitten }) : null,
        this._ramLine(ramLeft)
      ],
      tone: out.aware ? "red" : "cyan",
      secret: out.ghosted,
      buttons: out.aware ? [vehicle ? this._rebootButton(tt, driver) : this._ejectButton(this._runnerId(actor, me), victim)] : []
    });
    HackFx.send("jackIn", { runner: me?.id, target: tt.id, aware: out.aware, ghosted: out.ghosted });
    if (bitten) await this._hurtSelf(actor, bitten);
    return { ...out, walls };
  },

  /** Is the Netrunner plugged into a vehicle itself? Aboard it, they can be (nothing else says who's plugged in where). */
  plugged(actor, vehicle) {
    return !!actor && this.occupants(vehicle).includes(actor);
  },

  /** How a vehicle's NewDash meets this Netrunner's Jack In: { why: "noDash" | "driver" | null, driver }. */
  dashBlock(actor, vehicle) {
    const driver = this.driver(vehicle);
    const linked = !!driver && Conditions.has(LINK_DRIVE, driver);
    // (their link to the driver: by the driver's own token, or as the vehicle's occupant)
    const driverLink = linked ? this.links(actor).find((l) => l.actor === driver)?.link ?? null : null;
    return { why: jackInBlock({ dash: hasNewDash(vehicle), linked, plugged: this.plugged(actor, vehicle), driverLink }), driver };
  },

  /** The card for a Jack In a NewDash (or the lack of one) turns away, with no roll. True when it did. */
  async _dashRefuses(actor, tt, names) {
    const { why, driver } = this.dashBlock(actor, tt.actor);
    if (!why) return false;
    if (why === "noDash") await this._noDash(actor, names);
    else {
      const who = { ...names, driver: esc(driver ? this._called(driver) : "") };
      await this.card(actor, { title: L(`${LANG}.Hack.Card.ViaDriver`, who), lines: [L(`${LANG}.Hack.Card.ViaDriverText`, who), L(`${LANG}.Hack.Card.ViaDriverPlug`, who)], tone: "pink", secret: true });
    }
    return true;
  },

  /** No NewDash: no architecture to be in, so nothing runs on it. */
  _noDash(actor, names) {
    return this.card(actor, { title: L(`${LANG}.Hack.Card.NoDash`, names), lines: [L(`${LANG}.Hack.Card.NoDashText`, names)], tone: "pink", secret: true });
  },

  /** The link to act on: the one named, the only one, or the one whose token is targeted. */
  _link(actor, targetId = null) {
    const links = this.links(actor);
    if (!links.length) return this._fail("NoLink");
    const hit = targetId ? links.find((l) => l.id === targetId) : links.length === 1 ? links[0] : links.find((l) => l.id === this._aim()?.key);
    return hit ?? this._fail("PickLink");
  },

  /** A target finds out (a loud hack, a broken Ghost): the link says so and the alert plays. */
  async _reveal(actor, me, l) {
    await this._write(actor, { [`${PATH}.links.${l.id}.ghost`]: false, [`${PATH}.links.${l.id}.aware`]: true });
    HackFx.send("detect", { runner: me?.id, target: l.token.id, trace: true });
  },

  /** A rattled port while Ghosted: the target's roll against the Netrunner's Interface + Cloak. */
  async _rattle(actor, rig, victim, event) {
    const runner = await this.interfaceCheck(actor, rig, { title: L(`${LANG}.Hack.Roll.StayGhosted`), ability: "cloak", event, mods: Rules.rollMods("ghost", rig.hardware), secret: true });
    const target = await this.resist(victim, { ghost: true });
    const total = runner ?? rig.rank;
    const holds = Rules.ghostHolds({ runner: total, target: target.total });
    if (runner !== null) await this._ramAfter(actor, holds);
    return { runner: total, target: target.total, holds };
  },

  /** Breach one Passwall on a Neuroport you're in. */
  async breach(actor, targetId = null, { token = null, event = null } = {}) {
    const rig = this.rig(actor);
    const l = this._link(actor, targetId);
    if (!l) return null;
    const names = { name: esc(actor.name), target: esc(this._calledOf(l)) };
    if (!(l.link.walls > 0)) return this._fail("NoWalls", { ...names, target: esc(l.name) });
    const me = this._token(actor, token);
    // A link that has ended drops here; out of sight, no roll.
    if (!(await this._holds(actor, me, l, names, rig))) return null;
    const vehicle = !!l.link.vehicle;
    if (vehicle && !hasNewDash(l.actor)) return (await this._noDash(actor, names), null);
    const ice = vehicle ? Rules.vehicleIce(l.actor.items) : null;
    const dv = Rules.breachDv(l.link.total ?? l.link.walls) + (ice?.breachDv ?? 0);
    const mods = [...(vehicle ? Rules.driveLink(rig.hardware) : []), ...Rules.suiteMods(Rules.suiteOf(actor.items), { step: "breach", target: this._targetKind(l.actor) })];
    const total = await this.interfaceCheck(actor, rig, { title: L(`${LANG}.Hack.Roll.Breach`), event, mods });
    if (total === null) return null;
    const { down } = Rules.breach({ total, dv });
    const ghosted = !!l.link.ghost;
    const lines = [L(`${LANG}.Hack.Card.VsDv`, { total, dv }), this._modLine(mods), this._ramLine(await this._ramAfter(actor, down, "breach"))];
    let broken = false;
    if (down) {
      // (the link read above is the actor's own data: the write changes it under us)
      const left = l.link.walls - 1;
      await this._write(actor, { [`${PATH}.links.${l.id}.walls`]: left });
      lines.push(L(`${LANG}.Hack.Card.WallsLeft`, { n: left }));
    }
    const bite = !down && !vehicle ? Rules.feedback(l.actor.items) : null;
    let bitten = bite ? Number((await new Roll("1d6").evaluate()).total) || 0 : 0;
    if (bite) lines.push(L(`${LANG}.Hack.Card.Feedback`, { item: esc(bite), amount: bitten }));
    // Vehicle ICE bites a failed Breach.
    let thrown = false;
    if (!down && ice) {
      if (ice.bite) {
        bitten = Number((await new Roll(ice.bite).evaluate()).total) || 0;
        lines.push(L(`${LANG}.Hack.Card.IceBite`, { amount: bitten }));
      }
      if (ice.stun) lines.push(L(`${LANG}.Hack.Card.IceStun`));
      if (ice.trace) lines.push(L(`${LANG}.Hack.Card.IceTrace`));
      const barrier = ice.disconnect ? Rules.holdsOn(rig.hardware) : null;
      if (barrier) lines.push(L(`${LANG}.Hack.Card.Barrier`, { name: names.name, item: esc(barrier) }));
      else if (ice.disconnect) {
        thrown = true;
        lines.push(L(`${LANG}.Hack.Card.IceDisconnect`));
      }
    }
    if (!down && ghosted) {
      const r = await this._rattle(actor, rig, l.actor, event);
      broken = !r.holds;
      lines.push(L(`${LANG}.Hack.Card.Rattle`, { target: r.target, runner: r.runner }), L(`${LANG}.Hack.Card.${broken ? "GhostBroken" : "GhostHolds"}`));
    }
    HackFx.send("breach", { runner: me?.id, target: l.token.id, down, ghosted });
    await this.card(actor, {
      title: L(`${LANG}.Hack.Card.${down ? "Breached" : "IceHolds"}`, names),
      lines,
      tone: down ? "cyan" : "pink",
      secret: ghosted && !broken,
      buttons: broken ? [this._ejectButton(this._runnerId(actor, me), l.actor)] : []
    });
    if (bitten) await this._hurtSelf(actor, bitten);
    if (thrown) {
      await this._write(actor, { [`${PATH}.links.-=${l.id}`]: null });
      return { down, broken, thrown };
    }
    if (broken) {
      await Hack.wait(arrival(this._squares(me, l.token), HackFx.jb2a) + 400);
      await this._reveal(actor, me, l);
    }
    return { down, broken };
  },

  /** Run a slotted quickhack on a Neuroport you're in. */
  async quickhack(actor, itemId, targetId = null, { token = null, event = null } = {}) {
    const rig = this.rig(actor);
    const q = rig.hacks.find((h) => h.id === itemId);
    if (!q) return this._fail("NotSlotted");
    const l = this._link(actor, targetId);
    if (!l) return null;
    // What lands on someone else's goes through the GM: with none on, say so before the Cooldown and the roll are spent.
    if (!l.actor?.isOwner && !Socket.ready()) return null;
    // (`names` is for this user's own warnings; `said`, further down, for the cards the table reads)
    const names = { name: esc(actor.name), target: esc(l.name), hack: esc(q.name) };
    const now = this.now();
    const left = Rules.cooldownLeft(this.state(actor).cooldowns[q.id], now);
    if (left === Infinity) return this._fail("Burned", names);
    if (left > 0) return this._fail(now.combat ? "Cooldown" : "CooldownTime", { ...names, n: now.combat ? left : Math.ceil(left / 60) });
    if (l.link.walls > 0) return this._fail("WallsUp", { ...names, n: l.link.walls });
    if (Rules.hackedThisTurn(l.link, now)) return this._fail("ThisTurn", names);
    // Q-KRASH on your own deck: no quickhacks till it clears.
    if (Conditions.has("qhQKrash", actor)) return this._fail("Krashed", names);
    // Whistle only moves someone who doesn't know you're there.
    if (q.key === "whistle" && l.link.aware) return this._fail("WhistleKnown", names);
    // Vehicle quickhacks run on vehicles, the rest on Neuroports.
    const vehicle = !!l.link.vehicle;
    if (q.vehicle !== vehicle) return this._fail(vehicle ? "NeedsVehicleHack" : "NeedsVehicle", names);
    const said = { ...names, target: esc(this._calledOf(l)) };
    const me = this._token(actor, token);
    // A link that has ended drops here; out of sight, no roll and no Cooldown.
    if (!(await this._holds(actor, me, l, said, rig))) return null;
    if (vehicle && !hasNewDash(l.actor)) return (await this._noDash(actor, said), null);

    const victim = l.actor;
    // What it Needs and the target plainly lacks: it fails before it starts, with no Cooldown. The GM can run it anyway.
    const has = q.needs ? (vehicle ? Rules.vehicleNeed(q.key, this._vehicle(victim)) : Rules.meetsNeed(q.key, victim.items)) : null;
    if (has === false) {
      ui.notifications?.warn(L(`${LANG}.Hack.Error.NeedsMissing`, { ...names, needs: esc(q.needs) }));
      if (!game.user?.isGM) return null;
    }
    const drone = !vehicle && Rules.isDrone(victim);
    const reroll = Rules.suiteOf(actor.items)?.key === "byteforce" && Rules.BYTEFORCE_BUILT_IN.includes(q.key);
    // Who finds out: the target, or whoever's driving it.
    const mind = vehicle ? this.driver(victim) : victim;
    const suite = Rules.suiteOf(actor.items);
    const ghosted = !!l.link.ghost;
    const wasAware = !!l.link.aware;
    const mods = [
      ...Rules.rollMods(q.key, rig.hardware),
      ...(vehicle ? Rules.driveLink(rig.hardware) : []),
      ...Rules.suiteMods(suite, { step: "quickhack", target: this._targetKind(victim), netrunner: !!mind && !!this.rig(mind).rank, first: !l.link.hacked, unseen: ghosted && !wasAware })
    ];
    const total = await this.interfaceCheck(actor, rig, { title: q.name, event, mods, secret: ghosted });
    if (total === null) return null;
    // A Partition Wall on the target makes quickhacks that need their chrome harder.
    const wall = Rules.dvBonus(q.key, victim.items);
    const dv = q.dv + wall;
    const out = Rules.quickhack({ total, dv, quiet: q.quiet, ghosted, targetNetrunner: !!mind && !!this.rig(mind).rank });

    // The Cooldown runs hit or miss, and that's this target's quickhack for the Turn.
    await this._write(actor, {
      [`${PATH}.cooldowns.${q.id}`]: Rules.startCooldown(Rules.cooled(q.cooldown, rig.heatSink), now),
      [`${PATH}.links.${l.id}.at`]: now.combat ? { combat: now.combat, round: now.round, turn: now.turn } : null,
      [`${PATH}.links.${l.id}.hacked`]: true
    });

    const lines = [L(`${LANG}.Hack.Card.VsDv`, { total, dv }), this._modLine(mods), wall ? L(`${LANG}.Hack.Card.Partition`, { n: wall }) : null, this._ramLine(await this._ramAfter(actor, out.hit, "quickhack"))];
    // The Netrunner's own chrome: a Bioconductor (and a COX-2 in it) changes what Synapse Burnout and Overheat do.
    const gear = Rules.hackGear(actor.items);
    const critOn = q.key === "synapseburnout" ? Rules.burnoutCrit(gear) : null;
    const burnAtStart = q.key === "overheat" && !!gear.bioconductor;
    let broken = out.ghostBroken;
    // Deck Hardware on the target that stops it (Override Lock, Heat Diffuser): it lands, and does nothing.
    const shield = out.hit ? Rules.shieldAgainst(q.key, victim.items) : null;
    // Short Circuit on a drone is damage, not a condition.
    const fried = drone && q.key === "shortcircuit";
    // Overheat on a body with an Integrated Netstation only sets it Mildly On Fire.
    const conditionId = q.key === "overheat" && !vehicle ? Rules.overheatOn(victim.items) : q.condition;
    const condition = out.hit && conditionId && !shield && !fried ? Registry.get(conditionId) : null;
    const dice = [];
    let formula = null;
    let soak = 0;
    let crashed = [];
    let others = [];
    let burn = 0;
    let wiped = null;
    let thrown = false;
    const buttons = [];
    const secrets = [];
    // A Zetatech Byteforce runs hot: a quickhack that only just lands fries the Netrunner.
    if (Rules.fries(suite, total, dv)) {
      const rolled = Number((await new Roll("1d6").evaluate()).total) || 0;
      burn += rolled;
      lines.push(L(`${LANG}.Hack.Card.Fried`, { suite: esc(suite.name), amount: rolled }));
    }
    // Vehicle ICE: a Counterhack Protocol fights every quickhack; Gridlock ICE punishes one that misses.
    const ice = vehicle ? Rules.vehicleIce(victim.items) : null;
    if (ice?.counterhack) {
      const theirs = await this.contest(victim, L(`${LANG}.Hack.Roll.Counterhack`), Rules.COUNTERHACK_INTERFACE, { secret: ghosted });
      const mine = await this.contest(actor, L(`${LANG}.Hack.Roll.CounterhackHold`), rig.rank, { secret: ghosted });
      thrown = theirs > mine;
      lines.push(L(`${LANG}.Hack.Card.Counterhack`, { theirs, mine }), thrown ? L(`${LANG}.Hack.Card.CounterhackOut`) : null);
    }
    if (ice?.gridlock && !out.hit && !thrown) {
      const gdv = (Rules.breachDv(l.link.total || 1) ?? 6) + ice.breachDv;
      const again = await this.contest(actor, L(`${LANG}.Hack.Roll.Gridlock`), rig.rank, { secret: ghosted });
      thrown = !(again > gdv);
      lines.push(L(`${LANG}.Hack.Card.Gridlock`, { total: again, dv: gdv }), thrown ? L(`${LANG}.Hack.Card.IceDisconnect`) : null);
    }
    if (out.hit) {
      if (shield) lines.push(L(`${LANG}.Hack.Card.Shielded`, { target: said.target, item: esc(shield) }));
      if (condition) lines.push(L(`${LANG}.Hack.Card.Gains`, { target: said.target, condition: esc(condition.name) }));
      if (condition && burnAtStart) lines.push(L(`${LANG}.Hack.Card.BurnAtStart`, { item: esc(gear.bioconductor) }));
      if (q.damage) {
        const hot = rig.overclock && Rules.OVERCLOCKED.includes(q.key);
        dice.push(q.damage, ...(hot ? ["1d6"] : []));
        soak = Rules.hasDefender(victim.items) ? Rules.DEFENDER_SOAK : 0;
        if (hot) burn = 1;
        if (soak) lines.push(L(`${LANG}.Hack.Card.Defender`, { n: soak }));
      }
      if (q.key === "speedwarecrash") {
        // Speedware that was running stops, and the crash hurts.
        crashed = Registry.all().filter((c) => c.category === "chrome" && c.chrome?.kind !== "berserk" && Conditions.has(c.id, victim));
        if (crashed.length) {
          dice.push("1d6");
          lines.push(L(`${LANG}.Hack.Card.Crash`, { chrome: esc(crashed.map((c) => c.name).join(", ")) }));
        }
      }
      // An overclocked Overheat: 1d6 as it lands, on top of the fire.
      if (q.key === "overheat" && rig.overclock && !shield) {
        dice.push("1d6");
        burn = 1;
      }
      if (fried && !shield) {
        dice.push(Rules.DRONE_SHORT);
        lines.push(L(`${LANG}.Hack.Card.DroneShort`, { formula: Rules.DRONE_SHORT }));
      }
      // The damage is the Netrunner's to roll, from the card.
      formula = Rules.sumDice(dice);
      if (formula) lines.push(L(`${LANG}.Hack.Card.Damage`, { formula }), reroll ? L(`${LANG}.Hack.Card.RerollDue`) : null);
      if (formula && critOn) lines.push(L(`${LANG}.Hack.Card.${critOn.length > 1 ? "BurnoutCritCox" : "BurnoutCrit"}`, { item: esc(gear.cox2 ?? gear.bioconductor) }));
      if (burn && rig.overclock && Rules.OVERCLOCKED.includes(q.key)) lines.push(L(`${LANG}.Hack.Card.Overclock`));
      // Neuro-Spike: the linked driver resists, or it's 3d6 to them.
      if (q.key === "neurospike") {
        if (mind) {
          lines.push(L(`${LANG}.Hack.Card.Spike`, { name: esc(this._called(mind)), dv: Rules.NEURO_SPIKE.dv }));
          buttons.push({ action: "hack-spike", label: L(`${LANG}.Hack.Card.SpikeButton`, { dv: Rules.NEURO_SPIKE.dv }), icon: "fa-solid fa-brain", owner: true, data: { actor: mind.uuid } });
        } else lines.push(L(`${LANG}.Hack.Card.NoDriver`));
      }
      // Memory Wipe: a group that's Suspicious or Searching calms a step.
      if (q.key === "memorywipe") {
        wiped = await this._ladder(-1, { wipe: true });
        if (wiped) lines.push(wiped.after !== wiped.before ? L(`${LANG}.Hack.Card.Wiped`, { level: L(`${LANG}.Ladder.${wiped.after}`) }) : L(`${LANG}.Hack.Card.WipeNothing`, { level: L(`${LANG}.Ladder.${wiped.before}`) }));
      }
      // Contagion (and anything through a Spreader) jumps to others close to the target.
      const reach = shield || vehicle ? 0 : Rules.spread(q.key, rig.hardware);
      if (reach && (condition || formula)) {
        others = await this.pickOthers(this.nearby(l.token, me), reach, L(`${LANG}.Hack.Spread.Title`, { hack: q.name }));
        if (others.length) lines.push(L(`${LANG}.Hack.Card.Spread`, { list: others.map((t) => esc(t.name)).join(", ") }));
      }
      const trace = Rules.traceBack(victim.items);
      if (trace && (out.aware || broken)) lines.push(L(`${LANG}.Hack.Card.TraceBack`, { item: esc(trace), target: said.target }));
      if (q.key === "cyberpsychosis" && condition) lines.push(L(`${LANG}.Hack.Card.PsychosisAfter`));
      if (q.key === "scannerz") secrets.push(...this._scan(victim));
      if (q.key === "poisonpointers") {
        const theirs = this.rig(victim);
        const programs = theirs.deck ? (theirs.deck.system?.installedItems?.list ?? []).map((id) => victim.items.get(id)).filter((i) => i?.type === "program") : [];
        const pick = programs.length ? programs[Math.floor(Math.random() * programs.length)] : null;
        lines.push(pick ? L(`${LANG}.Hack.Card.Poisoned`, { program: esc(pick.name) }) : L(`${LANG}.Hack.Card.NothingToPoison`));
      }
      // What it does, in the quickhack's own words, when no condition says it.
      if (!shield && !condition) lines.push(q.effect ? esc(q.effect) : q.damage ? null : L(`${LANG}.Hack.Card.ByHand`));
      if (out.noticeRoll) {
        const r = await this._rattle(actor, rig, mind, event);
        broken = !r.holds;
        lines.push(L(`${LANG}.Hack.Card.Rattle`, { target: r.target, runner: r.runner }), L(`${LANG}.Hack.Card.${broken ? "GhostBroken" : "GhostHolds"}`));
      } else if (ghosted) lines.push(L(`${LANG}.Hack.Card.${out.ghostBroken ? "GhostBroken" : "QuietGlitch"}`));
    }
    if (q.needs) {
      lines.push(L(`${LANG}.Hack.Card.${has === false ? "NeedsMissing" : "Needs"}`, { needs: esc(q.needs), target: said.target }));
    }
    const cd = Rules.cooled(q.cooldown, rig.heatSink);
    lines.push(L(`${LANG}.Hack.Card.${cd === q.cooldown ? "Cooldown" : "CooldownSink"}`, { cooldown: esc(typeof cd === "number" ? L(`${LANG}.Hack.Rounds`, { n: cd }) : cd) }));

    const unseen = ghosted && !broken;
    HackFx.send("upload", { runner: me?.id, target: l.token.id, hit: out.hit, family: q.family, key: q.key, ghosted: unseen, condition: !!condition });
    const known = out.hit && (out.aware || broken);
    await this.card(actor, {
      title: L(`${LANG}.Hack.Card.${out.hit ? "Hit" : "Miss"}`, said),
      lines,
      tone: out.hit ? (q.family === "combat" || q.family === "ultimate" ? "red" : "cyan") : "pink",
      img: this._img(actor, q),
      secret: unseen,
      // (someone aboard a vehicle with no token: the damage is theirs by actor, never the vehicle's)
      buttons: [...(formula ? [this._damageButton(q, formula, l.occupant ? others : [l.token, ...others], { soak, reroll, secret: unseen, critOn, actors: l.occupant ? [victim] : [] })] : []), ...buttons, ...(vehicle ? (known && mind ? [this._rebootButton(l.token, mind)] : []) : known && !wasAware ? [this._ejectButton(this._runnerId(actor, me), victim)] : [])]
    });
    // What only the Netrunner learns (Scannerz): theirs and the GM's alone.
    if (secrets.length) await this.card(actor, { title: L(`${LANG}.Hack.Card.Scan`, said), lines: secrets, img: this._img(actor, q), secret: true });

    if (out.hit) {
      // What it does lands as the upload arrives.
      await Hack.wait(arrival(this._squares(me, l.token), HackFx.jb2a));
      // With a Bioconductor the fire bites as the target's Turn starts, not as it ends (scripts/combat/turns.js).
      const by = { why: "quickhack", runner: actor.uuid, link: l.id, hack: q.key };
      const burning = { by, ...(burnAtStart ? { flags: { [MODULE_ID]: { burnAtStart: true } } } : {}) };
      if (condition) await Conditions.add(condition.id, victim, burning);
      if (crashed.length) await Conditions.remove(crashed.map((c) => c.id), victim, { by });
      for (const t of others) {
        if (condition) await Conditions.add(condition.id, t.actor, burning);
      }
      if (burn) await this._hurtSelf(actor, burn);
      if (known && !thrown && (!wasAware || ghosted)) {
        await Hack.wait(350);
        await this._reveal(actor, me, l);
      }
    } else if (burn) await this._hurtSelf(actor, burn);
    // (thrown out last: until what landed is on them, the link is what says the Netrunner did it)
    if (thrown) await this._write(actor, { [`${PATH}.links.-=${l.id}`]: null });
    return { ...out, broken, damage: formula, soak, condition: condition?.id ?? null, others: others.map((t) => t.id), dv, thrown };
  },

  /** The button a quickhack's card carries when it does damage: the Netrunner rolls it. */
  _damageButton(q, formula, tokens, { soak = 0, reroll = false, secret = false, critOn = null, actors = [] } = {}) {
    return {
      action: "hack-damage", label: L(`${LANG}.Hack.Card.DamageButton`, { formula }), icon: "fa-solid fa-dice-d6", owner: true,
      data: {
        title: q.name, formula, targets: tokens.map((t) => t?.id).filter(Boolean).join(","), soak: soak || "", reroll: reroll ? "1" : "", secret: secret ? "1" : "", crit: critOn?.length ? critOn.join("") : "",
        // those it reached who have no token (aboard a vehicle), by actor
        ...(actors.length ? { actors: actors.map((a) => a?.uuid).filter(Boolean).join(",") } : {})
      }
    };
  },

  /**
   * Roll a quickhack's damage from its card: Cyberpunk RED's damage card, with its dice and an
   * Apply button for each token it reached. One roll for everyone; straight to HP.
   */
  async rollDamage(actor, { title, formula, targets = "", actors = "", soak = 0, reroll = false, secret = false, crit = "" } = {}) {
    if (!actor || !formula) return null;
    const ids = String(targets).split(",").filter(Boolean);
    const tokens = (canvas?.tokens?.placeables ?? []).filter((t) => ids.includes(t.id));
    // Someone with no token gets an entry of their own on the card: their name, their actor (the card applies by actor id when there's no token).
    for (const uuid of String(actors).split(",").filter(Boolean)) {
      const who = await fromUuid(uuid);
      if (who) tokens.push({ id: "", name: this._called(who), actor: who });
    }
    const mods = Number(soak) ? [{ value: -Math.abs(Number(soak)), source: L(`${LANG}.Hack.Card.DefenderMod`) }] : [];
    return CPR.damageCard(actor, { title: L(`${LANG}.Hack.Roll.Damage`, { hack: title }), formula, targets: tokens, mods, rerollLowest: !!reroll, secret: !!secret, critOn: String(crit ?? "").split("").map(Number).filter((f) => f >= 1 && f <= 6) });
  },

  /** Scannerz: what's in them. Installed chrome, Self-ICE, a deck. */
  _scan(victim) {
    const items = [...(victim?.items ?? [])];
    const chrome = items.filter((i) => i.type === "cyberware" && (i.system?.isInstalled || i.installed) && !/self.?ice/i.test(i.name ?? "")).map((i) => esc(i.name));
    const deck = this.rig(victim).deck;
    return [
      chrome.length ? L(`${LANG}.Hack.Card.ScanChrome`, { list: chrome.join(", ") }) : L(`${LANG}.Hack.Card.ScanNoChrome`),
      L(`${LANG}.Hack.Card.ScanIce`, { n: Rules.passwalls(items), defender: Rules.hasDefender(items) ? L(`${LANG}.Hack.Card.ScanDefender`) : "" }),
      deck ? L(`${LANG}.Hack.Card.ScanDeck`, { deck: esc(deck.name) }) : L(`${LANG}.Hack.Card.ScanNoDeck`)
    ];
  },

  /** Jack Out of one Neuroport (or all of them): a safe disconnect. */
  async jackOut(actor, targetId = null, { token = null } = {}) {
    const me = this._token(actor, token);
    const links = this.links(actor).filter((l) => !targetId || l.id === targetId);
    const stale = Object.keys(this.state(actor).links).filter((id) => (!targetId || id === targetId) && !links.some((l) => l.id === id));
    if (!links.length && !stale.length) return this._fail("NoLink");
    for (const l of links) HackFx.send("jackOut", { runner: me?.id, target: l.token.id, ghosted: !!l.link.ghost });
    await this._write(actor, Object.fromEntries([...links.map((l) => l.id), ...stale].map((id) => [`${PATH}.links.-=${id}`, null])));
    for (const l of links) {
      await this.card(actor, { title: L(`${LANG}.Hack.Card.JackedOut`, { name: esc(actor.name), target: esc(this._calledOf(l)) }), secret: !!l.link.ghost });
    }
    return links.length;
  },

  /**
   * The target tries to kick a Netrunner out (an Action): WILL + Concentration + 1d10 against the
   * Netrunner's Interface + 1d10. Out that way is an unsafe Jack Out, and an hour's lockout.
   */
  async eject(target, runnerTokenId, { token = null, event = null } = {}) {
    if (!target?.isOwner) return this._fail("NotYours");
    if (Vehicles.isVehicle(target)) return this._fail("RebootInstead");
    // Their Neuroport by their own token, or as someone aboard a vehicle (the animation goes to its token).
    const known = this.intruders(null, this.keysOf(target, token));
    const asked = parseLinkKey(runnerTokenId);
    const found = !runnerTokenId ? known[0] : known.find((x) => x.runner.id === runnerTokenId) ?? (asked.occupant ? known.find((x) => x.runner.actor?.id === asked.actorId) : null);
    if (!found) return this._fail("NoIntruder");
    const runner = found.runner;
    const key = found.key;
    if (!runner.actor?.isOwner && !Socket.ready()) return null;
    const check = await CPR.skillCheck(target, "Concentration", { event, stat: "will", statValue: this.will(target) });
    if (!check) return null;
    const dog = Rules.watchdog(target.items);
    const mineTotal = (Number(check.total ?? check.resultTotal) || 0) + dog;
    const theirRig = this.rig(runner.actor);
    const hold = Rules.rollMods("eject", theirRig.hardware);
    const theirs = await this.contest(runner.actor, L(`${LANG}.Hack.Roll.HoldOn`), theirRig.rank + hold.reduce((n, m) => n + m.value, 0));
    // A KRASH Barrier in the Netrunner's deck: they can't be forced out, whatever the dice say.
    const barrier = Rules.holdsOn(theirRig.hardware);
    const ejected = !barrier && Rules.eject({ target: mineTotal, runner: theirs }).ejected;
    // A Kirama Entry or Advanced Deck: thrown out, but safely, so no lockout.
    const safe = ejected && Rules.safeExit(theirRig.deck) ? theirRig.deck : null;
    // (either may be aboard a vehicle and concealed: the card's the table's to read)
    const names = { name: esc(runner.ride ? this._called(runner.actor, runner.name) : runner.name), target: esc(this._called(target)) };
    if (ejected) {
      HackFx.send("eject", { runner: this._fxId(runner), target: parseLinkKey(key).tokenId });
      await this._write(runner.actor, {
        [`${PATH}.links.-=${key}`]: null,
        ...(safe ? {} : { [`${PATH}.lockouts.${key}`]: game.time.worldTime + Rules.LOCKOUT_SECONDS })
      });
    }
    await this.card(target, {
      title: L(`${LANG}.Hack.Card.${ejected ? "Ejected" : "EjectFail"}`, names),
      lines: [L(`${LANG}.Hack.Card.VsEject`, { target: mineTotal, runner: theirs }), dog ? L(`${LANG}.Hack.Card.Watchdog`, { n: dog }) : null, this._modLine(hold), barrier ? L(`${LANG}.Hack.Card.Barrier`, { name: names.name, item: esc(barrier) }) : null, ejected && !safe ? L(`${LANG}.Hack.Card.Lockout`) : null, safe ? L(`${LANG}.Hack.Card.SafeExit`, { deck: esc(safe.name) }) : null],
      tone: ejected ? "cyan" : "pink"
    });
    return { ejected };
  },

  /**
   * A Manual System Reboot (an Action): Land, Air or Sea Vehicle Tech against DV13. It clears every
   * quickhack on the vehicle and throws every Netrunner out; they Jack In and Breach again.
   * @param {Actor} actor - whoever's aboard and does it (or the vehicle itself, for the GM)
   */
  async reboot(actor, vehicleTokenId, { event = null } = {}) {
    if (!actor?.isOwner) return this._fail("NotYours");
    const tok = canvas?.tokens?.get?.(vehicleTokenId) ?? null;
    if (!tok?.actor || !Vehicles.isVehicle(tok.actor)) return this._fail("NoVehicle");
    if (!Socket.ready()) return null;
    // The Skill for what it is (an AV: Air Vehicle Tech); when nothing says, whichever of the three they have.
    const skill = Rules.rebootSkill(Rules.vehicleKind(Vehicles.seats(tok.actor), Vehicles.kind(tok.actor))) ?? Rules.REBOOT.skills.find((s) => CPR.skill(actor, s)) ?? Rules.REBOOT.skills[0];
    const check = await CPR.skillCheck(actor, skill, { event, stat: "tech" });
    if (!check) return null;
    const total = Number(check.total ?? check.resultTotal) || 0;
    const ok = total > Rules.REBOOT.dv;
    const out = [];
    if (ok) {
      for (const t of this._runners()) {
        if (!this.state(t.actor).links[tok.id]) continue;
        HackFx.send("eject", { runner: this._fxId(t), target: tok.id });
        await this._write(t.actor, { [`${PATH}.links.-=${tok.id}`]: null });
        out.push(t.name);
      }
      const on = Registry.all().filter((c) => c.category === "quickhack" && c.id.startsWith("vh") && Conditions.has(c.id, tok.actor)).map((c) => c.id);
      if (on.length) await Conditions.remove(on, tok.actor, { by: { why: "reboot", actor: actor.uuid } });
    }
    await this.card(actor, {
      title: L(`${LANG}.Hack.Card.${ok ? "Rebooted" : "RebootFail"}`, { name: esc(actor.name), target: esc(tok.name) }),
      lines: [L(`${LANG}.Hack.Card.VsReboot`, { skill: esc(skill), total, dv: Rules.REBOOT.dv }), ok ? L(`${LANG}.Hack.Card.RebootText`) : null],
      tone: ok ? "cyan" : "pink"
    });
    return { ok, out };
  },

  /** Neuro-Spike: the linked driver's Resist Torture/Drugs against DV14, or 3d6 straight to HP. Once a card. */
  async spike(driver, message, { event = null } = {}) {
    if (!driver?.isOwner) return this._fail("NotYours");
    if (message?.getFlag?.(MODULE_ID, "done")) return null;
    const check = await CPR.skillCheck(driver, Rules.NEURO_SPIKE.skill, { event, stat: "will", statValue: this.will(driver) });
    if (!check) return null;
    await Cards.mark(message);
    const total = Number(check.total ?? check.resultTotal) || 0;
    const ok = total > Rules.NEURO_SPIKE.dv;
    const formula = ok ? null : Rules.NEURO_SPIKE.damage;
    const mine = tokensOf(driver)[0] ?? null;
    await this.card(driver, {
      title: L(`${LANG}.Hack.Card.${ok ? "SpikeHeld" : "Spiked"}`, { name: esc(this._called(driver)) }),
      lines: [L(`${LANG}.Hack.Card.VsSpike`, { total, dv: Rules.NEURO_SPIKE.dv }), ok ? null : L(`${LANG}.Hack.Card.Damage`, { formula })],
      tone: ok ? "cyan" : "red",
      // (a driver with no token of their own takes it by actor)
      buttons: formula ? [{ ...this._damageButton({ name: L(`${LANG}.Hack.Card.SpikeName`) }, formula, [mine], { actors: mine ? [] : [driver] }), owner: false }] : []
    });
    return { ok, damage: formula };
  },

  /* ---------------------------------------- */
  /*  The Action HUD and cards                */
  /* ---------------------------------------- */

  /** The Netrunning entries for the Action HUD. */
  entries(actor, token = null) {
    const out = [];
    if (!this.on || !actor) return out;
    const rig = this.rig(actor);
    if (rig.deck) {
      const now = this.now();
      const links = this.links(actor);
      const cds = this.state(actor).cooldowns;
      // With a target picked: how far it is and how far the deck reaches.
      const ranged = this.rangeMode !== "off";
      const me = ranged ? this._token(actor, token) : null;
      let aimed = "";
      try {
        const aim = ranged ? this._aim() : null;
        if (aim?.actor && aim.actor !== actor && aim.token && !this.state(actor).links[aim.key]) aimed = this._reachText(this.reachTo(actor, me, aim.token, rig));
      } catch {
        aimed = "";
      }
      const far = (l) => {
        if (!ranged) return "";
        const end = this._ends(actor, me, l, rig);
        return end.why === "dead" ? "" : end.why ? L(`${LANG}.Hack.Hud.OutOfRange`) : end.reach.ok ? "" : L(`${LANG}.Hack.Hud.NoSight`);
      };
      out.push(
        { key: "hack:jackIn", label: L(`${LANG}.Hack.Hud.JackIn`), icon: "fa-solid fa-plug", sub: [L(`${LANG}.Hack.Hud.NetActions`, { n: Rules.netActions(rig.rank) }), aimed].filter(Boolean).join(" · ") },
        { key: "hack:ghost", label: L(`${LANG}.Hack.Hud.Ghost`), icon: "fa-solid fa-ghost" }
      );
      for (const l of links) {
        const name = l.name;
        if (l.link.walls > 0) {
          out.push({ key: "hack:breach", run: `hack:breach:${l.id}`, label: L(`${LANG}.Hack.Hud.Breach`, { target: name }), icon: "fa-solid fa-shield-halved", sub: [`DV${Rules.breachDv(l.link.total ?? l.link.walls)} ×${l.link.walls}`, far(l)].filter(Boolean).join(" · "), alert: true });
        }
        out.push({ key: "hack:out", run: `hack:out:${l.id}`, label: L(`${LANG}.Hack.Hud.JackOut`, { target: name }), icon: "fa-solid fa-plug-circle-xmark", sub: [l.link.ghost ? L(`${LANG}.Hack.Hud.Ghosted`) : "", far(l)].filter(Boolean).join(" · ") });
      }
      const ready = links.some((l) => !(l.link.walls > 0));
      for (const q of rig.hacks) {
        const left = Rules.cooldownLeft(cds[q.id], now);
        const sub = left === Infinity ? L(`${LANG}.Hack.Hud.Burned`) : left > 0 ? (now.combat ? L(`${LANG}.Hack.Hud.Cooling`, { n: left }) : L(`${LANG}.Hack.Hud.CoolingTime`, { n: Math.ceil(left / 60) })) : `DV${q.dv}${q.quiet ? " ◆" : ""}`;
        out.push({ key: `qh:${slug(q.name)}`, run: `hack:run:${q.id}`, label: q.name, img: this._img(actor, q), sub: !links.length && !(left > 0) ? `${sub} · ${L(`${LANG}.Hack.Hud.JackInFirst`)}` : sub, off: left > 0 || !ready });
      }
      // Nothing to run: say so, and where they go.
      if (!rig.hacks.length) out.push({ key: "hack:none", label: L(`${LANG}.Hack.Hud.None`), sub: rig.deck.name, icon: "fa-solid fa-circle-question", off: true });
    }
    // Aboard a vehicle someone's in: a Manual System Reboot throws them out.
    for (const t of canvas?.tokens?.placeables ?? []) {
      if (!t.actor || !Vehicles.isVehicle(t.actor) || !this.occupants(t.actor).includes(actor) || !this.intruders(t).length) continue;
      out.push({ key: "hack:reboot", run: `hack:reboot:${t.id}`, label: L(`${LANG}.Hack.Hud.Reboot`, { name: t.name }), sub: `DV${Rules.REBOOT.dv}`, icon: "fa-solid fa-power-off", alert: true });
    }
    for (const x of Vehicles.isVehicle(actor) ? [] : this.intruders(null, this.keysOf(actor, token))) {
      out.push({ key: "hack:eject", run: `hack:eject:${x.runner.id}`, label: L(`${LANG}.Hack.Hud.Eject`, { name: x.runner.ride && Occupants.on ? Occupants.label(x.runner.ride, x.runner.actor) : x.runner.name }), icon: "fa-solid fa-user-slash", alert: true });
    }
    return out;
  },

  /** Run an Action HUD entry: "hack:<what>[:<id>]". */
  run(actor, [what, id], ctx = {}) {
    if (!this.on) return null;
    switch (what) {
      case "jackIn":
        return this.jackIn(actor, ctx);
      case "ghost":
        return this.jackIn(actor, { ...ctx, ghost: true });
      case "breach":
        return this.breach(actor, id, ctx);
      case "run":
        return this.quickhack(actor, id, null, ctx);
      case "out":
        return this.jackOut(actor, id, ctx);
      case "eject":
        return this.eject(actor, id, ctx);
      case "reboot":
        return this.reboot(actor, id, ctx);
      case "none":
        return this._fail("NoneSlotted", { deck: esc(this.rig(actor).deck?.name ?? "") });
      default:
        return null;
    }
  },

  /** A card's button (the target's Eject). */
  async click(message, btn, event, actor) {
    if (btn.dataset.ncmAction === "hack-eject") return this.eject(actor, btn.dataset.runner || null, { event });
    if (btn.dataset.ncmAction === "hack-reboot") return this.reboot(actor, btn.dataset.vehicle || null, { event });
    if (btn.dataset.ncmAction === "hack-spike") return this.spike(actor, message, { event });
    if (btn.dataset.ncmAction === "hack-damage") {
      const d = btn.dataset;
      return this.rollDamage(actor, { title: d.title, formula: d.formula, targets: d.targets, actors: d.actors || "", soak: Number(d.soak) || 0, reroll: !!d.reroll, secret: !!d.secret, crit: d.crit || "" });
    }
    return null;
  }
};

/** An actor's tokens on the scene being viewed. */
function tokensOf(actor) {
  try {
    return actor?.getActiveTokens?.() ?? [];
  } catch {
    return [];
  }
}
