/** Where vehicles come from: Neon Vehicles' API, the older sheet's flags, or neither. And a chase with no one at the wheel. */
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { makeActor, makeCombat, registerSettings, asGM, missingKeys, notes, chat, registry, callHook, settle } from "./helpers/foundry.mjs";

const M = "cpr-neon-combat-manager";
const NV = "cpr-neon-vehicles";
const OLD = "mmutons-cyberpunk-red-vas";
await registerSettings();
const { Vehicles } = await import("../scripts/vehicle-source.js");
const { Chase } = await import("../scripts/chase/chase.js");
const { Hack } = await import("../scripts/hack/hack.js");
const Rules = await import("../scripts/chase/rules.js");
const { weaponsOf } = await import("../scripts/hover/hover-facts.js");

Chase.init();

const tokens = [];
globalThis.canvas = { scene: { id: "scene1" }, tokens: { placeables: tokens, controlled: [], get: (id) => tokens.find((t) => t.id === id) ?? null } };

const person = (name) => {
  const actor = makeActor({ name });
  registry.set(actor.uuid, actor);
  return actor;
};
const position = (id, order, name, occupants = [], more = {}) => ({ id, order, name, skills: "", occupants: occupants.map((p) => p.uuid), maxOccupants: 1, ...more });
const oldCar = (positions, items = [], more = {}) => {
  const actor = makeActor({ name: "Quadra", type: "mook", system: { stats: { move: { value: 20 } }, derivedStats: { hp: { value: 50, max: 50 } } }, ...more }, items);
  actor.flags[OLD] = { positions };
  return actor;
};
const token = (actor) => {
  const tok = { id: `t-${actor.id}`, name: actor.name, x: 0, y: 0, actor, document: { id: `t-${actor.id}`, texture: {} } };
  tokens.push(tok);
  return tok;
};

/** A stand-in for Neon Vehicles: seats kept in a Map, calls written down. */
function neonVehicles(cars) {
  const calls = [];
  const seats = (v) => cars.get(v) ?? [];
  const api = {
    version: 1,
    isVehicle: (v) => cars.has(v), isManaged: (v) => cars.has(v) && !v.flags[OLD], seats,
    kind: () => "suit",
    driver: (v) => registry.get(seats(v).find((s) => s.drives && s.crew.length)?.crew[0]) ?? null,
    guns: (v, { seat = null } = {}) => [...v.items].filter((i) => i.type === "weapon").map((item) => ({ id: item.id, item, seat: "d", builtIn: false })).filter((g) => !seat || g.seat === seat),
    get: (v) => (cars.has(v) ? { sdp: { value: 30, max: 60 }, move: 25, crewLocked: !!v.locked } : null),
    can: (user, action) => (calls.push(["can", action]), { ok: true }),
    seat: async (p, v, id) => {
      calls.push(["seat", p.name, v.name, id]);
      for (const list of cars.values()) for (const s of list) s.crew = s.crew.filter((u) => u !== p.uuid);
      const s = seats(v).find((x) => x.id === id);
      s.crew.push(p.uuid);
      return { ok: true, seat: id };
    },
    leave: async (p, { vehicle }) => (calls.push(["leave", p.name, vehicle.name]), { ok: true }),
    damageGlass: async (v, id, n) => (calls.push(["glass", id, n]), { ok: true }),
    fire: async () => ({ ok: false, reason: "seatDoesNotFire", message: "That seat fires nothing." })
  };
  game.modules.set(NV, { id: NV, active: true, api });
  return calls;
}
const view = (id, crew = [], more = {}) => ({ id, name: id, kind: "custom", places: 1, free: 1 - crew.length, drives: false, fires: false, skills: [], glass: { fitted: false, hp: 0, max: 0 }, crew: crew.map((p) => p.uuid), guns: [], ...more });

beforeEach(() => {
  asGM(true);
  notes.length = chat.length = 0;
  tokens.length = 0;
  Chase._wheel.clear();
});
afterEach(() => {
  game.modules.delete(NV);
  game.modules.delete(OLD);
  game.combat = null;
  assert.deepEqual([...missingKeys], []);
});

/* ---------------------------------------- */

test("neither module nor their data: no seats, no crew, no driver, and nothing thrown", async () => {
  const rico = person("Rico");
  for (const actor of [null, undefined, rico]) {
    assert.equal(Vehicles.isVehicle(actor), false);
    assert.deepEqual([Vehicles.seats(actor), Vehicles.crew(actor), Vehicles.guns(actor, "x"), Vehicles.upgrades(actor), Vehicles.freeSeats(actor, rico)], [[], [], [], [], []]);
    assert.deepEqual([Vehicles.driver(actor), Vehicles.seatOf(actor, rico), Vehicles.kind(actor), Vehicles.facts(actor)], [null, null, null, null]);
  }
  assert.equal((await Vehicles.move(rico, makeActor({ name: "Crate" }))).ok, false);
  assert.equal((await Vehicles.leave(rico, makeActor({ name: "Crate" }))).ok, false);
  assert.equal(await Vehicles.fire(rico, { id: "x" }, { vehicle: rico }), null, "the caller rolls");
  // A Neon Hub vehicle is one without any seats.
  const boat = makeActor({ name: "Boat" });
  boat.flags["cpr-neon-hub"] = { vehicle2070: { kind: "sea" } };
  assert.equal(Vehicles.isVehicle(boat), true);
  assert.equal(Vehicles.kind(boat), "sea");
  // On, but with no API to ask (it's switched itself off): as if it weren't there.
  game.modules.set(NV, { id: NV, active: true, api: undefined });
  assert.equal(Vehicles.active(), false);
  assert.deepEqual(Vehicles.seats(rico), []);
});

test("only the older sheet's data: seats in order, who drives, what's mounted", () => {
  const [rico, vee] = [person("Rico"), person("Vee")];
  const car = oldCar([
    position("back", 2, "Back Seat", [vee], { maxOccupants: 2 }),
    position("drv", 0, "Driver's Seat", [rico], { skills: "Drive Land Vehicle, Evasion", bulletproofGlass: true, glassHpMax: 15 }),
    position("gun", 1, "Gunner", [], { canControlWeapons: true })
  ], [
    { _id: "mg", name: "MG", type: "weapon", flags: { [OLD]: { mountedPosition: "gun" } }, system: {} },
    { _id: "nos", name: "NOS", type: "itemUpgrade" },
    { _id: "plow", name: "Combat Plow", type: "itemUpgrade", flags: { [OLD]: { mounted: false } } }
  ]);
  assert.deepEqual(Vehicles.seats(car).map((s) => [s.id, s.drives, s.fires, s.free]), [["drv", true, false, 0], ["gun", false, true, 1], ["back", false, false, 1]]);
  assert.deepEqual(Vehicles.seats(car)[0].skills, ["Drive Land Vehicle", "Evasion"]);
  assert.deepEqual(Vehicles.seats(car)[0].glass, { fitted: true, hp: 15, max: 15 }, "no HP kept: whole");
  assert.equal(Vehicles.driver(car), rico);
  assert.deepEqual(Vehicles.crew(car).map((p) => [p.name, p.seatName, p.driver]), [["Rico", "Driver's Seat", true], ["Vee", "Back Seat", false]]);
  assert.deepEqual(Vehicles.guns(car, "gun").map((i) => i.name), ["MG"]);
  assert.deepEqual(Vehicles.upgrades(car).map((i) => i.name), ["NOS"], "mounted until it's taken off");
  assert.deepEqual(Vehicles.freeSeats(car, vee).map((s) => s.id), ["gun"]);
  assert.equal(Vehicles.kind(car), "land");
  // Hover info names a mounted gun, equipped or not.
  assert.deepEqual(weaponsOf(car).map((w) => w.name), ["MG"]);
});

test("the older sheet's empty wheel: a passenger isn't driving; with no seat that says it drives, the first is the wheel", () => {
  const vee = person("Vee");
  const empty = oldCar([position("drv", 0, "Driver's Seat"), position("back", 1, "Back Seat", [vee])]);
  assert.equal(Vehicles.driver(empty), null);
  assert.equal(Hack.driver(empty), null);
  assert.deepEqual(Hack.occupants(empty), [vee]);
  assert.equal(Vehicles.driver(oldCar([position("a", 0, "Seat 1", [vee]), position("b", 1, "Seat 2")])), vee);
  assert.equal(Vehicles.driver(oldCar([position("a", 0, "Seat 1"), position("b", 1, "Seat 2", [vee])])), null);
  // A co-pilot flies when the pilot's seat is empty.
  assert.equal(Vehicles.driver(oldCar([position("a", 0, "Pilot"), position("b", 1, "Co-Pilot", [vee])])), vee);
});

test("changing the older sheet's data: the GM's client only, in its own flags, with room", async () => {
  const [rico, vee] = [person("Rico"), person("Vee")];
  const car = oldCar([position("drv", 0, "Driver's Seat", [rico], { bulletproofGlass: true, glassHpMax: 15, glassHp: 15 }), position("back", 1, "Back Seat")]);
  const van = oldCar([position("drv", 0, "Driver's Seat"), position("back", 1, "Back Seat", [vee])]);
  asGM(false);
  assert.equal((await Vehicles.move(rico, car, "back")).reason, "gmOnly");
  asGM(true);
  assert.equal((await Vehicles.move(rico, car, "back")).ok, true);
  assert.deepEqual(car.flags[OLD].positions.map((p) => p.occupants), [[], [rico.uuid]]);
  assert.equal((await Vehicles.move(rico, van, "back")).reason, "full");
  assert.equal((await Vehicles.move(rico, van, "nope")).reason, "noSeat");
  // Only the driver's seat is free: that one, and out of the car.
  assert.equal((await Vehicles.move(rico, van, null, { from: car })).ok, true);
  assert.equal(Vehicles.seatOf(van, rico).id, "drv");
  assert.equal(Vehicles.seatOf(car, rico), null);
  assert.equal((await Vehicles.setGlass(car, "drv", 4)).ok, true);
  assert.equal(car.flags[OLD].positions[0].glassHp, 4);
  assert.equal((await Vehicles.leave(rico, van)).ok, true);
  assert.deepEqual(Vehicles.crew(van).map((p) => p.name), ["Vee"]);
});

test("a record Neon Vehicles left behind is read with the module off, and wins over older data that isn't in use", async () => {
  const [rico, vee] = [person("Rico"), person("Vee")];
  const car = oldCar([position("drv", 0, "Driver's Seat", [vee])], [{ _id: "nos", name: "NOS", type: "itemUpgrade", flags: { [NV]: { fitted: false } } }]);
  car.flags[NV] = { vehicle: { v: 1, kind: "sea", seats: [{ id: "helm", name: "Helm", kind: "driver", places: 1, drives: true, skills: ["Pilot Sea Vehicle"], glass: { fitted: true, hp: 30, max: 30 }, crew: [rico.uuid] }] } };
  assert.equal(Vehicles.driver(car), rico);
  assert.equal(Vehicles.kind(car), "sea");
  assert.deepEqual(Vehicles.upgrades(car), []);
  assert.equal((await Vehicles.setGlass(car, "helm", 12)).ok, true);
  assert.equal(car.flags[NV].vehicle.seats[0].glass.hp, 12);
  // The older sheet still on: it's the one in use.
  game.modules.set(OLD, { id: OLD, active: true });
  assert.equal(Vehicles.driver(car), vee);
});

test("Neon Vehicles on: its API answers and does the changing", async () => {
  const [rico, vee] = [person("Rico"), person("Vee")];
  const car = makeActor({ name: "Quadra" }, [{ _id: "mg", name: "MG", type: "weapon", system: {} }, { _id: "nos", name: "NOS", type: "itemUpgrade", flags: { [NV]: { fitted: true } } }, { _id: "x", name: "Stowed", type: "itemUpgrade", flags: { [NV]: { fitted: false } } }]);
  car.flags[NV] = { vehicle: { v: 1, kind: "suit", seats: [] } };
  const van = makeActor({ name: "Van" });
  van.flags[NV] = { vehicle: { v: 1, kind: "land", seats: [] } };
  const cars = new Map([[car, [view("d", [rico], { drives: true, glass: { fitted: true, hp: 15, max: 15 } }), view("p", [vee])]], [van, [view("vd", [], { drives: true }), view("vp")]]]);
  const calls = neonVehicles(cars);
  assert.equal(Vehicles.active(), true);
  assert.equal(Vehicles.driver(car), rico);
  assert.equal(Vehicles.kind(car), "suit");
  assert.deepEqual(Vehicles.crew(car).map((p) => [p.name, p.driver]), [["Rico", true], ["Vee", false]]);
  assert.deepEqual(Vehicles.upgrades(car).map((i) => i.name), ["NOS"]);
  assert.deepEqual(Vehicles.facts(car), { sdp: { value: 30, max: 60 }, move: 25 });
  await Vehicles.setGlass(car, "d", 6);
  await Vehicles.move(vee, van, null, { from: car });
  assert.deepEqual(calls, [["glass", "d", 9], ["seat", "Vee", "Van", "vp"]], "one step, to a seat that doesn't drive");
  // A refusal's own words reach the user; a closed dialog says nothing.
  const fired = await Vehicles.fire(rico, car.items.get("mg"), { vehicle: car });
  assert.equal(Vehicles.tell(fired), null);
  assert.match(notes.at(-1)[1], /That seat fires nothing/);
  const n = notes.length;
  Vehicles.tell({ ok: false, reason: "cancelled" });
  assert.equal(notes.length, n);
  // A player asking for someone else's character, or into a crew the GM has locked, is refused.
  const player = { id: "p", isGM: false };
  rico.testUserPermission = () => false;
  vee.testUserPermission = () => true;
  assert.equal(Vehicles.mayMove(player, rico, car).reason, "notYours");
  assert.equal(Vehicles.mayMove(player, vee, van, car).ok, true);
  car.locked = true;
  assert.equal(Vehicles.mayMove(player, vee, van, car).reason, "locked");
});

test("a change is told once, whichever way it comes; an update to something else isn't", async () => {
  const seen = [];
  Vehicles.onChange((v) => seen.push(v.name));
  const car = oldCar([]);
  callHook("updateActor", car, { flags: { [NV]: {} } });
  callHook(`${NV}.crewChanged`, car, {});
  callHook("updateActor", car, { flags: { other: {} } });
  await settle();
  assert.deepEqual(seen, ["Quadra"]);
  callHook("updateActor", car, { flags: { [`-=${OLD}`]: null } });
  await settle();
  callHook("updateToken", { actor: car }, { delta: { flags: { [OLD]: { positions: [] } } } });
  await settle();
  assert.equal(seen.length, 3);
});

/* ---------------------------------------- */
/*  A chase with no driver                  */
/* ---------------------------------------- */

test("a driverless vehicle holds its square at the end of the Round, unless its Positioning was in", () => {
  const chase = Rules.create("c", [{ id: "a", square: 3 }, { id: "b", square: 0 }]);
  const infos = { a: { move: 20, driver: false }, b: { move: 20, driver: true } };
  chase.vehicles.b.pos = { intent: "keep", total: null };
  assert.deepEqual(Rules.waiting(chase, infos), [], "nobody to wait for");
  const out = Rules.resolveRound(chase, infos);
  assert.equal(out.moves.find((m) => m.id === "a").why, "noDriver");
  assert.equal(out.chase.vehicles.a.square, 3);
});

test("a chase with no one at a wheel: the GM hears of it, and the Round goes on", async () => {
  const [rico, vee, claw] = [person("Rico"), person("Vee"), person("Claw")];
  const car = token(oldCar([position("drv", 0, "Driver's Seat"), position("back", 1, "Back Seat", [vee])]));
  const bike = token(oldCar([position("drv", 0, "Rider", [claw]), position("back", 1, "Pillion", [rico])], [], { name: "Kusanagi" }));
  const combat = makeCombat([vee]);
  combat.createEmbeddedDocuments = async () => {};
  combat.rollInitiative = async () => {};
  game.combat = combat;
  await Chase.start([car, bike], { squares: { [bike.id]: 1 }, combat });
  assert.ok(notes.some((n) => /No one is at the wheel of: Quadra/.test(n[1])));
  assert.equal(Chase.info(car.id).driver, null);
  assert.equal(await Chase.help(vee, car.id, "maneuver"), null, "nobody to help");
  assert.match(notes.at(-1)[1], /No one is at the wheel of Quadra/);
  assert.equal(await Chase.position(car.id, "up"), null);
  // An obstacle names it for the GM.
  await Chase.obstacle(13, combat);
  assert.match(chat.at(-1).content, /No one at the wheel to steer clear: Quadra/);
  // The biker gets off the wheel: the GM's told, once.
  chat.length = 0;
  Chase._seeWheels();
  await Vehicles.leave(claw, bike.actor);
  await Chase.wheels(combat);
  await Chase.wheels(combat);
  const told = chat.filter((c) => /No one is at Kusanagi's wheel/.test(c.content));
  assert.equal(told.length, 1);
  assert.ok(told[0].whisper?.length, "to the GM");
  // Everyone's driverless: the Round ends without waiting on anybody, and says so.
  await Chase.endRound(combat);
  assert.match(chat.at(-1).content, /<b>Quadra<\/b> has no one at the wheel/);
  // Vee takes the wheel, through the GM's client: it's driven again.
  await Chase.changeSeat(vee, car.id, "drv", { combat });
  assert.equal(Chase.info(car.id).driver, vee);
  // Back again: her own card says it, not a second one.
  chat.length = 0;
  await Chase.changeSeat(vee, car.id, "back", { combat });
  await Chase.wheels(combat);
  assert.equal(chat.length, 1);
  assert.match(chat[0].content, /No one is left at Quadra's wheel/);
  Chase._wheel.clear();
});

test("a vehicle the GM marked as a suit is one", () => {
  const suit = oldCar([position("a", 0, "Seat")]);
  suit.flags[M] = { suit: true };
  assert.equal(Vehicles.kind(suit), "suit");
});
