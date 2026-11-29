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

test("the grid as drawn: the front first, a square of slack either end", () => {
  const chase = Rules.create("c1", [{ id: "a", square: 0 }, { id: "b", square: 2 }, { id: "c", square: 2 }]);
  assert.deepEqual(Rules.squares(chase).map((s) => [s.square, s.ids]), [[3, []], [2, ["b", "c"]], [1, []], [0, ["a"]], [-1, []]]);
  assert.deepEqual(Rules.squares(Rules.create("c2", [])), []);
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
      const cb = { id: `cbx${combat.turns.length}`, actorId: data.actorId, tokenId: data.tokenId, actor: game.actors.get(data.actorId) ?? null, initiative: null, flags: {} };
      combat.combatants.set(cb.id, cb);
      combat.turns.push(cb);
    }
  };
  combat.rolled = [];
  combat.rollInitiative = async (ids) => {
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
  assert.equal(combat.rolled.length, 2);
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
  assert.ok([...combat.combatants.values()].some((c) => c.actorId === stray.id && c.initiative === 10));

  // the setting off: no one is added
  await Settings.set("chaseInitiative", false);
  const other = encounter([]);
  await Chase.start([bike.token, car.token], { combat: other });
  assert.equal(other.combatants.size, 0);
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
  assert.equal(Chase.context(combat).rows.find((r) => r.id === car.token.id).waiting, true);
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
  assert.match(Chase.context(combat).rows.find((r) => r.id === car.token.id).nos, /NOS 0\/1/);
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
  assert.deepEqual(mine.map((e) => e.key), ["chase:position", "chase:maneuver", "chase:leap", "chase:open"]);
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
  assert.deepEqual(Chase.context(combat).rows.find((r) => r.id === car.token.id).leapers.map((l) => l.label), ["Doc Mags to Kusanagi (7 m/yds)", "Lattice to Kusanagi (7 m/yds)"]);
  await Run.action(lattice, `chase:leap:${car.token.id}:${bike.token.id}`);
  assert.match(lastCard().content, /Lattice leaps to Kusanagi/);
  assert.match(lastCard().content, /7 m\/yds \(the near end of the range band/);
  assert.deepEqual(Chase.info(car.token.id).occupants.map((a) => a.name), ["Doc Mags"]);
  assert.deepEqual(Chase.info(bike.token.id).occupants.map((a) => a.name), ["Tyger Claw", "Lattice"]);
  // still the Claw's to drive, and she can't leap from where she no longer is
  assert.equal(Chase.info(bike.token.id).driver.name, "Tyger Claw");
  assert.equal(await Chase.leap(lattice, car.token.id, bike.token.id), null);
  assert.match(notes.at(-1)[1], /Only someone aboard/);
  // the driver goes too: no one's left at the wheel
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
  assert.match(Chase.context(combat).rows.find((r) => r.id === car.token.id).driver, /Sp1der \(System Override\)/);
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
  assert.equal(Chase.context(combat).rows.find((r) => r.id === bike.token.id).position.length, 0);
});

test("the window's context, its template and the card button's route", async () => {
  const { bike, car, combat } = await pursuit();
  await Conditions.add("vhSteeringLock", bike.actor);
  car.actor.system.derivedStats.hp.value = 20;
  const ctx = Chase.context(combat);
  assert.deepEqual(ctx.squares.map((s) => s.vehicles.map((v) => v.name)), [[], ["Kusanagi"], [], [], ["MaiMai"], []]);
  const row = ctx.rows.find((r) => r.id === car.token.id);
  assert.deepEqual([row.driver, row.speed, row.dv, row.damaged], ["Doc Mags", 15, 21, true]);
  assert.deepEqual(row.gaps.map((g) => [g.name, g.text, g.ahead]), [["Kusanagi", "3 sq. (13–25 m/yds)", true]]);
  assert.deepEqual(ctx.rows.find((r) => r.id === bike.token.id).hacks.map((h) => h.name), ["Steering Lock (hack)"]);
  assert.deepEqual(row.helpers.map((h) => h.name), ["Lattice"]);
  const html = await foundry.applications.handlebars.renderTemplate(`modules/${M}/templates/chase.hbs`, ctx);
  assert.match(html, /data-vehicle="vt\d+"/);
  assert.match(html, /data-action="position" data-intent="up"/);
  assert.match(html, /Steering Lock \(hack\)/);
  assert.match(await foundry.applications.handlebars.renderTemplate(`modules/${M}/templates/chase.hbs`, Chase.context(null)), /No chase is running/);

  // a card's button goes through the cards' dispatcher
  await Conditions.remove(["vhSteeringLock"], bike.actor);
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
