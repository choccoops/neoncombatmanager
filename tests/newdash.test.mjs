/** The NewDash: driving by Personal Link, a linked driver in a Netrunner's way, vehicles without one, the dash on the HUD. */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { makeActor, makeCombat, registerSettings, settle, asGM, missingKeys, notes, chat, dice, registry, root } from "./helpers/foundry.mjs";

const M = "cpr-neon-combat-manager";
const HUB = "cpr-neon-hub";
const VAS = "mmutons-cyberpunk-red-vas";
const Settings = await registerSettings();
const Dash = await import("../scripts/chase/newdash.js");

const tokens = [];
globalThis.canvas = { ready: true, scene: { id: "scene1" }, grid: { size: 100 }, tokens: { placeables: tokens, controlled: [], get: (id) => tokens.find((t) => t.id === id) ?? null } };
let n = 0;
function makeToken(actor, x = 0) {
  const token = { id: `nd${++n}`, name: actor.name, actor, center: { x: x + 50, y: 50 }, document: { texture: { src: "ride.webp" } } };
  tokens.push(token);
  return token;
}

const { Registry } = await import("../scripts/conditions/registry.js");
const { Conditions } = await import("../scripts/conditions/engine.js");
const { BY_ID } = await import("../scripts/conditions/data.js");
const { CPR } = await import("../scripts/cpr.js");
const { Hack } = await import("../scripts/hack/hack.js");
const { Chase } = await import("../scripts/chase/chase.js");
const { Rides } = await import("../scripts/chase/rides.js");
const { catalog } = await import("../scripts/hud/catalog.js");
const { Run } = await import("../scripts/hud/run.js");

Hooks.on("preCreateActiveEffect", (e, d, o, u) => Conditions.onPreCreate(e, d, o, u));
Hooks.on("createActiveEffect", (e, o, u) => Conditions.onCreate(e, o, u));
Hooks.on("deleteActiveEffect", (e, o, u) => Conditions.onDelete(e, o, u));
Registry.refresh();
Hack.init();
Hack.wait = async () => {};
Chase.init();
Rides.init();

const PORT = { name: "Neuroport", type: "cyberware", system: { isInstalled: true } };
const ICE = (id) => ({ _id: id, name: "Self-ICE", type: "cyberware", system: { isInstalled: true } });
const DLV = { _id: "dlv", name: "Drive Land Vehicle", type: "skill", system: { level: 5, stat: "ref" } };
const NO_DASH_TEXT = "<p><em>Superbike.</em> Upgrades: Armored Chassis. No NewDash: nothing to hack, nothing to link.</p>";

function person(name, items = []) {
  const actor = makeActor({ name }, items);
  registry.set(actor.uuid, actor);
  return actor;
}
/** A ride with people in its seats (the first drives), and its token. */
function ride(name, people = [], { items = [], description = "", flags = {}, move = 20 } = {}) {
  const actor = makeActor({ name, type: "mook", system: { stats: { move: { value: move } }, derivedStats: { hp: { value: 42, max: 50 } }, information: { description } } }, items);
  Object.assign(actor.flags, flags);
  actor.flags[VAS] = { positions: Array.from({ length: Math.max(2, people.length) }, (_, i) => ({ id: `s${i}`, order: i, name: i ? "Passenger Seat" : "Driver's Seat", skills: i ? "Evasion" : "Drive Land Vehicle, Land Vehicle Tech", occupants: people[i] ? [people[i].uuid] : [] })) };
  return { actor, token: makeToken(actor, 300) };
}
function netrunner(name = "Lattice", rank = 6) {
  const actor = person(name, [
    { _id: "roleNet", name: "Netrunner", type: "role", system: { rank } },
    { _id: "deck1", name: "Cyberdeck", type: "cyberdeck", system: { equipped: "equipped", installedItems: { list: ["qhek"] } } },
    { _id: "qhek", name: "Engine Kill", type: "program", flags: { "cpr-neon-at-home": { quickhack: { dv: 10, cooldown: 6, quiet: false, vehicle: true, needs: "" } } } }
  ]);
  actor.system.roleInfo = { activeNetRole: "roleNet" };
  return { actor, token: makeToken(actor) };
}
const aim = (token) => {
  game.user.targets = new Set([token]);
};
const lastCard = () => chat.at(-1);
const rideKeys = (actor) => catalog(actor).turn.filter((e) => e.key.startsWith("ride:")).map((e) => e.key.split(":").slice(0, 2).join(":"));
const wheel = (actor) => catalog(actor).turn.find((e) => e.key === "ride:wheel")?.buttons ?? [];

beforeEach(async () => {
  asGM(true);
  notes.length = 0;
  chat.length = 0;
  dice.length = 0;
  tokens.length = 0;
  game.combat = null;
  game.user.targets = new Set();
  for (const [k, v] of Object.entries({ hackFlow: true, hackFx: false, chaseGrid: true, conditionChat: "off" })) await Settings.set(k, v);
});

/* ---------------------------------------- */
/*  Rules (pure)                            */
/* ---------------------------------------- */

test("every vehicle has a NewDash unless a flag or its entry says not", () => {
  assert.equal(Dash.hasNewDash({ flags: {}, system: {} }), true);
  assert.equal(Dash.hasNewDash(null), false);
  // the pack's wording, on the vehicle's actor and on the vehicle item
  assert.equal(Dash.hasNewDash({ system: { information: { description: NO_DASH_TEXT } } }), false);
  assert.equal(Dash.hasNewDash({ system: { description: { value: "<p>Upgrades: NOS. No <strong>NewDash</strong>: -2 to drive it.</p>" } } }), false);
  assert.equal(Dash.hasNewDash({ system: { information: { notes: "no new dash" } } }), false);
  assert.equal(Dash.hasNewDash({ system: { information: { description: "Its NewDash shows the rounds left. No NOS." } } }), true);
  // a flag beats the text: Neon Hub's on the vehicle, and the GM's own word over both
  assert.equal(Dash.hasNewDash({ flags: { [HUB]: { vehicle2070: { newDash: false } } }, system: {} }), false);
  assert.equal(Dash.hasNewDash({ flags: { [HUB]: { vehicle2070: { noNewDash: true } } }, system: {} }), false);
  assert.equal(Dash.hasNewDash({ flags: { [HUB]: { vehicle2070: { newDash: true } } }, system: { information: { description: NO_DASH_TEXT } } }), true);
  assert.equal(Dash.hasNewDash({ flags: { [M]: { newDash: true }, [HUB]: { vehicle2070: { newDash: false } } }, system: {} }), true);
  assert.equal(Dash.hasNewDash({ flags: { [M]: { newDash: false } }, system: {} }), false);
});

test("a Neuroport (or a Neural Link) installed is what drives by Personal Link", () => {
  assert.equal(Dash.hasNeuroport([PORT]), true);
  assert.equal(Dash.hasNeuroport([{ name: "Neural Link", type: "cyberware", system: { isInstalled: true } }]), true);
  assert.equal(Dash.hasNeuroport([{ name: "Interface Plugs", type: "cyberware", installed: true }]), true);
  assert.equal(Dash.hasNeuroport([{ name: "Neuroport", type: "cyberware", system: { isInstalled: false } }]), false);
  assert.equal(Dash.hasNeuroport([{ name: "Neuroport manual", type: "gear" }, { name: "Cybereye", type: "cyberware", system: { isInstalled: true } }]), false);
  assert.deepEqual([Dash.linkBlock({ dash: true, port: true }), Dash.linkBlock({ dash: true }), Dash.linkBlock({ dash: false, port: true })], [null, "noPort", "noDash"]);
});

test("a Jack In to a vehicle: no NewDash, a linked driver in the way, or straight in", () => {
  const b = Dash.jackInBlock;
  assert.equal(b({}), null);
  assert.equal(b({ dash: false, plugged: true }), "noDash");
  assert.equal(b({ linked: true }), "driver");
  assert.equal(b({ linked: true, plugged: true }), null);
  assert.equal(b({ linked: true, driverLink: { walls: 1 } }), "driver", "a Passwall still up");
  assert.equal(b({ linked: true, driverLink: { walls: 0 } }), null);
  assert.equal(b({ linked: true, driverLink: { walls: 0, vehicle: true } }), "driver", "a link to a vehicle isn't one to a Neuroport");
  assert.equal(b({ linked: false, driverLink: null }), null);
  assert.deepEqual([Dash.rounds({ system: { magazine: { value: 12, max: 40 } } }), Dash.rounds({ system: { magazine: { value: 0, max: 0 } } }), Dash.rounds({})], [{ value: 12, max: 40 }, null, null]);
});

test("the two conditions: one says what it does, the other takes 2 off Drive Land Vehicle", () => {
  assert.deepEqual(BY_ID[Dash.NO_DASH].changes, [{ key: "bonuses.driveLandVehicle", value: Dash.NO_DASH_PENALTY }]);
  assert.equal(BY_ID[Dash.LINK_DRIVE].changes, undefined);
  for (const id of [Dash.LINK_DRIVE, Dash.NO_DASH]) {
    assert.equal(BY_ID[id].hud, false, "kept by the wheel, not the token HUD");
    assert.ok(Registry.get(id).name && Registry.get(id).hint, id);
  }
});

/* ---------------------------------------- */
/*  At the wheel                            */
/* ---------------------------------------- */

test("Drive by Personal Link: the wheel's switch, for a driver with a Neuroport in a vehicle with a NewDash", async () => {
  const doc = person("Doc Mags", [DLV, PORT]);
  const lattice = person("Lattice", [PORT]);
  const meat = person("Meat", [DLV]);
  const car = ride("Thorton Galena", [doc, lattice]);
  const van = ride("Villefort Columbus", [meat]);
  const id = car.token.id;

  // The switch is the driver's, and only with the chrome.
  assert.ok(wheel(doc).some((b) => b.key === `ride:link:${id}` && !b.on));
  assert.ok(!wheel(meat).some((b) => b.key.startsWith("ride:link:")));
  assert.equal(await Rides.link(lattice, id), null, "a passenger doesn't drive");
  assert.equal(await Rides.link(meat, van.token.id), null);
  assert.ok(notes.some((x) => /no Neuroport/.test(x.message ?? x)));
  assert.equal(Rides.linked(meat), false);

  // On: a managed condition on the driver, a card, and the switch lit.
  assert.equal(await Run.action(doc, `ride:link:${id}`), true);
  await settle();
  assert.ok(Conditions.has("personalLinkDrive", doc));
  assert.match(lastCard().content, /Doc Mags drives Thorton Galena by Personal Link/);
  assert.match(lastCard().content, /Hands free/);
  assert.ok(wheel(doc).find((b) => b.key === `ride:link:${id}`).on);
  // Off again by the same switch.
  assert.equal(await Rides.link(doc, id), false);
  assert.equal(Rides.linked(doc), false);

  // Out of the driver's seat, it goes (the GM's client sees the seats change).
  await Rides.link(doc, id);
  assert.ok(Rides.linked(doc));
  const seats = structuredClone(car.actor.flags[VAS].positions);
  seats[0].occupants = [lattice.uuid];
  seats[1].occupants = [doc.uuid];
  car.actor.flags[VAS].positions = seats;
  Hooks.callAll("updateActor", car.actor, { flags: { [VAS]: { positions: seats } } }, {}, game.user.id);
  await new Promise((r) => setTimeout(r, 200));
  await settle();
  assert.equal(Rides.linked(doc), false, "no longer at the wheel");

  // A player's client leaves it to the GM's.
  asGM(false);
  assert.equal(await Rides.sync(), null);
});

test("a linked driver is in the way: through their Neuroport first, unless the Netrunner is plugged into the vehicle", async () => {
  const run = netrunner();
  const doc = person("Doc Mags", [DLV, PORT, ICE("i1")]);
  const car = ride("Thorton Galena", [doc]);
  const docTok = makeToken(doc, 300);
  aim(car.token);

  // Not on the link: the Jack In is against the driver, as ever. Interface 6 + 7 against WILL 5 + 4.
  dice.push(7, 4);
  const plain = await Hack.jackIn(run.actor, { token: run.token });
  assert.equal(plain.won, true);
  await Hack.jackOut(run.actor, car.token.id, { token: run.token });
  assert.deepEqual(Hack.state(run.actor).links, {});

  // On the link: refused with a card and no roll.
  await Rides.link(doc, car.token.id);
  chat.length = 0;
  dice.length = 0;
  assert.equal(await Hack.jackIn(run.actor, { token: run.token }), null);
  assert.equal(chat.length, 1, "one card, no roll shown");
  assert.match(lastCard().content, /Doc Mags is between Lattice and Thorton Galena/);
  assert.match(lastCard().content, /Breach every Passwall/);
  assert.deepEqual(Hack.state(run.actor).links, {});
  assert.deepEqual(Hack.dashBlock(run.actor, car.actor), { why: "driver", driver: doc });
  // A Ghost Jack In is turned away the same.
  assert.equal(await Hack.jackIn(run.actor, { token: run.token, ghost: true }), null);

  // Into the driver's Neuroport: still not enough with a Passwall up.
  aim(docTok);
  dice.push(7, 4);
  assert.equal((await Hack.jackIn(run.actor, { token: run.token })).walls, 1);
  aim(car.token);
  assert.equal(await Hack.jackIn(run.actor, { token: run.token }), null, "the driver's Passwall is still up");
  assert.equal(Hack.dashBlock(run.actor, car.actor).why, "driver");
  // Breach it (6 + 5 beats DV6), and the vehicle opens: against the driver's WILL as usual.
  dice.push(5);
  assert.equal((await Hack.breach(run.actor, docTok.id, { token: run.token })).down, true);
  assert.equal(Hack.dashBlock(run.actor, car.actor).why, null);
  dice.push(7, 4);
  const inn = await Hack.jackIn(run.actor, { token: run.token });
  assert.equal(inn.won, true);
  assert.equal(Hack.state(run.actor).links[car.token.id].vehicle, true);

  // Aboard the vehicle a Netrunner plugs straight in, linked driver or not.
  const rider = netrunner("Spider");
  car.actor.flags[VAS].positions[1].occupants = [rider.actor.uuid];
  assert.equal(Hack.plugged(rider.actor, car.actor), true);
  assert.equal(Hack.plugged(run.actor, car.actor), false);
  dice.push(7, 4);
  assert.equal((await Hack.jackIn(rider.actor, { token: rider.token, target: car.token })).won, true);

  // Parked, there's no driver to be in the way.
  const other = netrunner("Rache");
  car.actor.flags[VAS].positions[0].occupants = [];
  const parked = await Hack.jackIn(other.actor, { token: other.token, target: car.token });
  assert.deepEqual([parked.won, parked.aware], [true, false]);
});

test("no NewDash: nothing to jack in to or quickhack, no Personal Link, and -2 to Drive Land Vehicle at its wheel", async () => {
  const run = netrunner();
  const claw = person("Tyger Claw", [DLV, PORT]);
  const bike = ride("Yaiba Kusanagi Misfit", [claw], { description: NO_DASH_TEXT, flags: { [HUB]: { vehicle2070: { kind: "land" } } } });
  const id = bike.token.id;
  assert.equal(Rides.hasNewDash(bike.actor), false);
  assert.equal(Rides.hasNewDash(bike.token), false);

  // Jack In: a card, no roll, no link. Parked makes no difference.
  aim(bike.token);
  assert.equal(await Hack.jackIn(run.actor, { token: run.token }), null);
  assert.equal(chat.length, 1);
  assert.match(lastCard().content, /Yaiba Kusanagi Misfit has nothing to jack in to/);
  assert.match(lastCard().content, /No NewDash/);
  assert.deepEqual(Hack.state(run.actor).links, {});
  // A link from before it lost its dash runs nothing either.
  await Hack._write(run.actor, { [`flags.${M}.hack.links.${id}`]: { scene: "scene1", name: "Misfit", ghost: false, aware: true, walls: 0, total: 0, at: null, vehicle: true, hacked: false } });
  chat.length = 0;
  assert.equal(await Hack.quickhack(run.actor, "qhek", id, { token: run.token }), null);
  assert.match(lastCard().content, /nothing to jack in to/);
  assert.equal(Conditions.has("vhEngineKill", bike.actor), false);
  assert.deepEqual(Hack.state(run.actor).cooldowns, {}, "no roll, no Cooldown");

  // No driving by Personal Link, Neuroport or not; no dash to read.
  assert.ok(!wheel(claw).some((b) => b.key.startsWith("ride:link:")));
  assert.equal(await Rides.link(claw, id), null);
  assert.ok(notes.some((x) => /has no NewDash/.test(x.message ?? x)));
  assert.equal(Rides.dash(bike.token), null);
  assert.deepEqual(rideKeys(claw), ["ride:wheel", "ride:sheet"]);

  // At its wheel: the condition that takes 2 off Drive Land Vehicle, and off again when they get out.
  await Rides.sync();
  await settle();
  assert.ok(Conditions.has("noNewDash", claw));
  const effect = Conditions.effects(claw, "noNewDash")[0];
  assert.deepEqual(effect.changes.map((c) => [c.key, Number(c.value)]), [["bonuses.driveLandVehicle", -2]]);
  assert.equal(Conditions.has("noNewDash", run.actor), false);
  bike.actor.flags[VAS].positions[0].occupants = [];
  Hooks.callAll("updateActor", bike.actor, { flags: { [VAS]: { positions: [] } } }, {}, game.user.id);
  await new Promise((r) => setTimeout(r, 200));
  await settle();
  assert.equal(Conditions.has("noNewDash", claw), false);

  // The GM's own word puts a dash in it (or takes one out of anything).
  claw.flags[M] = {};
  await bike.actor.update({ [`flags.${M}.newDash`]: true });
  assert.equal(Rides.hasNewDash(bike.actor), true);
});

test("a scene that opens only adds: a link isn't dropped for a vehicle that's elsewhere", async () => {
  const doc = person("Doc Mags", [DLV, PORT]);
  const claw = person("Tyger Claw", [DLV]);
  await Conditions.add("personalLinkDrive", doc);
  ride("Yaiba Kusanagi Misfit", [claw], { description: NO_DASH_TEXT });
  await Rides.sync({ prune: false });
  await settle();
  assert.ok(Rides.linked(doc), "kept: nothing here says they left the wheel");
  assert.ok(Conditions.has("noNewDash", claw));
  await Rides.sync();
  await settle();
  assert.equal(Rides.linked(doc), false);
});

/* ---------------------------------------- */
/*  The dash                                */
/* ---------------------------------------- */

test("the NewDash on the HUD: what's counted, for the driver and whoever aboard is linked", async () => {
  const doc = person("Doc Mags", [DLV]);
  const lattice = person("Lattice", [PORT]);
  const meat = person("Meat");
  const up = (id, name) => ({ _id: id, name, type: "itemUpgrade", flags: { [VAS]: { mounted: true } } });
  const car = ride("Combat Cab", [doc, lattice, meat], { items: [up("n1", "NOS"), up("n2", "NOS"), up("ss", "Deployable Spike Strip")] });
  car.actor.items.set("mg", { id: "mg", name: "Onboard Machine Gun", type: "weapon", img: "mg.svg", flags: { [VAS]: { mountedPosition: "s1" } }, system: { fireModes: {}, magazine: { value: 31, max: 40 } } });
  car.actor.items.set("ram", { id: "ram", name: "Bumper Blade", type: "weapon", img: "b.svg", flags: {}, system: { fireModes: {} } });
  const id = car.token.id;

  const d = Rides.dash(car.token);
  assert.deepEqual(d.sdp, { value: 42, max: 50 });
  assert.equal(d.sp, CPR.armor(car.actor).body);
  assert.equal(d.move, 20);
  assert.equal(d.chase, null);
  assert.deepEqual(d.weapons, [{ name: "Onboard Machine Gun", rounds: { value: 31, max: 40 } }, { name: "Bumper Blade", rounds: null }]);
  assert.deepEqual(d.nos, { left: 2, tanks: 2 });
  assert.deepEqual(d.strips, { left: 1, total: 1 });
  assert.deepEqual(d.intruders, []);
  assert.deepEqual(Object.keys(d).sort(), ["built", "chase", "driver", "intruders", "linked", "move", "nos", "sdp", "sp", "spMax", "strips", "suit", "weapons"], "nothing it doesn't count: no fuel, no pressures");

  // The driver has the line (no Neuroport needed to look at a dashboard), a linked passenger too; the other one doesn't.
  const line = catalog(doc).turn.find((e) => e.key === `ride:dash:${id}`);
  assert.equal(line.label, "NewDash");
  assert.match(line.sub, /SDP 42\/50 · SP \d+ · MOVE 20/);
  assert.ok(!line.alert);
  assert.ok(rideKeys(lattice).includes("ride:dash"));
  assert.ok(!rideKeys(meat).includes("ride:dash"));
  assert.equal(await Rides.showDash(meat, id), null);

  // Clicking it reads the dash out to whoever asked: it changes nothing.
  await Rides.nos(doc, id);
  await Rides.strip(doc, id);
  chat.length = 0;
  const before = JSON.stringify(car.actor.flags);
  await Run.action(doc, `ride:dash:${id}`);
  const card = lastCard();
  assert.ok(Array.isArray(card.whisper) && card.whisper.length, "whispered");
  assert.match(card.content, /SDP 42 of 50/);
  assert.match(card.content, /MOVE 20/);
  assert.match(card.content, /Onboard Machine Gun: 31 of 40 rounds/);
  assert.match(card.content, /NOS: 1 of 2 tanks/);
  assert.match(card.content, /Spike strips: 0 of 1 aboard/);
  assert.match(card.content, /No Netrunner known/);
  assert.doesNotMatch(card.content, /fuel|pressure/i);
  assert.equal(JSON.stringify(car.actor.flags), before);

  // A Netrunner in its systems shows once those aboard know; a Ghost doesn't.
  const run = netrunner("Rache");
  await Hack._write(run.actor, { [`flags.${M}.hack.links.${id}`]: { scene: "scene1", name: "Combat Cab", ghost: true, aware: false, walls: 0, total: 0, at: null, vehicle: true, hacked: false } });
  assert.deepEqual(Rides.dash(car.token).intruders, []);
  await Hack._write(run.actor, { [`flags.${M}.hack.links.${id}.ghost`]: false, [`flags.${M}.hack.links.${id}.aware`]: true });
  assert.deepEqual(Rides.dash(car.token).intruders, ["Rache"]);
  assert.equal(catalog(doc).turn.find((e) => e.key === `ride:dash:${id}`).alert, true);
  await Rides.showDash(lattice, id);
  assert.match(lastCard().content, /In its systems: Rache/);
});

test("the dash in a chase: how the vehicle positions", async () => {
  const doc = person("Doc Mags", [DLV]);
  const claw = person("Tyger Claw", [DLV]);
  const car = ride("MaiMai", [doc]);
  const bike = ride("Kusanagi", [claw], { move: 60 });
  const combat = makeCombat([doc]);
  combat.createEmbeddedDocuments = async () => [];
  combat.rollInitiative = async () => {};
  game.combat = combat;
  await Chase.start([bike.token, car.token], { squares: { [bike.token.id]: 3 }, combat });
  assert.deepEqual(Rides.dash(car.token).chase, { speed: 20, dv: 17 });
  assert.deepEqual(Rides.dash(bike.token).chase, { speed: 60, dv: 13 });
  await Rides.showDash(doc, car.token.id);
  assert.match(lastCard().content, /positions at 20 \(DV17\)/);
});

test("the API names it, and every string exists", () => {
  const main = readFileSync(path.join(root, "scripts", "main.js"), "utf8");
  assert.match(main, /rides: \{[\s\S]*?hasNewDash: \(vehicle\) => Rides\.hasNewDash\(vehicle\)/);
  assert.match(main, /Rides\.init\(\);/);
  assert.equal(Rides.hasNewDash({ flags: {}, system: { information: { description: NO_DASH_TEXT } } }), false);
  assert.equal(Rides.hasNewDash({ flags: {}, system: {} }), true);
  assert.deepEqual([...missingKeys].filter((k) => /Ride|Hack|Condition/.test(k)), []);
});

test("a powered suit: the GM's word, Neon Hub's marks, or a one-seat ride that is chromed or called one", async () => {
  const { isSuit } = await import("../scripts/chase/newdash.js");
  const VAS = "mmutons-cyberpunk-red-vas";
  const seat = { [VAS]: { positions: [{ id: "pilot" }] } };
  const chrome = [{ type: "cyberware", system: { isInstalled: true } }];
  assert.equal(isSuit({ flags: { "cpr-neon-hub": { acpa2070: { frame: "Sigma" } } } }), true, "Neon Hub's suits");
  assert.equal(isSuit({ flags: { "cpr-neon-hub": { vehicle2070: {} }, ...seat }, items: chrome }), false, "a 2070 vehicle never is");
  assert.equal(isSuit({ flags: seat, items: chrome }), true, "one seat and built-in chrome");
  assert.equal(isSuit({ name: "Militech Commando ACPA", flags: seat, items: [] }), true, "one seat and called one");
  assert.equal(isSuit({ name: "Old Hatchback", flags: seat, items: [] }), false);
  assert.equal(isSuit({ name: "Battle Wagon", flags: { [VAS]: { positions: [{}, {}] } }, items: chrome }), false, "two seats: a vehicle");
  assert.equal(isSuit({ name: "Twin-Seat Mech", flags: { [VAS]: { positions: [{}, {}] } }, items: chrome }), true, "two seats, but named one and chromed");
  assert.equal(isSuit({ name: "Old Hatchback", flags: { "cpr-neon-combat-manager": { suit: true }, ...seat } }), true, "the GM says so");
  assert.equal(isSuit({ flags: { "cpr-neon-combat-manager": { suit: false }, "cpr-neon-hub": { acpa2070: {} } } }), false, "or says not");
});

test("Neuro-Spike needs the driver on the Personal Link", async () => {
  const Rules = await import("../scripts/hack/rules.js");
  assert.equal(Rules.vehicleNeed("neurospike", { driver: true, linked: false }), false, "hands on the wheel: nothing to ride in on");
  assert.equal(Rules.vehicleNeed("neurospike", { driver: true, linked: true }), true);
  assert.equal(Rules.vehicleNeed("neurospike", { driver: false, linked: true }), false, "parked");
});
