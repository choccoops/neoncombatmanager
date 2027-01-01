/** Hot Pursuit: the Chase Grid's rules (pure) and the chase run on a combat. */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { makeActor, makeCombat, registerSettings, settle, asGM, missingKeys, notes, chat, dice, registry, callHook } from "./helpers/foundry.mjs";

const M = "cpr-neon-combat-manager";
const VAS = "mmutons-cyberpunk-red-vas";
const Settings = await registerSettings();
const Rules = await import("../scripts/chase/rules.js");

/* ---------------------------------------- */
/*  Rules (pure)                            */
/* ---------------------------------------- */

test("squares are range bands; past 8 there's no range", () => {
  assert.deepEqual(Rules.band(1), { squares: 1, min: 0, max: 6 });
  assert.deepEqual(Rules.band(3), { squares: 3, min: 13, max: 25 });
  assert.deepEqual(Rules.band(8), { squares: 8, min: 401, max: 800 });
  assert.equal(Rules.band(9), null);
  // sharing a square is the nearest band
  assert.deepEqual(Rules.band(0), { squares: 1, min: 0, max: 6 });
  assert.equal(Rules.gap({ square: 2 }, { square: -1 }), 3);
  assert.ok(Rules.adjacent({ square: 2 }, { square: 3 }));
  assert.ok(Rules.adjacent({ square: 2 }, { square: 2 }));
  assert.ok(!Rules.adjacent({ square: 2 }, { square: 4 }));
});

test("Positioning DVs by MOVE, a category lower when damaged or PIT'd, a crash below 8", () => {
  const dv = (move, o = {}) => Rules.positioning({ move, ...o }).dv;
  assert.deepEqual([60, 40, 20, 15, 10, 8].map((m) => dv(m)), [13, 15, 17, 21, 24, 29]);
  // a MOVE between two categories positions at the one it reaches
  assert.equal(dv(30), 17);
  assert.equal(dv(5), 29);
  assert.deepEqual(Rules.positioning({ move: 20, damaged: true }), { speed: 15, dv: 21, crash: false });
  assert.deepEqual(Rules.positioning({ move: 20, damaged: true, pit: true }), { speed: 10, dv: 24, crash: false });
  assert.deepEqual(Rules.positioning({ move: 8, pit: true }), { speed: null, dv: null, crash: true });
  assert.deepEqual(Rules.positioning({ move: 10, damaged: true, pit: true }), { speed: null, dv: null, crash: true });
  assert.equal(Rules.isDamaged(24, 50), true);
  assert.equal(Rules.isDamaged(25, 50), false);
  assert.equal(Rules.isDamaged(0, 0), false);
});

test("what a vehicle is, and the Skill that drives it", () => {
  assert.equal(Rules.kindOf([{ skills: "Drive Land Vehicle, Land Vehicle Tech, Evasion" }]), "land");
  assert.equal(Rules.kindOf([{ skills: "Pilot Air Vehicle, Air Vehicle Tech" }]), "air");
  assert.equal(Rules.kindOf([{ skills: "Pilot Sea Vehicle" }]), "sea");
  assert.equal(Rules.kindOf([{ skills: "Athletics" }]), "bike");
  assert.equal(Rules.kindOf([], "air"), "air");
  assert.equal(Rules.kindOf([]), "land");
  assert.equal(Rules.CONTROL_SKILLS.bike, "Athletics");
});

test("the vehicle quickhacks leave the driver less to choose", () => {
  const free = Rules.limits([]);
  assert.deepEqual([free.up, free.keep, free.slow, free.drift, free.forced, free.noManeuver, free.mod], [true, true, true, 0, false, false, 0]);
  // Jammed Ignition: no moving forward
  const jam = Rules.limits(["vhJammedIgnition"]);
  assert.deepEqual([jam.up, jam.keep, jam.slow, jam.drift], [false, true, true, 0]);
  assert.ok(!Rules.allowed("up", jam) && Rules.allowed("keep", jam));
  // Throttle Surge: forward only
  const surge = Rules.limits(["vhThrottleSurge"]);
  assert.deepEqual([surge.up, surge.keep, surge.slow], [true, false, false]);
  assert.ok(Rules.allowed("up", surge) && !Rules.allowed("slow", surge));
  // Emergency Brake and Engine Kill: back a square, nothing to choose
  for (const id of ["vhEmergencyBrake", "vhEngineKill"]) {
    const l = Rules.limits([id]);
    assert.deepEqual([l.up, l.keep, l.slow, l.drift, l.forced], [false, false, false, -1, true], id);
    assert.ok(!Rules.allowed("keep", l));
  }
  // a dead engine beats a stuck throttle
  assert.equal(Rules.limits(["vhThrottleSurge", "vhEngineKill"]).drift, -1);
  assert.equal(Rules.limits(["vhThrottleSurge", "vhJammedIgnition"]).keep, true);
  assert.equal(Rules.limits(["vhSteeringLock"]).noManeuver, true);
  assert.equal(Rules.limits(["vhEngineFire"]).mod, -2);
  assert.equal(Rules.limits(["vhHydraulicLeak"]).mod, 0);
  assert.equal(Rules.limits(["vhHydraulicLeak", "vhEngineFire"], { kind: "air" }).mod, -4);
});

test("the hooks' reading of a change: a start, running out, the GM ending it, or just a move", () => {
  const running = { id: "c1", ended: false, vehicles: {} };
  assert.equal(Rules.chaseEvent(null, running), "started");
  assert.equal(Rules.chaseEvent(running, { ...running, round: 2 }), null, "a move");
  assert.equal(Rules.chaseEvent(running, { ...running, ended: true }), "over");
  assert.equal(Rules.chaseEvent(running, null), "ended");
  assert.equal(Rules.chaseEvent({ ...running, ended: true }, null), null, "taking a finished chase off is not a second end");
  assert.equal(Rules.chaseEvent({ ...running, ended: true }, { ...running, id: "c2" }), "started", "a new one after the last ran out");
  assert.equal(Rules.chaseEvent(running, { ...running, id: "c2" }), "started", "one replaced by another");
});

test("the end of a Round: everyone positions at once", () => {
  let chase = Rules.create("c1", [{ id: "bike", square: 3 }, { id: "car", square: 0 }]);
  chase.vehicles.bike.pos = { intent: "up", total: 11 };
  chase.vehicles.car.pos = { intent: "up", total: 19 };
  const info = { bike: { move: 60, driver: true }, car: { move: 20, driver: true } };
  let out = Rules.resolveRound(chase, info);
  assert.deepEqual(out.moves.map((m) => [m.id, m.why, m.to, m.dv]), [["bike", "failed", 3, 13], ["car", "up", 1, 17]]);
  assert.equal(out.chase.round, 2);
  assert.equal(out.chase.vehicles.car.pos, null);
  assert.equal(out.ended, false);
  // a total equal to the DV doesn't beat it
  chase = out.chase;
  chase.vehicles.car.pos = { intent: "up", total: 17 };
  chase.vehicles.bike.pos = { intent: "slow", total: null };
  out = Rules.resolveRound(chase, info);
  assert.deepEqual(out.moves.map((m) => [m.id, m.why, m.to]), [["bike", "slow", 2], ["car", "failed", 1]]);
  // nothing chosen: it keeps pace. A PIT makes the DV harder, for this Round only.
  chase = out.chase;
  chase.vehicles.car.pit = true;
  chase.vehicles.car.pos = { intent: "up", total: 20 };
  out = Rules.resolveRound(chase, info);
  assert.deepEqual(out.moves.map((m) => [m.id, m.why, m.dv]), [["bike", "keep", 13], ["car", "failed", 21]]);
  assert.equal(out.chase.vehicles.car.pit, false);
});

test("hacked vehicles drift, a crash and a lost vehicle end the chase", () => {
  let chase = Rules.create("c1", [{ id: "a", square: 8 }, { id: "b", square: 0 }]);
  chase.vehicles.a.pos = { intent: "up", total: 30 };
  // b's engine is dead: it drops back whatever it wanted
  chase.vehicles.b.pos = { intent: "up", total: 30 };
  let out = Rules.resolveRound(chase, { a: { move: 60 }, b: { move: 40, limits: Rules.limits(["vhEngineKill"]) } });
  assert.deepEqual(out.moves.map((m) => [m.id, m.why, m.to]), [["a", "lost", 9], ["b", "lost", -1]]);
  assert.equal(out.ended, true);
  assert.deepEqual(Rules.active(out.chase), []);

  // 8 squares apart is still in range
  chase = Rules.create("c2", [{ id: "a", square: 8 }, { id: "b", square: 0 }, { id: "c", square: 1 }]);
  assert.deepEqual(Rules.lost(chase), []);
  chase.vehicles.a.square = 10;
  assert.deepEqual(Rules.lost(chase), ["a"]);
  out = Rules.resolveRound(chase, {});
  assert.equal(out.chase.vehicles.a.out, "lost");
  assert.equal(out.ended, false);

  // damaged and PIT'd at 10 MOVE: it crashes, and one vehicle isn't a chase
  chase = Rules.create("c3", [{ id: "a", square: 1 }, { id: "b", square: 0 }]);
  chase.vehicles.b.pit = true;
  out = Rules.resolveRound(chase, { a: { move: 20 }, b: { move: 10, damaged: true } });
  assert.equal(out.chase.vehicles.b.out, "crash");
  assert.equal(out.moves[1].why, "crash");
  assert.equal(out.ended, true);
});

test("who the Round waits on", () => {
  const chase = Rules.create("c1", [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }]);
  chase.vehicles.a.pos = { intent: "keep" };
  chase.vehicles.d.out = "stopped";
  const info = { a: { driver: true }, b: { driver: true }, c: { driver: true, limits: Rules.limits(["vhEmergencyBrake"]) }, d: { driver: true } };
  assert.deepEqual(Rules.waiting(chase, info), ["b"]);
  // a parked or abandoned vehicle has no one to wait for
  assert.deepEqual(Rules.waiting(chase, { ...info, b: { driver: false } }), []);
});

test("Chase Maneuvers: DVs, who they need, what they do", () => {
  assert.deepEqual(Object.entries(Rules.MANEUVERS).map(([k, m]) => [k, m.dv]), [["close", 13], ["nos", 13], ["pit", 15], ["ahead", 17], ["ram", 17]]);
  const chase = Rules.create("c1", [{ id: "a", square: 0 }, { id: "b", square: 1 }, { id: "c", square: 4 }]);
  const { a, b, c } = chase.vehicles;
  assert.equal(Rules.maneuverBlock("close", { me: a }), null);
  assert.equal(Rules.maneuverBlock("pit", { me: a, target: b }), null);
  assert.equal(Rules.maneuverBlock("pit", { me: a, target: c }), "far");
  assert.equal(Rules.maneuverBlock("ahead", { me: a }), "target");
  assert.equal(Rules.maneuverBlock("ram", { me: a, target: a }), "target");
  assert.equal(Rules.maneuverBlock("nos", { me: a, nos: false }), "needs");
  assert.equal(Rules.maneuverBlock("nos", { me: a, nos: null }), null);
  assert.equal(Rules.maneuverBlock("nos", { me: a, nos: true, limits: Rules.limits(["vhJammedIgnition"]) }), "stalled");
  assert.equal(Rules.maneuverBlock("drift", { me: a }), "unknown");

  assert.equal(Rules.applyManeuver(chase, "nos", "a").vehicles.a.square, 1);
  assert.equal(Rules.applyManeuver(chase, "ahead", "a", "b").vehicles.a.square, 2);
  assert.equal(Rules.applyManeuver(chase, "pit", "a", "b").vehicles.b.pit, true);
  assert.equal(Rules.applyManeuver(chase, "close", "a").vehicles.a.close, true);
  assert.deepEqual(Rules.applyManeuver(chase, "ram", "a", "b"), chase);
  assert.equal(chase.vehicles.a.square, 0, "the chase handed in isn't changed");
  assert.equal(Rules.shift(chase, "c", -2).vehicles.c.square, 2);
});

test("the chase on the map: a band of squares for every chase square, and it always fits", () => {
  const chase = Rules.create("c1", [{ id: "a", square: 0 }, { id: "b", square: 2 }, { id: "c", square: 2 }]);
  // The last vehicle stands at the margin; five map squares ahead for each chase square.
  assert.deepEqual(Rules.columns(chase, { width: 64 }), { band: 5, back: 0, cols: { a: 2, b: 12, c: 12 } });
  // Everyone moved up: the pack is still at the back of the map (the road is what moves).
  const on = structuredClone(chase);
  for (const v of Object.values(on.vehicles)) v.square += 7;
  assert.deepEqual(Rules.columns(on, { width: 64 }).cols, { a: 2, b: 12, c: 12 });
  // Strung out further than the map is long: the bands draw narrower, never under a square.
  const far = Rules.create("c2", [{ id: "a", square: 0 }, { id: "b", square: 8 }]);
  assert.deepEqual(Rules.columns(far, { width: 30, room: 2 }), { band: 3, back: 0, cols: { a: 2, b: 26 } });
  assert.equal(Rules.bandWidth({ span: 8, width: 6 }), 1);
  // A vehicle out of the chase isn't placed.
  on.vehicles.b.out = "crash";
  assert.deepEqual(Object.keys(Rules.columns(on, { width: 64 }).cols), ["a", "c"]);
  assert.deepEqual(Rules.columns(Rules.create("c3", [])).cols, {});
  // Reading it back: where the GM dragged a token, and where they stood when it started.
  assert.equal(Rules.squareAt(12, chase, { width: 64 }), 2);
  assert.equal(Rules.squareAt(8, chase, { width: 64 }), 1);
  assert.equal(Rules.squareAt(-4, chase, { width: 64 }), -1, "behind the last one");
  assert.deepEqual(Rules.squaresFrom({ a: 10, b: 26, c: 3 }), { a: 1, b: 5, c: 0 });
  assert.deepEqual(Rules.squaresFrom({}), {});
  // What's fired between two vehicles goes by the band, not by how far apart the tokens are drawn.
  assert.equal(Rules.rangeBetween(chase, "a", "b"), 12, "2 squares: 7-12, its far end");
  assert.equal(Rules.rangeBetween(chase, "b", "c"), 6, "the same square: 0-6");
  const close = structuredClone(chase);
  close.vehicles.a.close = true;
  assert.equal(Rules.rangeBetween(close, "b", "a"), 7, "Pulled in Close: the near end");
  assert.equal(Rules.rangeBetween(far, "a", "b"), 800);
  far.vehicles.b.square = 9;
  assert.deepEqual([Rules.rangeBetween(far, "a", "b"), Rules.rangeBetween(chase, "a", "a"), Rules.rangeBetween(chase, "a", "zz"), Rules.rangeBetween(null, "a", "b")], [null, null, null, null]);
  // What a seat lets you do.
  assert.deepEqual([Rules.seatRole({ fires: true }, { driving: true }), Rules.seatRole({ fires: true }), Rules.seatRole({}), Rules.seatRole(null)], ["drive", "gun", "ride", "ride"]);
});

/* ---------------------------------------- */
/*  A chase on a combat                     */
/* ---------------------------------------- */

test("a Maneuver that fails: a square lost, or the driver's control", () => {
  // anything but an obstacle: control
  assert.equal(Rules.failure("pit", { total: 14, dv: 15 }), "control");
  // an obstacle, by how badly: under 5 it's a square, 5 or more (or a Steering Lock's no roll) it's control
  assert.equal(Rules.failure("obstacle", { total: 9, dv: 13 }), "back");
  assert.equal(Rules.failure("obstacle", { total: 13, dv: 13 }), "back");
  assert.equal(Rules.failure("obstacle", { total: 8, dv: 13 }), "control");
  assert.equal(Rules.failure("obstacle", { total: null, dv: 13 }), "control");

  let chase = Rules.create("c", [{ id: "a", square: 2 }, { id: "b", square: 0 }]);
  chase.vehicles.a.pos = { intent: "up", total: 30 };
  chase.vehicles.a.close = true;
  chase = Rules.loseControl(chase, "a");
  assert.deepEqual([chase.vehicles.a.wild, chase.vehicles.a.pos, chase.vehicles.a.close], [true, null, false]);
  // no Maneuvers, the Round doesn't wait on it, and it doesn't position
  assert.equal(Rules.maneuverBlock("close", { me: chase.vehicles.a }), "wild");
  assert.deepEqual(Rules.waiting(chase, { a: { driver: true }, b: { driver: true } }), ["b"]);
  const out = Rules.resolveRound(chase, { a: { move: 60 }, b: { move: 60 } });
  assert.deepEqual(out.moves.map((m) => [m.id, m.why, m.to]), [["a", "wild", 2], ["b", "keep", 0]]);
  assert.equal(out.chase.vehicles.a.wild, false);
});

test("a leap is measured off the grid and has to be within MOVE", () => {
  // 2 squares: 7-12 m/yds. From the far end, MOVE 6 makes it; MOVE 5 doesn't
  assert.deepEqual(Rules.leap({ squares: 2, move: 6 }), { distance: 12, reach: 12, ok: true });
  assert.deepEqual(Rules.leap({ squares: 2, move: 5 }), { distance: 12, reach: 10, ok: false });
  // Pulled in Close: from the near end
  assert.deepEqual(Rules.leap({ squares: 2, move: 5, close: true }), { distance: 7, reach: 10, ok: true });
  // sharing a square, or 1 apart: the nearest band
  assert.equal(Rules.leap({ squares: 0, move: 3 }).ok, true);
  assert.equal(Rules.leap({ squares: 1, move: 2 }).ok, false);
  assert.deepEqual(Rules.leap({ squares: 9, move: 8 }), { distance: null, reach: 16, ok: false });
});

test("NOS tanks: one per install, once a day each; a Combat Plow off the NOS", () => {
  assert.equal(Rules.nosTanks([{ name: "NOS" }, { name: "Nitrous (NOS)", amount: 2 }, { name: "Combat Plow" }, { name: "Diagnostics" }]), 3);
  assert.equal(Rules.nosTanks([{ name: "Combat Plow" }]), 0);
  assert.equal(Rules.nosLeft(2, null, 100), 2);
  assert.equal(Rules.nosLeft(2, { used: 1, at: 100 }, 200), 1);
  assert.equal(Rules.nosLeft(2, { used: 5, at: 100 }, 200), 0);
  // a day after the first was fired, they've refilled themselves
  assert.equal(Rules.nosLeft(2, { used: 2, at: 100 }, 100 + Rules.NOS_REFILL), 2);
  assert.equal(Rules.maneuverBlock("nos", { nos: true, tanks: 0 }), "empty");
  assert.equal(Rules.maneuverBlock("nos", { nos: true, tanks: 1 }), null);
  assert.equal(Rules.maneuverBlock("nos", { nos: null, tanks: null }), null);
  assert.equal(Rules.ramDamage(), "6d6");
  assert.equal(Rules.ramDamage({ plow: true }), "6d6");
  assert.equal(Rules.ramDamage({ plow: true, nos: true }), "6d6+2d6");
  // firing it is remembered for the Round
  const chase = Rules.applyManeuver(Rules.create("c", [{ id: "a", square: 0 }]), "nos", "a");
  assert.deepEqual([chase.vehicles.a.square, chase.vehicles.a.nos], [1, true]);
});

test("Kill Headlights is -2 only where the light is low", () => {
  assert.equal(Rules.limits(["vhKillHeadlights"]).mod, 0);
  assert.equal(Rules.limits(["vhKillHeadlights"], { lowLight: true }).mod, -2);
  assert.equal(Rules.limits(["vhKillHeadlights", "vhEngineFire"], { lowLight: true }).mod, -4);
});

const tokens = [];
globalThis.canvas = { scene: { id: "scene1" }, tokens: { placeables: tokens, controlled: [], get: (id) => tokens.find((t) => t.id === id) ?? null } };
let n = 0;
function makeToken(actor) {
  const token = { id: `vt${++n}`, name: actor.name, actor, document: { texture: { src: "ride.webp" } } };
  tokens.push(token);
  return token;
}

const { Registry } = await import("../scripts/conditions/registry.js");
const { Conditions } = await import("../scripts/conditions/engine.js");
const { CPR } = await import("../scripts/cpr.js");
const { Chase } = await import("../scripts/chase/chase.js");
const { ChaseScene } = await import("../scripts/chase/scene.js");
const { Cards } = await import("../scripts/combat/cards.js");
const { catalog } = await import("../scripts/hud/catalog.js");
const { Run } = await import("../scripts/hud/run.js");

Hooks.on("preCreateActiveEffect", (e, d, o, u) => Conditions.onPreCreate(e, d, o, u));
Hooks.on("createActiveEffect", (e, o, u) => Conditions.onCreate(e, o, u));
Hooks.on("deleteActiveEffect", (e, o, u) => Conditions.onDelete(e, o, u));
Registry.refresh();
Chase.init();

const realCheck = CPR.skillCheck;
/** Totals the next driving Checks come up with, and what was rolled. */
const totals = [];
const rolled = [];

/** A person, known by uuid so a seat can name them. */
function person(name, items = []) {
  const actor = makeActor({ name }, items);
  registry.set(actor.uuid, actor);
  return actor;
}
/** A ride at a MOVE with people in its seats (the first drives), and its token. */
function ride(name, move, people = [], { skills = "Drive Land Vehicle, Land Vehicle Tech", items = [], hp = 50 } = {}) {
  const actor = makeActor({ name, type: "mook", system: { stats: { move: { value: move } }, derivedStats: { hp: { value: hp, max: 50 } } } }, items);
  actor.flags[VAS] = { positions: people.map((p, i) => ({ id: `s${i}`, order: i, skills: i ? "Evasion" : skills, occupants: [p.uuid] })) };
  return { actor, token: makeToken(actor) };
}
/** A combat the chase can add to. */
function encounter(actors = []) {
  const combat = makeCombat(actors);
  combat.createEmbeddedDocuments = async (type, list) => {
    for (const data of list) {
      const cb = { id: `cbx${combat.turns.length}`, actorId: data.actorId, tokenId: data.tokenId, token: data.tokenId ? tokens.find((t) => t.id === data.tokenId)?.document ?? {} : null, actor: game.actors.get(data.actorId) ?? null, isOwner: true, initiative: null, flags: {}, async update(u) { return Object.assign(this, u); }, async setFlag(s, k, v) { (this.flags[s] ??= {})[k] = v; } };
      combat.combatants.set(cb.id, cb);
      combat.turns.push(cb);
    }
  };
  combat.rolled = [];
  combat.rollInitiative = async (ids) => {
    // (as Cyberpunk RED's: it reads the token's actor)
    for (const id of ids) if (!combat.combatants.get(id).token) throw new TypeError("Cannot destructure property 'actor' of 'combatant.token' as it is null.");
    combat.rolled.push(...ids);
    for (const id of ids) combat.combatants.get(id).initiative = 10;
  };
  combat.unsetFlag = async (s, k) => {
    delete combat.flags[s][k];
  };
  game.combat = combat;
  return combat;
}
/** Doc Mags in a MaiMai chasing a Tyger Claw on a Kusanagi, 3 squares ahead. */
async function pursuit({ extra = [] } = {}) {
  const claw = person("Tyger Claw", [{ _id: "dlv", name: "Drive Land Vehicle", type: "skill", system: { level: 6, stat: "ref" } }]);
  const doc = person("Doc Mags", [{ _id: "dlv", name: "Drive Land Vehicle", type: "skill", system: { level: 5, stat: "ref" } }]);
  const lattice = person("Lattice", [{ _id: "le", name: "Local Expert (Kabuki)", type: "skill", system: { level: 4, stat: "int" } }]);
  const bike = ride("Kusanagi", 60, [claw]);
  const car = ride("MaiMai", 20, [doc, lattice], { items: [{ _id: "nos", name: "NOS", type: "itemUpgrade" }] });
  const combat = encounter([doc]);
  const chase = await Chase.start([bike.token, car.token, ...extra], { squares: { [bike.token.id]: 3 }, combat });
  return { claw, doc, lattice, bike, car, combat, chase };
}
const lastCard = () => chat.at(-1);
const square = (combat, token) => Chase.of(combat).vehicles[token.id].square;
/** The Round turns, as the GM's client sees it. */
async function nextRound(combat) {
  combat.round += 1;
  callHook("updateCombat", combat, { round: combat.round });
  await settle(40);
}

beforeEach(async () => {
  asGM(true);
  notes.length = 0;
  chat.length = 0;
  dice.length = 0;
  totals.length = 0;
  rolled.length = 0;
  tokens.length = 0;
  canvas.tokens.controlled = [];
  game.combat = null;
  CPR.skillCheck = async (actor, skill) => {
    rolled.push([actor.name, skill]);
    return totals.length ? { total: totals.shift() } : null;
  };
  for (const [k, v] of Object.entries({ chaseGrid: true, chaseInitiative: true, conditionChat: "off" })) await Settings.set(k, v);
});

test("starting a chase: the vehicles on the grid, everyone aboard in the Initiative order", async () => {
  const { claw, doc, lattice, bike, car, combat, chase } = await pursuit();
  assert.deepEqual(Object.keys(chase.vehicles), [bike.token.id, car.token.id]);
  assert.equal(square(combat, bike.token), 3);
  assert.equal(square(combat, car.token), 0);
  // Doc was in already; the Claw and Lattice join and roll, token or no token
  const inIt = [...combat.combatants.values()].map((c) => c.actorId);
  assert.deepEqual(inIt.sort(), [claw.id, doc.id, lattice.id].sort());
  assert.equal(combat.rolled.length, 0, "no token: not through the system's roll, which needs one");
  assert.equal(chat.filter((m) => /Initiative<\/b><p>7 \+ 1d10/.test(m.content)).length, 2, "REF + 1d10, in chat");
  assert.ok([...combat.combatants.values()].every((c) => Number.isFinite(c.initiative)));
  assert.equal(Chase.info(car.token.id).driver, doc);
  assert.equal(Chase.info(car.token.id).skill, "Drive Land Vehicle");
  assert.equal(Chase.info(car.token.id).positioning.dv, 17);
  assert.equal(Chase.gapText(3), "3 sq. (13–25 m/yds)");
  assert.match(chat[0].content, /A chase is on/);

  // someone climbs in mid-chase: they join too
  const stray = person("Stop Sign");
  car.actor.flags[VAS].positions.push({ id: "s9", order: 9, skills: "Evasion", occupants: [stray.uuid] });
  await Chase.muster(combat);
  assert.ok([...combat.combatants.values()].some((c) => c.actorId === stray.id && c.initiative > 7));

  // the setting off: no one is added
  await Settings.set("chaseInitiative", false);
  const other = encounter([]);
  await Chase.start([bike.token, car.token], { combat: other });
  assert.equal(other.combatants.size, 0);
});

test("nobody in a chase has a token of their own: Initiative, the Turns and the Rounds go on all the same", async () => {
  const { Turns } = await import("../scripts/combat/turns.js");
  const { NeonRuler } = await import("../scripts/ruler/ruler.js");
  const { claw, doc, lattice, bike, car, combat } = await pursuit();
  // The system's own roll, on a stand-in for the combatant; the Turn stays whose it was.
  const cb = [...combat.combatants.values()].find((c) => c.actorId === claw.id);
  const asked = [];
  cb.initiative = null;
  cb.getInitiativeRoll = async function (formula) {
    asked.push([this.token.actor, formula]);
    return { resultTotal: 31, rollCard: "modules/cpr-neon-combat-manager/templates/chat-card.hbs" };
  };
  cb.update = async (u) => {
    Object.assign(cb, u);
    combat.turns.sort((a, b) => b.initiative - a.initiative);
  };
  assert.equal(combat.combatant.actorId, doc.id);
  await CPR.rollMissing(combat);
  assert.deepEqual(asked, [[claw, "1d10"]]);
  assert.equal(cb.initiative, 31);
  assert.equal(combat.turns[0], cb);
  assert.equal(combat.combatant.actorId, doc.id, "still Doc's Turn");
  // With a token: the system's.
  const walker = person("Walker");
  const tok = makeToken(walker);
  await combat.createEmbeddedDocuments("Combatant", [{ actorId: walker.id, tokenId: tok.id }]);
  await CPR.rollMissing(combat);
  assert.deepEqual(combat.rolled, [combat.turns.find((c) => c.actorId === walker.id).id]);
  // Everyone's Turn starts and ends, and how far they get is asked for.
  for (const c of combat.turns) {
    await Turns.turnStart(combat, c);
    await Turns.turnEnd(combat, c);
    assert.doesNotThrow(() => NeonRuler.leftFor(c, combat));
  }
  assert.equal(await Chase.muster(combat).then((r) => r.length), 0);
  totals.push(15, 19);
  await Chase.position(bike.token.id, "up");
  await Chase.position(car.token.id, "up");
  await nextRound(combat);
  assert.equal(Chase.of(combat).pending ?? false, false, "the vehicles have positioned");
  assert.ok(Chase.rideLabel(lattice, combat));
  assert.equal(await Chase.end(combat), true);
  assert.equal(Chase.of(combat), null);
});

test("a chase needs two vehicles, a GM and an encounter", async () => {
  const solo = ride("Galena", 20, []);
  const walker = makeToken(makeActor({ name: "Pedestrian" }));
  encounter([]);
  assert.equal(await Chase.start([solo.token, walker]), null);
  assert.match(notes.at(-1)[1], /at least two vehicle tokens/);
  asGM(false);
  assert.equal(await Chase.start([solo.token, ride("Shion", 40, []).token]), null);
  assert.match(notes.at(-1)[1], /Only the GM/);
});

test("Positioning: the driver rolls, and the grid moves when the Round turns", async () => {
  const { bike, car, combat } = await pursuit();
  // The Claw needs 13 and gets 11. Doc needs 17 and gets 19.
  totals.push(11, 19);
  await Chase.position(bike.token.id, "up");
  assert.match(lastCard().content, /Drive Land Vehicle: 11 against DV13 \(60 MOVE\)/);
  await Chase.position(car.token.id, "up");
  assert.deepEqual(rolled, [["Tyger Claw", "Drive Land Vehicle"], ["Doc Mags", "Drive Land Vehicle"]]);
  // nothing moves until the Round ends
  assert.equal(square(combat, car.token), 0);
  // once a Round
  assert.equal(await Chase.position(car.token.id, "keep"), null);
  assert.match(notes.at(-1)[1], /already positioned/);

  await nextRound(combat);
  assert.equal(square(combat, bike.token), 3);
  assert.equal(square(combat, car.token), 1);
  assert.equal(Chase.of(combat).round, 2);
  assert.match(lastCard().content, /Positioning: Round 1/);
  assert.match(lastCard().content, /<b>MaiMai<\/b> moves up a square \(19 against DV17, 20 MOVE\)/);
  assert.match(lastCard().content, /Kusanagi → MaiMai: 2 sq\. \(7–12 m\/yds\)/);
  assert.equal(Chase.of(combat).vehicles[car.token.id].pos, null);
});

test("the Round waits for drivers who haven't chosen; the GM can stop waiting", async () => {
  const { bike, car, combat } = await pursuit();
  await Chase.position(bike.token.id, "keep");
  await nextRound(combat);
  assert.equal(Chase.of(combat).pending, true);
  assert.equal(Chase.of(combat).round, 1);
  assert.match(lastCard().content, /Still to choose: MaiMai/);
  assert.ok(ChaseScene.status(Chase.info(car.token.id), Chase.of(combat)).includes("Hasn't positioned"), "said under its token");
  // the last choice in settles it
  await Chase.position(car.token.id, "slow");
  await settle();
  assert.equal(Chase.of(combat).pending, false);
  assert.equal(Chase.of(combat).round, 2);
  assert.equal(square(combat, car.token), -1);

  // forced: whoever hasn't chosen keeps pace
  await Chase.endRound(combat, { force: true });
  assert.equal(Chase.of(combat).round, 3);
  assert.equal(square(combat, car.token), -1);
});

test("the vehicle quickhacks bite", async () => {
  const { bike, car, combat } = await pursuit();
  // Jammed Ignition: no moving up, and no NOS
  await Conditions.add("vhJammedIgnition", car.actor);
  assert.equal(await Chase.position(car.token.id, "up"), null);
  assert.match(notes.at(-1)[1], /can't move forward/);
  assert.deepEqual(Chase.options(Chase.info(car.token.id), Chase.of(combat)).position.map((o) => o.key), ["keep", "slow"]);
  assert.ok(!Chase.options(Chase.info(car.token.id), Chase.of(combat)).maneuvers.some((m) => m.key === "nos"));
  await Conditions.remove(["vhJammedIgnition"], car.actor);

  // Throttle Surge: it can only try to move up
  await Conditions.add("vhThrottleSurge", bike.actor);
  assert.equal(await Chase.position(bike.token.id, "keep"), null);
  assert.match(notes.at(-1)[1], /full throttle/);
  totals.push(20);
  assert.deepEqual(await Chase.position(bike.token.id, "up"), { intent: "up", total: 20 });

  // Emergency Brake: no choice, back a square when the Round ends, and then it's spent
  await Conditions.add("vhEmergencyBrake", car.actor);
  assert.equal(await Chase.position(car.token.id, "keep"), null);
  assert.match(notes.at(-1)[1], /no say this Round/);
  await nextRound(combat);
  assert.equal(square(combat, car.token), -1);
  assert.equal(square(combat, bike.token), 4);
  assert.match(lastCard().content, /<b>MaiMai<\/b> drops back a square \(Emergency Brake \(hack\)\)/);
  assert.equal(Conditions.has("vhEmergencyBrake", car.actor), false);

  // Engine Kill: it coasts back every Round until the engine's restarted
  await Conditions.add("vhEngineKill", car.actor);
  totals.push(5);
  await Chase.position(bike.token.id, "up");
  await nextRound(combat);
  assert.equal(square(combat, car.token), -2);
  assert.equal(Conditions.has("vhEngineKill", car.actor), true);

  // Engine Fire: -2 to driving
  await Conditions.remove(["vhEngineKill", "vhThrottleSurge"], [car.actor, bike.actor]);
  await Conditions.add("vhEngineFire", car.actor);
  totals.push(19);
  assert.equal((await Chase.position(car.token.id, "up")).total, 17);
  assert.match(lastCard().content, /quickhacks -2/);
});

test("Steering Lock fails a Maneuver with no roll", async () => {
  const { car, combat } = await pursuit();
  await Conditions.add("vhSteeringLock", car.actor);
  const out = await Chase.maneuver(car.token.id, "close");
  assert.deepEqual(out, { ok: false, total: null, dv: 13, cost: "control" });
  assert.equal(Chase.of(combat).vehicles[car.token.id].wild, true);
  assert.deepEqual(rolled, []);
  assert.match(lastCard().content, /MaiMai fails: Pull in Close/);
  assert.match(lastCard().content, /Steering Lock/);
  assert.equal(Chase.of(combat).vehicles[car.token.id].close, false);
  // the GM drops it back from the card
  assert.match(lastCard().content, /data-ncm-action="chase-back"/);
  await Chase.click(lastCard(), { dataset: { ncmAction: "chase-back", vehicle: car.token.id } });
  assert.equal(square(combat, car.token), -1);
  // once a card
  await Chase.click(lastCard(), { dataset: { ncmAction: "chase-back", vehicle: car.token.id } });
  assert.equal(square(combat, car.token), -1);
});

test("Chase Maneuvers: NOS, PIT, Pull Ahead, Ramming, Pull in Close", async () => {
  const { bike, car, combat } = await pursuit();
  // out of reach: 3 squares
  assert.equal(await Chase.maneuver(car.token.id, "pit", bike.token.id), null);
  assert.match(notes.at(-1)[1], /1 square away/);
  // NOS: forward at once, and its one tank is spent for the day
  assert.equal(Chase.info(car.token.id).tanksLeft, 1);
  totals.push(14);
  assert.equal((await Chase.maneuver(car.token.id, "nos")).ok, true);
  assert.equal(square(combat, car.token), 1);
  assert.deepEqual(car.actor.flags[M].nos, { used: 1, at: game.time.worldTime });
  assert.equal(await Chase.maneuver(car.token.id, "nos"), null);
  assert.match(notes.at(-1)[1], /spent for the day/);
  assert.ok(!Chase.options(Chase.info(car.token.id), Chase.of(combat)).maneuvers.some((m) => m.key === "nos"));
  assert.ok(ChaseScene.status(Chase.info(car.token.id), Chase.of(combat)).includes("NOS 0/1"));
  // a day on, it has refilled itself; or the GM says it's full
  game.time.worldTime += 86400;
  assert.equal(Chase.info(car.token.id).tanksLeft, 1);
  game.time.worldTime -= 86400;
  await Chase.refill(car.token.id, combat);
  assert.equal(Chase.info(car.token.id).tanksLeft, 1);
  // a fail still kicks, and the driver Loses Control: no more Maneuvers, no Positioning this Round
  totals.push(5);
  assert.deepEqual(await Chase.maneuver(car.token.id, "nos"), { ok: false, total: 5, dv: 13, cost: "control" });
  assert.equal(square(combat, car.token), 2);
  assert.match(lastCard().content, /still kicks/);
  assert.match(lastCard().content, /Loses Control/);
  assert.match(lastCard().content, /data-ncm-action="chase-hit"/);
  assert.equal(Chase.of(combat).vehicles[car.token.id].wild, true);
  assert.equal(await Chase.maneuver(car.token.id, "close"), null);
  assert.match(notes.at(-1)[1], /out of control this Round/);
  assert.equal(await Chase.position(car.token.id, "up"), null);
  assert.deepEqual(Chase.options(Chase.info(car.token.id), Chase.of(combat)), { position: [], maneuvers: [] });
  // the GM: it hits something (ramming: 6d6, its SP 11 stops its share)
  dice.push(...Array(6).fill(4));
  await Chase.click(lastCard(), { dataset: { ncmAction: "chase-hit", vehicle: car.token.id } });
  assert.match(lastCard().content, /24 \(6d6\), 13 SDP past its SP/);
  assert.equal(car.actor.system.derivedStats.hp.value, 37);
  await Chase.endRound(combat, { force: true });
  assert.match(lastCard().content, /<b>MaiMai<\/b> is out of control/);
  assert.equal(square(combat, car.token), 2);
  assert.equal(Chase.of(combat).vehicles[car.token.id].wild, false);
  // the bike has no NOS listed (it lists nothing): a player may try, and it's the GM's call
  assert.ok(Chase.options(Chase.info(bike.token.id), Chase.of(combat)).maneuvers.some((m) => m.key === "nos"));

  // adjacent now: PIT (DV15 isn't beaten by 15, and that's control lost for the Round)
  totals.push(15, 16);
  assert.equal((await Chase.maneuver(car.token.id, "pit", bike.token.id)).ok, false);
  assert.equal(Chase.of(combat).vehicles[bike.token.id].pit, false);
  // the GM spins it out from the card, and lets it back in
  await Chase.click(lastCard(), { dataset: { ncmAction: "chase-spin", vehicle: car.token.id } });
  assert.equal(Chase.of(combat).vehicles[car.token.id].out, "crash");
  await Chase.setOut(car.token.id, null, combat);
  await Chase.endRound(combat, { force: true });
  assert.equal((await Chase.maneuver(car.token.id, "pit", bike.token.id)).ok, true);
  assert.equal(Chase.of(combat).vehicles[bike.token.id].pit, true);
  // the bike positions at 40 MOVE this Round
  assert.equal(Chase.info(bike.token.id).positioning.dv, 15);

  // Ramming: 6d6 to each side, each one's SP (11) stopping its share
  totals.push(18);
  dice.push(...Array(12).fill(3));
  assert.equal((await Chase.maneuver(car.token.id, "ram", bike.token.id)).ok, true);
  assert.match(lastCard().content, /Kusanagi takes 18 \(6d6\): 7 SDP past its SP\. MaiMai takes 18: 7 SDP/);
  assert.equal(bike.actor.system.derivedStats.hp.value, 43);
  assert.equal(car.actor.system.derivedStats.hp.value, 30);

  // Pull Ahead: a square past them
  totals.push(18, 14);
  await Chase.maneuver(car.token.id, "ahead", bike.token.id);
  assert.equal(square(combat, car.token), 4);
  await Chase.maneuver(bike.token.id, "close");
  assert.equal(Chase.of(combat).vehicles[bike.token.id].close, true);
  await Chase.endRound(combat, { force: true });
  assert.equal(Chase.of(combat).vehicles[bike.token.id].close, false);
  assert.equal(Chase.of(combat).vehicles[bike.token.id].pit, false);
});

test("an obstacle: every driver Maneuvers once", async () => {
  const { bike, car, combat } = await pursuit();
  await Chase.obstacle(13, combat);
  assert.match(lastCard().content, /Something in the road: DV13/);
  assert.ok(Chase.options(Chase.info(car.token.id), Chase.of(combat)).maneuvers[0].key === "obstacle");
  totals.push(14, 9);
  assert.equal((await Chase.maneuver(car.token.id, "obstacle")).ok, true);
  assert.equal((await Chase.maneuver(bike.token.id, "obstacle")).ok, false);
  // missed by 4: a square lost
  assert.match(lastCard().content, /Kusanagi loses ground: back 1 square/);
  assert.equal(square(combat, bike.token), 2);
  assert.equal(Chase.of(combat).vehicles[bike.token.id].wild, false);
  assert.equal(await Chase.maneuver(car.token.id, "obstacle"), null);
  assert.deepEqual(Chase.of(combat).obstacle.done.sort(), [bike.token.id, car.token.id].sort());
  await Chase.endRound(combat, { force: true });
  assert.equal(Chase.of(combat).obstacle, null);
  // missed by 5 or more: the driver Loses Control
  await Chase.obstacle(17, combat);
  totals.push(12);
  assert.equal((await Chase.maneuver(bike.token.id, "obstacle")).cost, "control");
  assert.equal(square(combat, bike.token), 2);
  assert.equal(Chase.of(combat).vehicles[bike.token.id].wild, true);
});

test("a passenger's help: the GM grants the +1, and the next Check spends it", async () => {
  const { lattice, doc, car, combat } = await pursuit();
  assert.equal(await Chase.help(doc, car.token.id, "position"), null);
  totals.push(15);
  await Chase.help(lattice, car.token.id, "position");
  assert.deepEqual(rolled.at(-1), ["Lattice", "Local Expert (Kabuki)"]);
  assert.match(lastCard().content, /Lattice shouts directions to MaiMai's driver/);
  await Chase.click(lastCard(), { dataset: { ncmAction: "chase-help", vehicle: car.token.id, what: "position" } });
  assert.equal(Chase.of(combat).vehicles[car.token.id].help.position, 1);
  totals.push(17);
  assert.equal((await Chase.position(car.token.id, "up")).total, 18);
  assert.equal(Chase.of(combat).vehicles[car.token.id].help.position, 0);
  await Chase.endRound(combat, { force: true });
  assert.equal(square(combat, car.token), 1);
});

test("the chase ends past 8 squares, and the GM puts the grid away", async () => {
  const { bike, car, combat } = await pursuit();
  await Chase.shift(bike.token.id, 5, combat);
  assert.equal(square(combat, bike.token), 8);
  totals.push(20);
  await Chase.position(bike.token.id, "up");
  await Chase.position(car.token.id, "keep");
  await nextRound(combat);
  const chase = Chase.of(combat);
  assert.equal(chase.ended, true);
  assert.equal(chase.vehicles[bike.token.id].out, "lost");
  assert.match(lastCard().content, /The chase is over/);
  assert.match(chat.at(-2).content, /<b>Kusanagi<\/b> is more than 8 squares from everyone: gone/);
  // nothing more happens to it
  assert.equal(await Chase.position(car.token.id, "up"), null);
  await nextRound(combat);
  assert.equal(Chase.of(combat).round, chase.round);
  await Chase.end(combat);
  assert.equal(Chase.of(combat), null);
});

test("the GM takes a vehicle out and adds one", async () => {
  const { bike, car, combat } = await pursuit();
  const van = ride("Columbus", 40, [person("Ganger")]);
  await Chase.add([van.token], combat);
  assert.equal(square(combat, van.token), 0);
  assert.ok([...combat.combatants.values()].some((c) => c.actor?.name === "Ganger" || game.actors.get(c.actorId)?.name === "Ganger"));
  await Chase.setOut(bike.token.id, "crash", combat);
  assert.equal(Chase.of(combat).ended, false);
  await Chase.setOut(car.token.id, "stopped", combat);
  assert.equal(Chase.of(combat).ended, true);
  await Chase.setOut(car.token.id, null, combat);
  assert.equal(Chase.of(combat).ended, false);
});

test("the Action HUD: the wheel positions and Maneuvers, the other seat helps", async () => {
  const { doc, lattice, bike, car, combat } = await pursuit();
  await Chase.shift(car.token.id, 2, combat);
  const mine = catalog(doc, { combat }).turn.filter((e) => e.key.startsWith("chase:"));
  assert.deepEqual(mine.map((e) => e.key), ["chase:position", "chase:maneuver", "chase:leap", "chase:menu"]);
  assert.match(mine[1].buttons[1].label, /NOS \(DV13, 1 of 1 tanks\)/);
  assert.deepEqual(mine[0].buttons.map((b) => b.key), ["up", "keep", "slow"].map((k) => `chase:pos:${car.token.id}:${k}`));
  assert.equal(mine[0].sub, "DV17");
  assert.deepEqual(mine[1].buttons.map((b) => b.key), [`chase:man:${car.token.id}:close:`, `chase:man:${car.token.id}:nos:`, ...["pit", "ahead", "ram"].map((k) => `chase:man:${car.token.id}:${k}:${bike.token.id}`)]);
  // the vehicle's own token carries them too
  assert.ok(catalog(car.actor, { combat }).turn.some((e) => e.key === "chase:position"));
  // a passenger gets the two ways to help
  const hers = catalog(lattice, { combat }).turn.filter((e) => e.key.startsWith("chase:"));
  assert.deepEqual(hers[0].buttons.map((b) => b.key), [`chase:help:${car.token.id}:position`, `chase:help:${car.token.id}:maneuver`]);
  // and, a square from the bike (0-6 m/yds, MOVE 5 covers 10), the leap across
  assert.deepEqual(hers[1].buttons.map((b) => [b.key, b.label]), [[`chase:leap:${car.token.id}:${bike.token.id}`, "Kusanagi (6 m/yds)"]]);
  // someone on the pavement gets nothing
  assert.deepEqual(catalog(makeActor({ name: "Bystander" }), { combat }).turn.filter((e) => e.key.startsWith("chase:")), []);

  // run from the HUD
  totals.push(18);
  await Run.action(doc, `chase:pos:${car.token.id}:up`);
  assert.deepEqual(Chase.of(combat).vehicles[car.token.id].pos, { intent: "up", total: 18 });
  assert.equal(catalog(doc, { combat }).turn.find((e) => e.key === "chase:position").sub, "Move up");

  // the setting off: no entries
  await Settings.set("chaseGrid", false);
  assert.deepEqual(catalog(doc, { combat }).turn.filter((e) => e.key.startsWith("chase:")), []);
});

test("leaps between vehicles: within MOVE, off the far end or the near one", async () => {
  const { doc, lattice, bike, car, combat } = await pursuit();
  bike.actor.flags[VAS].positions.push({ id: "back", name: "Pillion", order: 1, skills: "Evasion", occupants: [], maxOccupants: 1 });
  // 3 squares: 25 m/yds from the far end, and MOVE 5 covers 10
  assert.deepEqual(Chase.leaps(lattice, Chase.of(combat)), []);
  assert.equal(await Chase.leap(lattice, car.token.id, bike.token.id), null);
  assert.match(notes.at(-1)[1], /Kusanagi is 25 m\/yds away, and their MOVE covers 10/);
  // 2 squares: 12 from the far end is still too far; Doc Pulls in Close and it's 7
  await Chase.shift(car.token.id, 1, combat);
  assert.equal(await Chase.leap(lattice, car.token.id, bike.token.id), null);
  totals.push(14);
  await Chase.maneuver(car.token.id, "close");
  assert.deepEqual(Chase.leaps(lattice, Chase.of(combat)).map((l) => [l.to.name, l.distance]), [["Kusanagi", 7]]);
  assert.deepEqual(Chase.leaps(Chase.info(car.token.id).driver, Chase.of(combat)).map((l) => l.distance), [7], "the driver could go too");
  await Run.action(lattice, `chase:leap:${car.token.id}:${bike.token.id}`);
  assert.match(lastCard().content, /Lattice leaps to Kusanagi/);
  assert.match(lastCard().content, /7 m\/yds \(the near end of the range band/);
  assert.deepEqual(Chase.info(car.token.id).occupants.map((a) => a.name), ["Doc Mags"]);
  assert.deepEqual(Chase.info(bike.token.id).occupants.map((a) => a.name), ["Tyger Claw", "Lattice"]);
  // still the Claw's to drive, and she can't leap from where she no longer is
  assert.equal(Chase.info(bike.token.id).driver.name, "Tyger Claw");
  assert.equal(await Chase.leap(lattice, car.token.id, bike.token.id), null);
  assert.match(notes.at(-1)[1], /Only someone aboard/);
  // the driver would go too, but there's no seat left: nothing's posted
  const cards = chat.length;
  assert.equal(await Chase.leap(doc, car.token.id, bike.token.id), null);
  assert.match(notes.at(-1)[1], /Kusanagi has no free seat/);
  assert.equal(chat.length, cards);
  // with one, he goes, and no one's left at the wheel
  bike.actor.flags[VAS].positions[1].maxOccupants = 2;
  await Chase.leap(doc, car.token.id, bike.token.id);
  assert.match(lastCard().content, /No one is left at MaiMai's wheel/);
  assert.equal(Chase.info(car.token.id).driver, null);
  // someone else's character isn't yours to throw
  doc.isOwner = false;
  assert.equal(await Chase.leap(doc, bike.token.id, car.token.id), null);
  assert.match(notes.at(-1)[1], /isn't yours/);
});

test("System Override: the Netrunner drives, Interface in place of the control Skill", async () => {
  const { doc, lattice, car, combat } = await pursuit();
  await Conditions.add("vhSystemOverride", car.actor);
  // no Netrunner in its systems on the scene: no one's driving
  assert.equal(Chase.info(car.token.id).driver, null);
  assert.equal(await Chase.position(car.token.id, "up"), null);
  assert.match(notes.at(-1)[1], /No one is at the wheel/);
  const runner = person("Sp1der", [{ _id: "role", name: "Netrunner", type: "role", system: { rank: 6 } }]);
  runner.flags[M] = { hack: { links: { [car.token.id]: { total: 3, hacked: true } } } };
  makeToken(runner);
  const info = Chase.info(car.token.id);
  assert.deepEqual([info.driver, info.seat, info.skill, info.override.rank], [runner, doc, "Interface", 6]);
  assert.deepEqual([Chase.info(car.token.id).driver.name, !!Chase.info(car.token.id).override], ["Sp1der", true]);
  // the wheel is the Netrunner's on the HUD, not Doc's, and no one aboard helps
  assert.ok(catalog(runner, { combat }).turn.some((e) => e.key === "chase:position"));
  assert.ok(!catalog(doc, { combat }).turn.some((e) => e.key === "chase:position" || e.key === "chase:help"));
  assert.equal(await Chase.help(lattice, car.token.id, "position"), null);
  assert.match(notes.at(-1)[1], /A Netrunner is driving MaiMai/);
  // REF + 1d10 comes up 10, and Interface 6 goes on
  totals.push(10);
  assert.deepEqual(await Chase.position(car.token.id, "up"), { intent: "up", total: 16 });
  assert.deepEqual(rolled, [["Sp1der", "Interface"]]);
  assert.match(lastCard().content, /Interface: 16 against DV17/);
  assert.match(lastCard().content, /the Netrunner's Interface \+6/);
  // it wears off: Doc has the wheel back
  await Conditions.remove(["vhSystemOverride"], car.actor);
  assert.equal(Chase.info(car.token.id).driver, doc);
});

test("Kill Headlights: -2 to the driver's Checks in low light", async () => {
  const { car } = await pursuit();
  const real = Chase._lowLight;
  await Conditions.add("vhKillHeadlights", car.actor);
  Chase._lowLight = () => false;
  assert.equal(Chase.info(car.token.id).limits.mod, 0);
  Chase._lowLight = () => true;
  assert.equal(Chase.info(car.token.id).limits.mod, -2);
  totals.push(19);
  assert.equal((await Chase.position(car.token.id, "up")).total, 17);
  assert.match(lastCard().content, /quickhacks -2/);
  Chase._lowLight = real;
  // off the canvas there's no light to read: no penalty
  assert.equal(Chase._lowLight(null), false);
});

test("a Combat Plow rams without a scratch, and harder off the NOS", async () => {
  const { bike, car, combat } = await pursuit();
  await car.actor.createEmbeddedDocuments("Item", [{ name: "Combat Plow", type: "itemUpgrade" }]);
  await Chase.shift(car.token.id, 2, combat);
  totals.push(14, 18);
  await Chase.maneuver(car.token.id, "nos");
  dice.push(...Array(8).fill(3));
  await Chase.maneuver(car.token.id, "ram", bike.token.id);
  assert.match(lastCard().content, /Kusanagi takes 24 \(6d6\+2d6\): 13 SDP past its SP\. MaiMai's Combat Plow takes it/);
  assert.equal(bike.actor.system.derivedStats.hp.value, 37);
  assert.equal(car.actor.system.derivedStats.hp.value, 50);
});

test("a player drives only what's theirs, and the GM's cards' buttons are the GM's", async () => {
  const { claw, bike, car, combat } = await pursuit();
  asGM(false);
  claw.isOwner = false;
  assert.equal(await Chase.position(bike.token.id, "keep"), null);
  assert.match(notes.at(-1)[1], /isn't yours to drive/);
  assert.equal(await Chase.shift(car.token.id, 3, combat), null);
  assert.equal(await Chase.end(combat), null);
  assert.equal(await Chase.click({}, { dataset: { ncmAction: "chase-back", vehicle: car.token.id } }), null);
  assert.equal(square(combat, car.token), 0);
  assert.equal(Chase.mayDrive(Chase.info(bike.token.id)), false);
});

test("on the scene: the tokens stand where the chase says, and the GM drags one to move it", async () => {
  const { bike, car, combat } = await pursuit();
  // A road 64 squares long running up the map, 100 px a square; the tokens anywhere on it.
  const moved = [];
  canvas.dimensions = { size: 100, sceneWidth: 1800, sceneHeight: 6400, sceneX: 0, sceneY: 0 };
  canvas.scene.updateEmbeddedDocuments = async (type, updates, options) => {
    moved.push({ updates, options });
    for (const u of updates) Object.assign(tokens.find((t) => t.id === u._id).document, { y: u.y });
  };
  Object.assign(bike.token.document, { id: bike.token.id, x: 400, y: 3000, height: 1 });
  Object.assign(car.token.document, { id: car.token.id, x: 900, y: 900, height: 2 });
  assert.equal(await ChaseScene.layout(combat), 2);
  // The car is last: its tail at the margin, 2 squares up from the bottom. The bike is 3 squares ahead: 15 map squares further up.
  assert.deepEqual([car.token.document.y, bike.token.document.y], [6000, 4600]);
  assert.equal(moved[0].options.ncmChase, true);
  assert.equal(car.token.document.x, 900, "its lane is left alone");
  assert.equal(await ChaseScene.layout(combat), 0, "already there");

  // The chase moves: the tokens follow.
  await Chase.shift(car.token.id, 2, combat);
  assert.deepEqual([car.token.document.y, bike.token.document.y], [6000, 5600]);

  // The GM drags the bike four and a half map squares further up: that's about a chase square, and it snaps to it.
  bike.token.document.y = 5150;
  await ChaseScene.onTokenMoved(bike.token.document, { y: 5150 }, {});
  assert.equal(square(combat, bike.token), 4);
  assert.equal(bike.token.document.y, 5100);
  // Our own slide isn't read back as a drag, and a move across the road is free.
  assert.equal(await ChaseScene.onTokenMoved(bike.token.document, { y: 2000 }, { ncmChase: true }), null);
  assert.equal(await ChaseScene.onTokenMoved(bike.token.document, { x: 100 }, {}), null);
  asGM(false);
  assert.equal(await ChaseScene.onTokenMoved(bike.token.document, { y: 2000 }, {}), null, "a player's drag doesn't move the chase");
  asGM(true);

  // A chase started with no squares given reads them off the road: further up the map is further ahead.
  Object.assign(bike.token.document, { y: 3600 });
  Object.assign(car.token.document, { y: 6000 });
  assert.deepEqual(ChaseScene.squaresFor([bike.token, car.token]), { [bike.token.id]: 5, [car.token.id]: 0 });
  delete canvas.dimensions;
  delete canvas.scene.updateEmbeddedDocuments;
});

test("whose Turn it is: their vehicle, their seat, and what the seat gives them", async () => {
  const { doc, lattice, claw, bike, car, combat } = await pursuit();
  const seats = car.actor.flags[VAS].positions;
  Object.assign(seats[0], { name: "Driver's Seat", canControlWeapons: true, maxOccupants: 1 });
  Object.assign(seats[1], { name: "Passenger Seat", canControlWeapons: false, maxOccupants: 1 });
  seats.push({ id: "s2", order: 2, name: "Gunner", canControlWeapons: true, maxOccupants: 1, skills: "Heavy Weapons", occupants: [] });
  const fired = [];
  car.actor.items.set("mg", { id: "mg", name: "Onboard Machine Gun", type: "weapon", img: "mg.svg", flags: { [VAS]: { mountedPosition: "s2" } }, system: { fireModes: { autoFire: 4, suppressiveFire: true } }, createRoll: (kind, who) => (fired.push([kind, who.name]), null) });

  // The Turn tag: the combatant, and where they sit.
  const turnOf = (actor) => {
    const cb = [...combat.combatants.values()].find((c) => (c.actor ?? game.actors.get(c.actorId)) === actor);
    cb.actor ??= actor;
    combat.turn = combat.turns.indexOf(cb);
    return Chase.turn(combat);
  };
  combat.round = Math.max(1, combat.round);
  assert.deepEqual([turnOf(doc).label, turnOf(doc).role, turnOf(doc).info.id], ["Doc Mags · Driver's Seat", "drive", car.token.id]);
  assert.deepEqual([turnOf(lattice).label, turnOf(lattice).role], ["Lattice · Passenger Seat", "ride"]);
  assert.equal(turnOf(claw).info.id, bike.token.id);

  // Picking the vehicle's token gives the HUD of whoever's Turn it is aboard it; otherwise the driver's.
  turnOf(lattice);
  assert.equal(Chase.rider(car.token, combat), lattice);
  turnOf(claw);
  assert.equal(Chase.rider(car.token, combat), doc);
  assert.equal(Chase.rider({ id: "nobody" }, combat), null);
  assert.equal(Chase.rideToken(lattice, combat), car.token);
  assert.equal(Chase.rideToken(car.actor, combat), null, "a vehicle rides nothing");

  // A passenger: help the driver, and the free Gunner seat to move to. No gun yet.
  const keys = (actor) => catalog(actor, { combat }).turn.filter((e) => e.key.startsWith("chase:")).map((e) => e.key);
  assert.deepEqual(keys(lattice), ["chase:help", "chase:seat", "chase:menu"]);
  assert.deepEqual(catalog(lattice, { combat }).turn.find((e) => e.key === "chase:seat").buttons.map((b) => [b.key, b.label]), [[`chase:seat:${car.token.id}:s2`, "To: Gunner"]]);
  await Run.action(lattice, `chase:seat:${car.token.id}:s2`);
  assert.match(lastCard().content, /Lattice moves to MaiMai's Gunner/);
  assert.equal(Chase.seatOf(car.actor, lattice).id, "s2");
  assert.equal(turnOf(lattice).role, "gun");

  // In the Gunner's seat: the mounted gun, fired with her own Skill.
  const gun = catalog(lattice, { combat }).turn.find((e) => e.key === "chase:gun:mg");
  assert.deepEqual([gun.label, gun.sub], ["Onboard Machine Gun", "mounted on MaiMai"]);
  assert.deepEqual(gun.buttons.map((b) => b.key.split(":").pop()), ["attack", "autofire", "suppressive", "damage"]);
  await Run.action(lattice, `chase:fire:${car.token.id}:mg:autofire`);
  await Run.action(lattice, `chase:fire:${car.token.id}:mg:damage`);
  assert.deepEqual(fired, [["autofire", "Lattice"], ["damage", "Lattice"]]);
  // It isn't the driver's to fire, and a full seat can't be taken.
  assert.equal(await Chase.fire(doc, car.token.id, "mg"), null);
  assert.equal(await Chase.changeSeat(doc, car.token.id, "s2"), null);
  assert.ok(!keys(doc).includes("chase:gun:mg"));

  // The driver slides over: no one's at the wheel.
  await Chase.changeSeat(doc, car.token.id, "s1");
  assert.equal(Chase.seatOf(car.actor, doc).id, "s1");
  assert.match(lastCard().content, /No one is left at MaiMai's wheel/);
});

test("drawn on the map: range bands from whoever's Turn it is, each vehicle's Round, the Turn tag", async () => {
  const { lattice, bike, car, combat } = await pursuit();
  car.actor.flags[VAS].positions[1].name = "Passenger Seat";
  const made = [];
  class Node {
    constructor(...a) { this.args = a; this.children = []; this.anchor = { set() {} }; this.position = { set: (x, y) => Object.assign(this, { x, y }) }; made.push(this); }
    addChild(c) { this.children.push(c); return c; }
    destroy() { this.gone = true; }
    lineStyle() { return this; }
    moveTo() { return this; }
    lineTo() { return this; }
    drawRoundedRect(...r) { this.rect = r; return this; }
  }
  globalThis.PIXI = { Container: Node, Graphics: Node, Text: Node };
  canvas.ready = true;
  canvas.interface = new Node();
  canvas.dimensions = { size: 100, sceneWidth: 1800, sceneHeight: 6400, sceneX: 0, sceneY: 0 };
  Object.assign(bike.token, { w: 100, h: 100 });
  Object.assign(car.token, { w: 200, h: 200 });
  Object.assign(bike.token.document, { id: bike.token.id, x: 400, y: 4600, height: 1 });
  Object.assign(car.token.document, { id: car.token.id, x: 200, y: 6000, height: 2 });
  const cb = [...combat.combatants.values()].find((c) => (c.actor ?? game.actors.get(c.actorId)) === lattice);
  cb.actor ??= lattice;
  combat.turn = combat.turns.indexOf(cb);
  combat.round = Math.max(1, combat.round);
  made.length = 0;
  ChaseScene.draw();
  const texts = made.filter((n) => typeof n.args[0] === "string").map((n) => n.args[0]);
  assert.ok(texts.includes("▶ Lattice · Passenger Seat"), "the Turn tag, over her vehicle");
  assert.ok(texts.includes("13–25 m"), "the bike's band, measured from the car");
  assert.ok(texts.includes("▶ here"), "the car's own band");
  assert.ok(texts.some((t) => /NOS 1\/1/.test(t)), "the car's tanks under it");
  assert.ok(made.some((n) => n.rect && n.rect[0] === 194), "a frame round the vehicle whose Turn it is");
  assert.equal(Chase.rideLabel(lattice, combat), "MaiMai · Passenger Seat");
  assert.equal(Chase.rideLabel(car.actor, combat), null);
  // No chase: the drawing is taken away.
  const layer = canvas.interface.ncmChase;
  await Chase.end(combat);
  ChaseScene.draw();
  assert.ok(layer.gone && !canvas.interface.ncmChase);
  delete globalThis.PIXI;
  delete canvas.interface;
  delete canvas.dimensions;
  canvas.ready = false;
});

test("an attack between two vehicles in a chase is at the band's range", async () => {
  const { Dv } = await import("../scripts/arsenal/dv.js");
  const { bike, car, combat } = await pursuit();
  Object.assign(bike.token, { center: { x: 1750, y: 450 } });
  Object.assign(car.token, { center: { x: 300, y: 1000 } });
  assert.equal(Dv.distance(car.token, bike.token), 25, "3 squares: 13-25 m/yds, wherever the tokens stand");
  totals.push(14);
  await Chase.maneuver(car.token.id, "close");
  assert.equal(Dv.distance(bike.token, car.token), 13, "Pulled in Close");
  await Chase.end(combat);
  assert.notEqual(Dv.distance(car.token, bike.token), 25, "no chase: measured on the map again");
});

test("aboard a vehicle outside a chase: the wheel's NOS, ramming, spike strips and locks; a seat's gun; a suit's built-in weapons", async () => {
  const { Rides, driverKit, securityDv, ramFormula, stripsLeft, LOCK_FLAG } = await import("../scripts/chase/rides.js");
  assert.deepEqual(driverKit(["NOS", "NOS", "Combat Plow", "Deployable Spike Strip", "Security Upgrade (Advanced)", "Heavy Chassis"]), { nos: 2, plow: true, strips: 1, security: 21 });
  assert.deepEqual([securityDv(["Security Upgrade"]), securityDv(["Security Upgrade (Complex)"]), securityDv(["NOS"])], [15, 17, null]);
  assert.deepEqual([ramFormula(), ramFormula({ plow: true }), ramFormula({ plow: true, nos: true }), ramFormula({ nos: true })], ["6d6", "6d6", "8d6", "6d6"]);

  const doc = person("Doc Mags", [{ _id: "dlv", name: "Drive Land Vehicle", type: "skill", system: { level: 5, stat: "ref" } }]);
  const lattice = person("Lattice");
  const up = (id, name) => ({ _id: id, name, type: "itemUpgrade", flags: { [VAS]: { mounted: true } } });
  const car = ride("Combat Cab", 20, [doc, lattice], { items: [up("n1", "NOS"), up("n2", "NOS"), up("cp", "Combat Plow"), up("ss", "Deployable Spike Strip"), up("su", "Security Upgrade (Complex)")] });
  const other = ride("Kusanagi", 60, [person("Tyger Claw")]);
  Object.assign(car.actor.flags[VAS].positions[0], { name: "Driver's Seat" });
  Object.assign(car.actor.flags[VAS].positions[1], { name: "Passenger Seat" });
  const fired = [];
  car.actor.items.set("mg", { id: "mg", name: "Onboard Machine Gun", type: "weapon", img: "mg.svg", flags: { [VAS]: { mountedPosition: "s0" } }, system: { fireModes: { autoFire: 4, suppressiveFire: true } }, createRoll: (kind, who) => (fired.push([kind, who.name]), null) });
  game.combat = null;

  // Who's aboard what, and who a vehicle's token stands for.
  assert.deepEqual(Rides.aboard(doc).map((r) => [r.token.name, r.seat.name, r.driving]), [["Combat Cab", "Driver's Seat", true]]);
  assert.deepEqual(Rides.aboard(lattice).map((r) => r.driving), [false]);
  assert.deepEqual(Rides.aboard(makeActor({ name: "Bystander" })), []);
  assert.equal(Rides.rider(car.token), doc);
  assert.equal(Rides.rider({ actor: makeActor({ name: "Bystander" }) }), null);

  // The driver's entries: the gun on their seat, the wheel, the NewDash, the sheet. The passenger: only the sheet.
  const mine = catalog(doc).turn.filter((e) => e.key.startsWith("ride:"));
  assert.deepEqual(mine.map((e) => e.key), ["ride:gun:mg", "ride:wheel", `ride:dash:${car.token.id}`, `ride:sheet:${car.token.id}`]);
  assert.deepEqual(mine[1].buttons.map((b) => b.key.split(":")[1]), ["nos", "ram", "strip", "lock"]);
  assert.match(mine[1].buttons[0].label, /2 of 2 tanks/);
  assert.match(mine[1].buttons[1].label, /Combat Plow/);
  assert.deepEqual(catalog(lattice).turn.filter((e) => e.key.startsWith("ride:")).map((e) => e.key), [`ride:sheet:${car.token.id}`]);

  // The gun, with the driver's own Skill.
  await Run.action(doc, `ride:fire:${car.token.id}:mg:autofire`);
  assert.deepEqual(fired, [["autofire", "Doc Mags"]]);
  assert.equal(await Rides.fire(lattice, car.token.id, "mg"), null, "not on her seat");

  // NOS: a tank spent, and said.
  await Run.action(doc, `ride:nos:${car.token.id}`);
  assert.match(lastCard().content, /fires its NOS/);
  assert.match(lastCard().content, /1 of 2 tanks left/);
  assert.equal(car.actor.flags[M].nos.used, 1);
  assert.equal(await Rides.nos(lattice, car.token.id), null, "only the driver");
  await Rides.nos(doc, car.token.id);
  assert.equal(await Rides.nos(doc, car.token.id), null, "both tanks gone");

  // Ramming: a card with the roll to make, for the target only (the plow spares the cab).
  game.user.targets = new Set([other.token]);
  const ram = await Rides.ram(doc, car.token.id);
  assert.deepEqual(ram, { formula: "6d6", targets: [other.token.id] });
  assert.match(lastCard().content, /ride-damage/);
  assert.match(lastCard().content, new RegExp(`data-targets="${other.token.id}"`));
  car.actor.items.delete("cp");
  assert.deepEqual((await Rides.ram(doc, car.token.id)).targets, [other.token.id, car.token.id], "no plow: both sides");
  // The damage button rolls it as ordinary damage (armor soaks it), with a card to apply from.
  dice.push(3, 3, 3, 3, 3, 3);
  const rolled = await Cards._click(lastCard(), { dataset: { ncmAction: "ride-damage", title: "Ramming", formula: "6d6", targets: other.token.id, actor: doc.uuid } }, null);
  assert.equal(rolled.total, 18);

  // A spike strip, and the locks.
  await Run.action(doc, `ride:strip:${car.token.id}`);
  assert.match(lastCard().content, /DV17/);
  assert.match(lastCard().content, /data-formula="4d6"/);
  // One install, one strip: it's gone until it's reloaded.
  assert.match(lastCard().content, /0 of 1 strips left/);
  assert.equal(car.actor.flags[M].strips.used, 1);
  const wheel = () => catalog(doc).turn.find((e) => e.key === "ride:wheel").buttons;
  assert.equal(wheel().find((b) => b.key.startsWith("ride:strip:")).off, true);
  assert.match(wheel().find((b) => b.key.startsWith("ride:restrip:")).label, /10eb/);
  const cards = chat.length;
  assert.equal(await Rides.strip(doc, car.token.id), null, "none left");
  assert.equal(chat.length, cards);
  await Run.action(doc, `ride:restrip:${car.token.id}`);
  assert.equal(car.actor.flags[M].strips.used, 0);
  assert.match(lastCard().content, /spike strips are reloaded/);
  assert.equal(wheel().find((b) => b.key.startsWith("ride:strip:")).off, false);
  assert.ok(!wheel().some((b) => b.key.startsWith("ride:restrip:")));
  assert.deepEqual([stripsLeft(2, 0), stripsLeft(2, 1), stripsLeft(2, 5), stripsLeft(0, 0)], [2, 1, 0, 0]);
  assert.equal(await Rides.lock(doc, car.token.id), true);
  assert.equal(car.actor.flags[M][LOCK_FLAG], true);
  assert.match(lastCard().content, /DV17 Electronics\/Security Tech/);
  assert.equal(await Rides.lock(doc, car.token.id), false);
  game.user.targets = new Set();

  // A suit: its pilot fires the weapon built into its installed cyberware.
  const pilot = person("Pilot");
  const suit = ride("Arasaka Standard-C", 6, [pilot], { skills: "Evasion, Heavy Weapons", items: [] });
  suit.actor.items.set("arm", { id: "arm", name: "Popup Grenade Launcher", type: "cyberware", img: "gl.svg", flags: { [VAS]: { installed: true } }, system: { isWeapon: true, isInstalled: true, fireModes: {} }, createRoll: (kind, who) => (fired.push([kind, who.name]), null) });
  suit.actor.items.set("eye", { id: "eye", name: "Cybereye", type: "cyberware", flags: { [VAS]: { installed: true } }, system: { isInstalled: true } });
  const hers = catalog(pilot).turn.filter((e) => e.key.startsWith("ride:"));
  assert.deepEqual(hers.map((e) => e.key), ["ride:gun:arm", "ride:wheel", `ride:dash:${suit.token.id}`, `ride:sheet:${suit.token.id}`]);
  await Run.action(pilot, `ride:fire:${suit.token.id}:arm:attack`);
  assert.deepEqual(fired.at(-1), ["attack", "Pilot"]);
});

test("a card's button goes through the cards' dispatcher", async () => {
  const { car, combat } = await pursuit();
  totals.push(3);
  await Chase.maneuver(car.token.id, "close");
  await Cards._click(lastCard(), { dataset: { ncmAction: "chase-back", vehicle: car.token.id, actor: Chase.info(car.token.id).driver.uuid } }, null);
  assert.equal(square(combat, car.token), -1);
});

test("an ordinary combat update isn't cancelled, and every string exists", async () => {
  const { combat } = await pursuit();
  assert.notEqual(callHook("updateCombat", combat, { turn: 1 }), false);
  assert.deepEqual([...missingKeys].filter((k) => k.includes(".Chase.")), []);
  CPR.skillCheck = realCheck;
});
