/** The NewDash gauge: what a dash state shows on screen, who sees whose, and the panel it draws. */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { makeActor, makeCombat, registerSettings, asGM, missingKeys, notes, chat, registry, root } from "./helpers/foundry.mjs";

const M = "cpr-neon-combat-manager";
const HUB = "cpr-neon-hub";
const VAS = "mmutons-cyberpunk-red-vas";
const Settings = await registerSettings();
const G = await import("../scripts/chase/gauge-data.js");

const tokens = [];
const controlled = [];
globalThis.canvas = { ready: true, scene: { id: "scene1", grid: { units: "m" } }, grid: { size: 100 }, tokens: { placeables: tokens, controlled, get: (id) => tokens.find((t) => t.id === id) ?? null } };
let n = 0;
function makeToken(actor, name = actor.name) {
  const token = { id: `dg${++n}`, name, actor, center: { x: 50, y: 50 }, document: { texture: { src: "ride.webp" } } };
  tokens.push(token);
  return token;
}
const pick = (...list) => {
  controlled.length = 0;
  controlled.push(...list);
};

const { Registry } = await import("../scripts/conditions/registry.js");
const { Conditions } = await import("../scripts/conditions/engine.js");
const { CPR } = await import("../scripts/cpr.js");
const { Hack } = await import("../scripts/hack/hack.js");
const { Chase } = await import("../scripts/chase/chase.js");
const { Rides } = await import("../scripts/chase/rides.js");
const { Gauge } = await import("../scripts/chase/gauge.js");
const { Compat } = await import("../scripts/compat.js");

Hooks.on("preCreateActiveEffect", (e, d, o, u) => Conditions.onPreCreate(e, d, o, u));
Hooks.on("createActiveEffect", (e, o, u) => Conditions.onCreate(e, o, u));
Hooks.on("deleteActiveEffect", (e, o, u) => Conditions.onDelete(e, o, u));
Registry.refresh();
Hack.init();
Chase.init();
Rides.init();

const PORT = { name: "Neuroport", type: "cyberware", system: { isInstalled: true } };
const DLV = { _id: "dlv", name: "Drive Land Vehicle", type: "skill", system: { level: 5, stat: "ref" } };

function person(name, items = []) {
  const actor = makeActor({ name }, items);
  registry.set(actor.uuid, actor);
  return actor;
}
/** A ride with people in its seats (the first drives), and its token. */
function ride(name, people = [], { items = [], description = "", flags = {}, hp = { value: 42, max: 50 }, armor = { value: 11, max: 13 } } = {}) {
  const actor = makeActor({ name, type: "mook", system: { stats: { move: { value: 20 } }, derivedStats: { hp }, externalData: { currentArmorBody: armor }, information: { description } } }, items);
  Object.assign(actor.flags, flags);
  actor.flags[VAS] = { positions: Array.from({ length: Math.max(2, people.length) }, (_, i) => ({ id: `s${i}`, order: i, name: i ? "Passenger Seat" : "Driver's Seat", skills: i ? "Evasion" : "Drive Land Vehicle", occupants: people[i] ? [people[i].uuid] : [] })) };
  return { actor, token: makeToken(actor) };
}
const render = (data) => Compat.renderTemplate(`modules/${M}/templates/dash-gauge.hbs`, data);

beforeEach(async () => {
  asGM(false);
  notes.length = 0;
  chat.length = 0;
  tokens.length = 0;
  controlled.length = 0;
  game.combat = null;
  game.user.character = null;
  for (const [k, v] of Object.entries({ hackFlow: true, hackFx: false, chaseGrid: true, conditionChat: "off", dashGauge: true, dashGaugeShow: true, dashGaugeCollapsed: false })) await Settings.set(k, v);
});

/* ---------------------------------------- */
/*  What a dash state shows (pure)          */
/* ---------------------------------------- */

test("the SDP bar: how full, and the band its colour follows", () => {
  assert.equal(G.fraction(42, 50), 0.84);
  assert.equal(G.fraction(60, 50), 1);
  assert.equal(G.fraction(-4, 50), 0);
  assert.equal(G.fraction(5, 0), 0);
  const band = (v, m = 40) => G.sdpBand(v, m);
  assert.deepEqual([band(40), band(30), band(29), band(20), band(19), band(11), band(10), band(1), band(0), band(-6)],
    ["ok", "ok", "worn", "worn", "damaged", "damaged", "critical", "critical", "destroyed", "destroyed"]);
  // Nothing to measure against: nothing to warn about.
  assert.equal(G.sdpBand(0, 0), "ok");
  assert.deepEqual(G.BANDS, ["ok", "worn", "damaged", "critical", "destroyed"]);
});

test("SP against what the armor has whole: a pip a point, or the number alone", () => {
  assert.deepEqual(G.spRead(11, 13), { value: 11, full: 13, ablated: 2, pips: [...Array(11).fill(true), false, false] });
  // What it has now is never more than what it has whole.
  assert.deepEqual(G.spRead(9, 7), { value: 9, full: 9, ablated: 0, pips: Array(9).fill(true) });
  assert.equal(G.spRead(25, 25).pips, null, "too many to draw");
  assert.equal(G.spRead(0, 0).pips, null);
  assert.deepEqual(G.spRead(-3, 4).pips, [false, false, false, false]);
});

test("who may see a gauge: the wheel, a Neuroport aboard, the GM; never without a NewDash", () => {
  const s = G.maySee;
  assert.equal(s({ dash: true, aboard: true, driving: true }), true);
  assert.equal(s({ dash: true, aboard: true, port: true }), true);
  assert.equal(s({ dash: true, aboard: true }), false, "a passenger with no Neuroport");
  assert.equal(s({ dash: true, port: true }), false, "a Neuroport isn't enough from the kerb");
  assert.equal(s({ dash: true, gm: true }), true);
  assert.equal(s({ dash: false, gm: true }), false);
  assert.equal(s({ dash: false, aboard: true, driving: true, port: true }), false);
  assert.equal(s(), false);
  // Aboard two rides: the one they drive.
  assert.deepEqual(G.pickRide([{ id: "a" }, { id: "b", driving: true }]), { id: "b", driving: true });
  assert.deepEqual(G.pickRide([{ id: "a" }, { id: "b" }]), { id: "a" });
  assert.equal(G.pickRide([]), null);
});

test("a dash state as the gauge shows it", () => {
  assert.equal(G.view(null), null);
  const v = G.view({
    sdp: { value: 12, max: 50 }, sp: 9, spMax: 13, move: 20, chase: { speed: 20, dv: 17 },
    weapons: [{ name: "Onboard Machine Gun", rounds: { value: 4, max: 40 } }, { name: "Bumper Blade", rounds: null }], built: [{ name: "Popup Launcher", rounds: { value: 0, max: 2 } }],
    nos: { left: 0, tanks: 2 }, strips: { left: 1, total: 1 }, intruders: [], driver: "Doc Mags", linked: true, suit: false
  }, { name: "Combat Cab" });
  assert.equal(v.name, "Combat Cab");
  assert.deepEqual(v.sdp, { value: 12, max: 50, pct: 24, band: "critical", destroyed: false });
  assert.equal(v.tone, "critical");
  assert.deepEqual([v.sp.value, v.sp.full, v.sp.ablated], [9, 13, 4]);
  assert.deepEqual(v.chase, { speed: 20, dv: 17, out: false });
  assert.deepEqual(v.guns.map((g) => [g.name, g.rounds?.value ?? null, !!g.rounds?.low, !!g.rounds?.empty]),
    [["Onboard Machine Gun", 4, true, false], ["Bumper Blade", null, false, false], ["Popup Launcher", 0, false, true]]);
  assert.deepEqual([v.nos.empty, v.strips.empty, v.hasKit, v.linked, v.intrusion, v.collapsed], [true, false, true, true, false, false]);

  // A Netrunner in its systems is the loudest thing on it; a wreck says so.
  const hit = G.view({ sdp: { value: 0, max: 50 }, sp: 0, spMax: 13, move: 20, chase: { speed: null, dv: null }, weapons: [], intruders: ["Rache"] }, { collapsed: true });
  assert.deepEqual([hit.sdp.band, hit.sdp.destroyed, hit.sdp.pct, hit.tone, hit.intrusion, hit.chase.out, hit.hasKit, hit.collapsed, hit.nos, hit.strips], ["destroyed", true, 0, "alarm", true, true, false, true, null, null]);
  // An older dash state with no full SP: what it has now stands for it.
  assert.equal(G.view({ sdp: { value: 5, max: 5 }, sp: 7 }).sp.full, 7);
});

/* ---------------------------------------- */
/*  The dash's new readings                 */
/* ---------------------------------------- */

test("the dash knows its SP whole, its driver, the Personal Link, and a suit's built-in weapons", async () => {
  asGM(true);
  const doc = person("Doc Mags", [DLV, PORT]);
  const car = ride("Combat Cab", [doc], { flags: { [HUB]: { vehicle2070: { kind: "land" } } } });
  let d = Rides.dash(car.token);
  assert.deepEqual([d.sp, d.spMax, d.driver, d.linked, d.suit, d.built], [11, 13, "Doc Mags", false, false, []]);
  await Rides.link(doc, car.token.id);
  assert.equal(Rides.dash(car.token).linked, true);

  // Armor with its SP on the item: whole is the item's, less nothing; never under what it has now.
  const plated = ride("Plated", [], { armor: { value: 8, id: "ar" } });
  plated.actor.items.set("ar", { id: "ar", name: "Armored Chassis", type: "armor", system: { bodyLocation: { sp: 13, ablation: 5 } } });
  assert.deepEqual(CPR.armorFull(plated.actor).body, 13);
  assert.equal(CPR.armorFull(makeActor({ name: "Bare", system: { externalData: { currentArmorBody: { value: 7 } } } })).body, 7);

  // A powered suit: MMuton's sheet with its chrome built in. Its pilot reads the rounds in what's built in.
  const pilot = person("Hardhat");
  const suit = ride("Militech Dragoon ACPA", [pilot], { items: [{ _id: "cw", name: "Popup Grenade Launcher", type: "cyberware", system: { isInstalled: true, isWeapon: true, magazine: { value: 1, max: 2 } } }] });
  d = Rides.dash(suit.token);
  assert.equal(d.suit, true);
  assert.deepEqual(d.built, [{ name: "Popup Grenade Launcher", rounds: { value: 1, max: 2 } }]);
  assert.deepEqual(d.weapons, [], "the card's lines are what they were");
  assert.equal(d.driver, "Hardhat");
});

/* ---------------------------------------- */
/*  Whose gauge                             */
/* ---------------------------------------- */

test("a player sees the gauge of the ride their character drives, or rides in with a Neuroport", async () => {
  const doc = person("Doc Mags", [DLV]);
  const lattice = person("Lattice", [PORT]);
  const meat = person("Meat");
  const car = ride("Combat Cab", [doc, lattice, meat]);

  // Nothing picked, no character: nothing.
  assert.equal(Gauge.target(), null);
  assert.equal(Gauge.context(), null);

  // Their assigned character, at the wheel.
  game.user.character = doc;
  let t = Gauge.target();
  assert.deepEqual([t.token, t.vehicle, t.actor, t.gm], [car.token, car.actor, doc, false]);
  const c = Gauge.context();
  assert.equal(c.name, "Combat Cab");
  assert.equal(c.kicker, "NewDash");
  assert.deepEqual([c.sdp.value, c.sdp.max, c.sdp.band, c.band, c.sp.value, c.sp.full, c.move, c.unit], [42, 50, "ok", "Sound", 11, 13, 20, "m"]);
  assert.match(c.spTip, /SP 11 of 13: 2 ablated/);

  // A linked passenger does; one with no Neuroport doesn't.
  game.user.character = lattice;
  assert.equal(Gauge.target().actor, lattice);
  game.user.character = meat;
  assert.equal(Gauge.target(), null);

  // The token they've picked comes first: the ride's own token stands for their character aboard it.
  game.user.character = null;
  const mine = makeToken(lattice);
  pick(mine);
  assert.equal(Gauge.target().token, car.token);
  pick(car.token);
  assert.equal(Gauge.target().token, car.token);
  // A token of theirs that isn't aboard anything: their character's ride still reads.
  const drone = makeToken(person("Drone"));
  game.user.character = doc;
  pick(drone);
  assert.equal(Gauge.target().actor, doc);

  // Out of the seat: gone.
  car.actor.flags[VAS].positions[0].occupants = [];
  pick();
  assert.equal(Gauge.target(), null);
});

test("no NewDash, no gauge; and both switches turn it off", async () => {
  const doc = person("Doc Mags", [DLV, PORT]);
  const bike = ride("Kusanagi", [doc], { description: "<p>No NewDash: nothing to hack, nothing to link.</p>" });
  game.user.character = doc;
  assert.equal(Gauge.target(), null);
  asGM(true);
  pick(bike.token);
  assert.equal(Gauge.target(), null, "not for the GM either");

  assert.equal(Gauge.enabled, true);
  await Settings.set("dashGaugeShow", false);
  assert.equal(Gauge.enabled, false);
  await Settings.set("dashGaugeShow", true);
  await Settings.set("dashGauge", false);
  assert.equal(Gauge.enabled, false);
});

test("the GM reads the ride of the token they've picked: its own, or the one it's aboard", async () => {
  asGM(true);
  const doc = person("Doc Mags", [DLV]);
  const car = ride("Combat Cab", [doc]);
  const empty = ride("Parked Van", []);
  const walker = makeToken(person("Bystander"));
  assert.equal(Gauge.target(), null, "nothing picked");
  pick(car.token);
  assert.deepEqual([Gauge.target().token, Gauge.target().gm], [car.token, true]);
  pick(makeToken(doc));
  assert.equal(Gauge.target().token, car.token);
  pick(empty.token);
  assert.equal(Gauge.target().token, empty.token, "nobody need be aboard");
  pick(walker);
  assert.equal(Gauge.target(), null);
  pick(car.token, empty.token);
  assert.equal(Gauge.target(), null, "one at a time");

  // The title posts the dash's card: the GM's alone, for a ride with nobody in it too.
  pick(empty.token);
  const d = await Gauge.openCard();
  assert.equal(d.sdp.max, 50);
  assert.match(chat.at(-1).content, /SDP 42 of 50/);
  assert.ok(chat.at(-1).whisper.length);
  // A player can't take the GM's way in.
  asGM(false);
  chat.length = 0;
  assert.equal(await Rides.showDash(null, empty.token.id, { gm: true }), null);
  assert.equal(chat.length, 0);
});

test("a suit's pilot gets the gauge under the suit's name; an intrusion and the chase show on it", async () => {
  const pilot = person("Hardhat");
  const suit = ride("Militech Dragoon ACPA", [pilot], { items: [{ _id: "cw", name: "Popup Grenade Launcher", type: "cyberware", system: { isInstalled: true, isWeapon: true, magazine: { value: 1, max: 2 } } }] });
  game.user.character = pilot;
  let c = Gauge.context();
  assert.deepEqual([c.name, c.kicker, c.suit], ["Militech Dragoon ACPA", "Suit link", true]);
  assert.deepEqual(c.guns.map((g) => `${g.name} ${g.rounds.value}/${g.rounds.max}`), ["Popup Grenade Launcher 1/2"]);
  assert.equal(c.intrusion, false);

  // A Netrunner the pilot knows of; a Ghost stays off it.
  asGM(true);
  const run = person("Rache");
  makeToken(run);
  await Hack._write(run, { [`flags.${M}.hack.links.${suit.token.id}`]: { scene: "scene1", name: "Dragoon", ghost: true, aware: false, walls: 0, total: 0, at: null, vehicle: true, hacked: false } });
  asGM(false);
  assert.equal(Gauge.context().intrusion, false);
  asGM(true);
  await Hack._write(run, { [`flags.${M}.hack.links.${suit.token.id}.ghost`]: false, [`flags.${M}.hack.links.${suit.token.id}.aware`]: true });
  asGM(false);
  c = Gauge.context();
  assert.deepEqual([c.intrusion, c.intruderNames, c.tone], [true, "Rache", "alarm"]);

  // In a chase: how it positions.
  asGM(true);
  const doc = person("Doc Mags", [DLV]);
  const car = ride("MaiMai", [doc]);
  const other = ride("Kusanagi", [person("Tyger Claw", [DLV])]);
  const combat = makeCombat([doc]);
  combat.createEmbeddedDocuments = async () => [];
  combat.rollInitiative = async () => {};
  game.combat = combat;
  await Chase.start([other.token, car.token], { squares: { [other.token.id]: 3 }, combat });
  asGM(false);
  game.user.character = doc;
  c = Gauge.context();
  assert.deepEqual(c.chase, { speed: 20, dv: 17, out: false });
  assert.equal(c.chaseText, "Positions at 20 · DV17");
});

/* ---------------------------------------- */
/*  The panel                               */
/* ---------------------------------------- */

test("the panel: open, folded to a strip, and destroyed", async () => {
  const doc = person("Doc Mags", [DLV, PORT]);
  const car = ride("Combat <Cab>", [doc]);
  car.actor.items.set("mg", { id: "mg", name: "Onboard Machine Gun", type: "weapon", flags: {}, system: { magazine: { value: 31, max: 40 } } });
  game.user.character = doc;
  asGM(true);
  await Rides.link(doc, car.token.id);
  asGM(false);

  let html = await render(Gauge.context());
  assert.match(html, /data-ncm="card"/);
  assert.match(html, /data-ncm="collapse"/);
  assert.match(html, /Combat &lt;Cab&gt;/, "a name is text, not markup");
  assert.match(html, /--pct: 84%/);
  assert.match(html, /42 \/ 50/);
  assert.match(html, /<b>11<\/b> \/ 13/);
  assert.equal((html.match(/<i class="is-on"><\/i>/g) ?? []).length, 11);
  assert.equal((html.match(/<i><\/i>/g) ?? []).length, 2);
  assert.match(html, /Onboard Machine Gun<\/span><b>31\/40<\/b>/);
  assert.match(html, /is-link/);
  assert.match(html, /Doc Mags is driving by Personal Link/);
  assert.doesNotMatch(html, /ncm-dg-intrusion|ncm-dg-chase/);

  await Settings.set("dashGaugeCollapsed", true);
  html = await render(Gauge.context());
  assert.match(html, /ncm-dg-strip band-ok/);
  assert.match(html, /SDP 42\/50 · SP 11/);
  assert.doesNotMatch(html, /ncm-dg-body/);
  assert.match(html, /data-ncm="card"/, "the title still opens the card");

  car.actor.system.derivedStats.hp.value = 0;
  html = await render(Gauge.context());
  assert.match(html, /Destroyed · SP 11/);
  await Settings.set("dashGaugeCollapsed", false);
  html = await render(Gauge.context());
  assert.match(html, /ncm-dg-tag band-destroyed">Destroyed/);

  // A player's title click is the Action HUD's NewDash line: the card, whispered.
  chat.length = 0;
  await Gauge.openCard();
  assert.match(chat.at(-1).content, /SDP 0 of 50/);
});

test("it's wired in: settings, template, styles, strings", () => {
  const main = readFileSync(path.join(root, "scripts", "main.js"), "utf8");
  assert.match(main, /Gauge\.init\(\)/);
  assert.match(main, /dash-gauge\.hbs/);
  const settings = readFileSync(path.join(root, "scripts", "settings.js"), "utf8");
  assert.match(settings, /\["dashGauge", "world", Boolean, true/);
  assert.match(settings, /\["dashGaugeShow", "client", Boolean, true/);
  assert.match(settings, /\["dashGaugeCollapsed", "client", Boolean, false/);
  // One box, no wider container over the map: it's the box that takes the clicks.
  const css = readFileSync(path.join(root, "styles", "neon-combat.css"), "utf8");
  const rule = css.match(/#ncm-dash-gauge \{[^}]+\}/)[0];
  assert.match(rule, /position: fixed/);
  assert.match(rule, /width: min\(216px, calc\(100vw - 16px\)\)/);
  assert.doesNotMatch(rule, /left: 0|inset: 0/);
  assert.deepEqual([...missingKeys], []);
});
