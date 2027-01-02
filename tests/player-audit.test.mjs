/** Two clients: what happens when the person at the keyboard is a player. What they ask of the GM's client is done when it's theirs to do, refused when it isn't, and said when nobody's there. */
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { makeActor, makeCombat, registerSettings, settle, asGM, notes, chat, dice, registry, testUsers, twoClients } from "./helpers/foundry.mjs";

const M = "cpr-neon-combat-manager";
const HOME = "cpr-neon-at-home";
const VAS = "mmutons-cyberpunk-red-vas";
const Settings = await registerSettings();
game.socket.emit = () => {};

class Docs extends Map {
  [Symbol.iterator]() {
    return this.values();
  }
}
const scene = { id: "s1", grid: { size: 100, distance: 2 }, tokens: new Docs(), walls: new Docs(), tiles: new Docs() };
game.scenes.set(scene.id, scene);
globalThis.canvas = { ready: true, scene, grid: { size: 100 }, dimensions: { size: 100, distance: 2 }, tokens: { placeables: [], controlled: [], get: (id) => canvas.tokens.placeables.find((t) => t.id === id) ?? null }, walls: { placeables: [] } };

let n = 0;
function place(actor, x = 0, y = 0) {
  const id = `t${++n}`;
  const may = () => {
    if (!game.user.isGM && !actor.isOwner) throw new Error(`User ${game.user.name} lacks permission to update Token [${id}]`);
  };
  const doc = {
    documentName: "Token", id, uuid: `Scene.s1.Token.${id}`, name: actor.name, actor, actorId: actor.id, x, y, width: 1, height: 1, hidden: false, parent: scene, flags: {}, texture: {},
    get isOwner() { return actor.isOwner; },
    async update(u) { may(); Object.assign(this, u); },
    async setFlag(s, k, v) { may(); (this.flags[s] ??= {})[k] = v; },
    async unsetFlag(s, k) { may(); delete this.flags[s]?.[k]; }
  };
  const token = { id, name: actor.name, actor, document: doc, x, y, w: 100, h: 100, visible: true, center: { x: x + 50, y: y + 50 } };
  actor.getActiveTokens = () => [token];
  scene.tokens.set(id, doc);
  registry.set(doc.uuid, doc);
  canvas.tokens.placeables.push(token);
  return token;
}

const { Registry } = await import("../scripts/conditions/registry.js");
const { Conditions } = await import("../scripts/conditions/engine.js");
const { Rights } = await import("../scripts/rights.js");
const { Socket } = await import("../scripts/socket.js");
const { Cards } = await import("../scripts/combat/cards.js");
const { CPR } = await import("../scripts/cpr.js");
const { Hold } = await import("../scripts/combat/hold.js");
const { Hack } = await import("../scripts/hack/hack.js");
const HackRules = await import("../scripts/hack/rules.js");
const { Stakes } = await import("../scripts/stakes/stakes.js");
const { plotResult } = await import("../scripts/stakes/plot-die.js");
const { Arsenal } = await import("../scripts/arsenal/arsenal.js");
const { Defense } = await import("../scripts/arsenal/defense.js");
const { Blast } = await import("../scripts/arsenal/blast.js");
const { Cover } = await import("../scripts/cover/cover.js");
const { Chase } = await import("../scripts/chase/chase.js");
const { Rides } = await import("../scripts/chase/rides.js");
const { Occupants } = await import("../scripts/chase/occupants.js");
const { Climb } = await import("../scripts/senses/climb.js");
const { Carousel } = await import("../scripts/combat/carousel.js");
const { Interrupt, INTERRUPT_FLAG } = await import("../scripts/neonfx/interrupt.js");

Registry.refresh();
Conditions.registerSocket();
Cards.registerSocket();
Stakes.registerSocket();
Hold.init();
Hack.init();
Hack.wait = async () => {};
Defense.init();
Blast.init();
Cover.init();
Chase.init();
Rides.init();
Occupants.init();
Interrupt.init();
Socket.on("arsenalPush", (d, u) => Arsenal.pushAsGM(Rights.user(u)?.isGM ? d : Arsenal._asked("arsenalPush", d, u)));
Socket.on("arsenalConditions", (d, u) => Arsenal.conditionsAsGM(Rights.user(u)?.isGM ? d : Arsenal._asked("arsenalConditions", d, u)));

const mine = (name = "Test Runner", items = [], data = {}) => makeActor({ name, owners: ["pl1"], ...data }, items);
const npc = (name = "Ganger", items = [], data = {}) => makeActor({ name, type: "mook", owners: [], hasPlayerOwner: false, ...data }, items);
const DENIED = /turned that down/;
const asPlayer = (action, data) => {
  asGM(false);
  return Socket.request(action, data);
};
/** A chat card as the GM or the player posted it. */
const post = async (gm, data) => {
  asGM(gm);
  const message = await ChatMessage.create({ content: "", speaker: {}, ...data });
  asGM(false);
  return message;
};

let wire;
beforeEach(async () => {
  asGM(true);
  testUsers.gm.active = true;
  for (const a of [...game.actors]) game.actors.delete(a.id);
  scene.tokens.clear();
  canvas.tokens.placeables.length = 0;
  chat.length = notes.length = dice.length = 0;
  for (const u of Object.values(testUsers)) u.targets = new Set();
  game.combat = null;
  wire = await twoClients();
});
afterEach(() => {
  wire.off();
  testUsers.gm.active = true;
  asGM(true);
});

/* ---------------------------------------- */
/*  Who may ask                             */
/* ---------------------------------------- */

test("who may ask: a GM, or an owner by Foundry's own permission; never because the GM's client owns everything", async () => {
  const a = mine();
  const b = npc();
  const tok = place(b);
  assert.ok(Rights.may("pl1", a) && Rights.may("gm1", b));
  assert.ok(b.isOwner, "on the GM's client everything is");
  assert.ok(!Rights.may("pl1", b) && !Rights.may("pl1", tok) && !Rights.may("pl1", tok.document));
  assert.ok(!Rights.may("nobody", a) && !Rights.may(null, a) && !Rights.may("pl1", null));
  assert.equal(await Rights.allows("pl1", b, { why: "because" }), false, "a reason no feature has a rule for");
});

test("conditions: a player's own character, yes; someone else's only as a rule allows; and the refusal is said", async () => {
  const a = mine();
  const b = npc();
  await asPlayer("addCondition", { actor: a.uuid, id: "prone", options: {} });
  assert.ok(Conditions.has("prone", a));
  await assert.rejects(asPlayer("addCondition", { actor: b.uuid, id: "dead", options: {} }), DENIED);
  await assert.rejects(Conditions.add("prone", b), DENIED, "the module's own API from a player's macro");
  assert.ok(!Conditions.has("dead", b) && !Conditions.has("prone", b));
  asGM(true);
  await Conditions.add("prone", b);
  await assert.rejects(asPlayer("removeCondition", { actor: b.uuid, ids: ["prone"], options: {} }), DENIED);
  assert.ok(Conditions.has("prone", b));
});

/* ---------------------------------------- */
/*  Holds                                   */
/* ---------------------------------------- */

test("a grab: with your own character, on someone in reach; either of the two lets go, only the holder raises a shield", async () => {
  await Settings.set("holds", true);
  const me = place(mine(), 0, 0);
  const near = place(npc("Near"), 100, 100);
  const far = place(npc("Far"), 900, 0);
  await assert.rejects(asPlayer("holdGrab", { scene: "s1", holder: near.id, target: me.id }), DENIED, "not their character");
  await assert.rejects(asPlayer("holdGrab", { scene: "s1", holder: me.id, target: far.id }), DENIED, "across the street");
  assert.equal(await Hold.grab(me, near), true);
  assert.ok(Conditions.has("grappled", near.actor) && Conditions.has("grappling", me.actor));
  assert.equal(await Hold.shield(me, true), true);
  await Hold.release(me);
  assert.ok(!Conditions.has("grappled", near.actor));
  // An NPC has them: they can break free, and can't be made to hold themself up.
  asGM(true);
  await Hold.grab(near, me);
  await assert.rejects(asPlayer("holdShield", { scene: "s1", held: me.id, on: true }), DENIED);
  await asPlayer("holdRelease", { scene: "s1", held: me.id });
  assert.equal(Hold.heldBy(me), null);
});

/* ---------------------------------------- */
/*  Quickhacks                              */
/* ---------------------------------------- */

const qh = (name, type, dv, cooldown) => ({ _id: `qh${HackRules.hackKey(name)}`, name, type: "program", flags: { [HOME]: { quickhack: { type, dv, cooldown, quiet: false, needs: "" } } } });
const HACKS = [qh("Overheat", "Combat", 8, 6)];
const runner = () => mine("Test Runner", [
  { _id: "net", name: "Netrunner", type: "role", system: { rank: 6 } },
  { _id: "deck", name: "Cyberdeck", type: "cyberdeck", system: { equipped: "equipped", installedItems: { list: HACKS.map((h) => h._id) } } }, ...HACKS
], { system: { roleInfo: { activeNetRole: "net" } } });

test("a quickhack lands on an NPC from a player's client, and only what the deck and the link allow", async () => {
  const me = place(runner());
  const guard = place(npc("Guard"), 200);
  const other = place(npc("Other"), 2000);
  const link = { name: "Guard", walls: 0, total: 0, aware: true, at: null, vehicle: false };
  me.actor.flags[M] = { hack: { links: { [guard.id]: link } } };
  const by = { why: "quickhack", runner: me.actor.uuid, link: guard.id, hack: "overheat" };
  asGM(false);
  await Conditions.add("onFireStrong", guard.actor, { by });
  assert.ok(Conditions.has("onFireStrong", guard.actor));
  await assert.rejects(Conditions.add("dead", guard.actor, { by }), DENIED, "not what Overheat does");
  await assert.rejects(Conditions.add("onFireStrong", other.actor, { by }), DENIED, "not who they're in");
  await assert.rejects(Conditions.add("onFireStrong", guard.actor, { by, changes: [] }), DENIED, "nor with numbers of their own");
  link.walls = 2;
  await assert.rejects(Conditions.add("onFireStrong", guard.actor, { by }), DENIED, "the Passwalls are up");
});

test("hack state and damage: your own; throwing an intruder out is the one thing written on someone else's", async () => {
  const me = place(mine());
  const rival = place(npc("Rival"), 300);
  const key = me.id;
  rival.actor.flags[M] = { hack: { links: { [key]: { walls: 0 }, x: { walls: 0 } } } };
  const P = `flags.${M}.hack`;
  await assert.rejects(asPlayer("hackDamage", { actor: rival.actor.uuid, amount: 30 }), DENIED);
  await assert.rejects(asPlayer("hackState", { actor: rival.actor.uuid, update: { [`${P}.links.-=x`]: null } }), DENIED, "someone else's port");
  await assert.rejects(asPlayer("hackState", { actor: rival.actor.uuid, update: { [`${P}.cooldowns.q`]: 1e9 } }), DENIED);
  await asPlayer("hackState", { actor: rival.actor.uuid, update: { [`${P}.links.-=${key}`]: null, [`${P}.lockouts.${key}`]: HackRules.LOCKOUT_SECONDS } });
  assert.deepEqual(Object.keys(rival.actor.flags[M].hack.links), ["x"]);
  await assert.rejects(asPlayer("hackLadder", { dir: -1, wipe: true }), DENIED, "no deck");
});

/* ---------------------------------------- */
/*  Attacks                                 */
/* ---------------------------------------- */

test("an attack's effect and push: from the attacker's own damage card, on the targets it names, once a shove", async () => {
  const me = place(mine());
  const hit = place(npc("Hit"), 200);
  const bystander = place(npc("Bystander"), 400);
  const a = { kind: "damage", actorId: me.actor.id, tokenId: me.id, targets: [hit.id], effect: { id: "onFireMild" }, push: { metres: 2 } };
  const card = await post(false, { flags: { [M]: { arsenal: a } } });
  await asPlayer("arsenalConditions", { scene: "s1", message: card.id, tokens: [bystander.id], ids: ["onFireMild"] });
  assert.ok(Conditions.has("onFireMild", hit.actor) && !Conditions.has("onFireMild", bystander.actor), "the card's targets, whatever was asked");
  asGM(false);
  await assert.rejects(async () => asPlayer("arsenalConditions", { scene: "s1", message: card.id, tokens: [hit.id], ids: ["dead"] }), DENIED);
  await assert.rejects(async () => asPlayer("arsenalConditions", { scene: "s1", tokens: [hit.id], ids: ["prone"] }), DENIED, "no card at all");
  const theirs = await post(true, { flags: { [M]: { arsenal: { ...a, actorId: hit.actor.id, tokenId: hit.id, targets: [bystander.id] } } } });
  await assert.rejects(async () => asPlayer("arsenalConditions", { scene: "s1", message: theirs.id, tokens: [bystander.id], ids: ["onFireMild"] }), DENIED, "an NPC's attack isn't theirs to press");
  const blowTo = Blast.blowTo;
  Blast.blowTo = () => ({ x: 300, y: 0 });
  try {
    await asPlayer("arsenalPush", { scene: "s1", message: card.id, tokens: [bystander.id] });
    assert.deepEqual([hit.document.x, bystander.document.x], [300, 400]);
    await assert.rejects(async () => asPlayer("arsenalPush", { scene: "s1", message: card.id }), DENIED, "one shove a card");
  } finally {
    Blast.blowTo = blowTo;
  }
});

test("a melee attack asks its target to defend: the total on the attacker's own card, against someone it was made on", async () => {
  const me = place(mine());
  const hit = place(npc("Hit"), 100);
  const other = place(npc("Other"), 200);
  const card = await post(false, { flags: { [M]: { arsenal: { kind: "attack", ranged: false, total: 14, actorId: me.actor.id, tokenId: me.id, targets: [hit.id] } } } });
  const seen = [];
  const defendAsGM = Defense.defendAsGM;
  Defense.defendAsGM = async (d) => (seen.push([d.target, d.attack]), true);
  try {
    await asPlayer("arsenalDefend", { message: card.id, target: hit.document.uuid, attack: 99, melee: true });
    assert.deepEqual(seen, [[hit.document.uuid, 14]]);
    await assert.rejects(async () => asPlayer("arsenalDefend", { message: card.id, target: other.document.uuid, attack: 14 }), DENIED);
  } finally {
    Defense.defendAsGM = defendAsGM;
  }
});

test("what came of a blind or whispered attack is the GMs' alone, whoever's client works it out", async () => {
  const { Quality } = await import("../scripts/arsenal/quality.js");
  const { Iconics } = await import("../scripts/arsenal/iconics.js");
  const roll = { rollCard: "modules/cpr-neon-combat-manager/templates/chat-card.hbs", resultTotal: 19, roll: async () => {} };
  const me = place(mine());
  const hit = place(npc("Hit"), 100);
  hit.actor.createRoll = me.actor.createRoll = () => ({ ...roll });
  const attack = (extra) => post(false, { ...extra, flags: { [M]: { arsenal: { kind: "attack", ranged: false, total: 13, actorId: me.actor.id, tokenId: me.id, targets: [hit.id] } } } });
  const answer = async (card) => {
    chat.length = 0;
    chat.push(card);
    await asPlayer("arsenalDefend", { message: card.id, target: hit.document.uuid, melee: true });
    return chat.slice(1);
  };
  // In the open: the Evasion roll and the result, for everyone.
  let out = await answer(await attack({}));
  assert.equal(out.length, 2);
  assert.ok(out.every((m) => !m.whisper?.length && !m.blind));
  assert.match(out[1].content, /19/);
  // Blind, or whispered to the GM: both the GM's.
  for (const extra of [{ whisper: ["gm1"], blind: true }, { whisper: ["gm1"] }]) {
    out = await answer(await attack(extra));
    assert.equal(out.length, 2);
    for (const m of out) assert.deepEqual([m.whisper, m.author.id], [["gm1"], "gm1"]);
    assert.equal(out[0].blind, true);
    assert.equal(out[0].rolls, undefined, "no dice for the others to see something was rolled");
  }
  // A player who answers the GM's blind attack: Foundry shows a whisper to its author, so the GM posts the result.
  const blind = await post(true, { whisper: ["gm1"], blind: true, flags: { [M]: { arsenal: { kind: "attack", total: 13 } } } });
  chat.length = 0;
  chat.push(blind);
  asGM(false);
  await Defense.evade(null, { dataset: { target: me.document.uuid, attack: "13", message: blind.id } }, {}, me.actor);
  assert.deepEqual(chat.slice(1).map((m) => [m.whisper, m.author.id]), [[["gm1", "pl1"], "pl1"], [["gm1"], "gm1"]]);
  assert.equal(chat[2].flags[M].defended.outcome, "dodged");
  // The roller's own follow-ups to a blind roll go the same way.
  chat.length = 0;
  await Cards.post({ actor: me.actor, title: "Jam", ...Quality.reach(blind), flags: { poor: "jammed", stakes: {} } });
  await Iconics.blindBox({ actorId: me.actor.id, itemId: "x", critSuccess: true }, blind);
  assert.deepEqual(chat.map((m) => [m.whisper, m.author.id]), [[["gm1"], "gm1"], [["gm1"], "gm1"]]);
  assert.deepEqual(chat[0].flags[M], { card: true, poor: "jammed" });
  // No GM to post it: nobody sees it.
  testUsers.gm.active = false;
  assert.equal(await Cards.post({ actor: me.actor, title: "Jam", ...Quality.reach(blind) }), null);
  assert.equal(chat.length, 2);
});

test("a Blazing Fury's miss: asked for by whoever evaded it, for the one who threw it", async () => {
  const me = place(mine());
  const brawler = place(npc("Brawler"), 100);
  const card = await post(true, { flags: { [M]: { arsenal: { kind: "attack", fury: true, actorId: brawler.actor.id, tokenId: brawler.id, targets: [me.id] } } } });
  await asPlayer("arsenalConditions", { scene: "s1", message: card.id, defender: me.id, tokens: ["anyone"], ids: ["dead"], nextTurn: true });
  assert.ok(Conditions.has("furyRecovering", brawler.actor) && !Conditions.has("dead", brawler.actor));
  await assert.rejects(async () => asPlayer("arsenalConditions", { scene: "s1", message: card.id, defender: brawler.id, tokens: [me.id], ids: ["prone"] }), DENIED);
});

test("the apply window and damage to cover are the GM's; a Breach card's 3d6 comes off once", async () => {
  await assert.rejects(async () => asPlayer("arsenalApply", { template: "x", damage: 99 }), DENIED);
  await assert.rejects(asPlayer("coverDamage", { scene: "s1", kind: "wall", id: "w", amount: 99 }), DENIED);
  const me = mine();
  const seen = [];
  const damageAsGM = Cover.damageAsGM;
  Cover.damageAsGM = async (d) => (seen.push(d), d);
  try {
    asGM(false);
    await Cards.post({ actor: me, title: "Breach", buttons: [{ action: "gear-breach", label: "3d6" }], flags: { gear: { cover: { scene: "s1", kind: "wall", id: "w1", section: 1 } } } });
    const card = chat.at(-1);
    await asPlayer("coverDamage", { message: card.id, kind: "vehicle", id: "car", amount: 99 });
    assert.deepEqual(seen, [{ scene: "s1", kind: "wall", id: "w1", section: 1, amount: 18 }], "the card's cover, and no more than 3d6");
    await assert.rejects(asPlayer("coverDamage", { message: card.id, amount: 9 }), DENIED);
  } finally {
    Cover.damageAsGM = damageAsGM;
  }
});

/* ---------------------------------------- */
/*  Cards                                   */
/* ---------------------------------------- */

test("a card the GM posted, answered by a player: written on it by the GM's client, for everyone and for good", async () => {
  const me = mine();
  const other = npc();
  asGM(true);
  await Cards.post({ actor: me, title: "Burning", buttons: [{ action: "applyDamage", label: "Take 4", data: { amount: 4 } }] });
  const card = chat.at(-1);
  await Cards.post({ actor: other, title: "Theirs", buttons: [{ action: "applyDamage", label: "Take 4", data: { amount: 4 } }] });
  const theirs = chat.at(-1);
  await Cards.post({ actor: me, title: "Kept", whisper: ["gm1"], buttons: [{ action: "applyDamage", label: "x" }] });
  const kept = chat.at(-1);
  asGM(false);
  assert.ok(!card.isOwner);
  await assert.rejects(card.setFlag(M, "done", true), /lacks permission/, "Foundry's own answer, and why it goes through the GM");
  assert.equal(await Cards.mark(card), true);
  assert.equal(card.flags[M].done, true);
  assert.equal(await Cards.mark(theirs), null, "a card that isn't theirs to answer");
  assert.equal(await Cards.mark(kept), null, "or to read");
  assert.ok(!theirs.flags[M].done && !kept.flags[M].done);
  await assert.rejects(asPlayer("cardMark", { message: card.id, mark: { done: false } }), DENIED, "nothing opens one again");
  await assert.rejects(asPlayer("cardMark", { message: card.id, mark: { arsenal: {} } }), DENIED);
});

test("an Opportunity the GM's card gives a player: the ally's +2, a Critical Injury, its count, and nothing once it's spent", async () => {
  const me = mine();
  const ally = makeActor({ name: "Ally", owners: [] });
  asGM(true);
  await Stakes.result(me, plotResult(6), { granted: true, count: 2 });
  const card = chat.at(-1);
  assert.equal(card.author, testUsers.gm);
  const pick = Stakes.pickActor;
  Stakes.pickActor = async () => ally;
  try {
    asGM(false);
    const click = () => Stakes.click(card, { dataset: { ncmAction: "stakes-opp", option: "aidAlly" } }, null, me);
    await click();
    assert.ok(Conditions.has("stakesAided", ally));
    assert.equal(card.flags[M].stakes.picks, 1, "the first of two, on the GM's own card");
    await click();
    assert.equal(card.flags[M].done, true);
    const by = { why: "opportunity", message: card.id };
    const crit = Registry.all().find((c) => c.category === "critical" && c.critical).id;
    await assert.rejects(Conditions.add(crit, ally, { by }), DENIED, "the card is spent");
  } finally {
    Stakes.pickActor = pick;
  }
});

/* ---------------------------------------- */
/*  Turns                                   */
/* ---------------------------------------- */

test("a player ends their Turn in Sandevistan Time: the Turn alone is theirs to write, and the GM's client moves the queue", async () => {
  const fury = mine("Fury");
  const boss = npc("Boss");
  const combat = makeCombat([fury, boss]);
  game.combat = combat;
  const [cf, cb] = combat.turns;
  combat.flags[M] = { [INTERRUPT_FLAG]: { stamp: 1, round: 1, turn: 0, cutId: cb.id, returnTo: cb.id, target: "Boss", anchor: cf.id, combatantId: cf.id, actorId: fury.id, name: "Fury", by: "held", queue: [{ combatantId: cf.id, actorId: fury.id, name: "Fury", by: "held", initiative: 20, done: false }] } };
  // The combat's update as the player's client sends it: Foundry refuses the lot if it holds anything but the Turn.
  const change = { turn: 1, round: 1 };
  const options = { direction: 1 };
  asGM(false);
  assert.equal(Interrupt.returnTurn(combat, change, options), true);
  assert.deepEqual(Object.keys(change).sort(), ["round", "turn"]);
  await combat.update({ turn: 1 }, { direction: 1 });
  assert.equal(combat.turn, 1);
  // ...and as the GM's client hears of it.
  asGM(true);
  await Interrupt.moveQueue(combat);
  assert.equal(combat.getFlag(M, INTERRUPT_FLAG), undefined, "over, the Turn back with who was cut into");
  await assert.rejects(async () => {
    asGM(false);
    await combat.update({ turn: 0, [`flags.${M}.x`]: 1 });
  }, /lacks permission/);
});

/* ---------------------------------------- */
/*  Vehicles and the chase                  */
/* ---------------------------------------- */

const ride = (name, people) => {
  const actor = npc(name, [{ _id: "nos", name: "NOS", type: "itemUpgrade" }], { system: { stats: { move: { value: 20 } } } });
  actor.flags[VAS] = { positions: people.map((p, i) => ({ id: `s${i}`, order: i, name: `Seat ${i}`, skills: i ? "Evasion" : "Drive Land Vehicle", occupants: [p.uuid] })) };
  return place(actor, n * 100);
};

test("the driver of a car the GM owns keeps its switches; a passenger or a stranger doesn't", async () => {
  const me = mine();
  const pal = mine("Passenger");
  const car = ride("MaiMai", [me, pal]);
  asGM(false);
  assert.ok(!car.actor.isOwner);
  const r = Rides.aboard(me).find((x) => x.token.id === car.id);
  await Rides._keep(r, me, "towing", true);
  assert.equal(car.actor.flags[M].towing, true);
  const ask = (actor, key, value) => asPlayer("rideKeep", { vehicle: car.actor.uuid, actor: actor.uuid, key, value });
  await assert.rejects(ask(pal, "towing", false), DENIED, "a passenger");
  await assert.rejects(ask(me, "cover", {}), DENIED, "nothing but the switches");
  await assert.rejects(ask(me, "towing", "yes"), DENIED);
  await Conditions.add("chromeCloak", car.actor, { by: { why: "driver", actor: me.uuid } });
  assert.ok(Conditions.has("chromeCloak", car.actor));
  await assert.rejects(Conditions.add("prone", car.actor, { by: { why: "driver", actor: me.uuid } }), DENIED);
});

test("a chase: only who has the wheel positions it, and a Maneuver is made by its total, not by the asker's word", async () => {
  await Settings.set("chase", true);
  const me = mine();
  const claw = npc("Claw");
  const car = ride("MaiMai", [me]);
  const bike = ride("Kusanagi", [claw]);
  const combat = makeCombat([me]);
  game.combat = combat;
  combat.createEmbeddedDocuments = async () => [];
  combat.rollInitiative = async () => null;
  asGM(true);
  await Chase.start([car, bike], { squares: { [bike.id]: 1 }, combat });
  const act = (data) => asPlayer("chaseAct", { combat: combat.id, ...data });
  await assert.rejects(act({ op: "position", id: bike.id, intent: "slow" }), DENIED);
  await assert.rejects(act({ op: "maneuver", id: bike.id, key: "pit", target: car.id, ok: true, total: 99 }), DENIED);
  assert.equal(await act({ op: "position", id: car.id, intent: "keep" }), true);
  assert.equal(await act({ op: "position", id: car.id, intent: "slow" }), false, "once a Round");
  const hurt = [];
  const was = Chase._hurt;
  Chase._hurt = async (a, amount) => hurt.push([a.name, amount]);
  try {
    await act({ op: "maneuver", id: car.id, key: "ram", target: bike.id, ok: true, total: 2, damage: { [bike.id]: 30 } });
    assert.deepEqual(hurt, [], "a 2 doesn't make it");
    const held = structuredClone(Chase.of(combat));
    for (const v of Object.values(held.vehicles)) Object.assign(v, { wild: false });
    asGM(true);
    await combat.setFlag(M, "chase", held);
    await act({ op: "maneuver", id: car.id, key: "ram", target: bike.id, ok: true, total: 40, damage: { [bike.id]: 999 } });
    assert.deepEqual(hurt, [["Kusanagi", 36]], "6d6 at the most");
  } finally {
    Chase._hurt = was;
  }
});

/* ---------------------------------------- */
/*  Cards that ask for a roll               */
/* ---------------------------------------- */

test("a climb's card says what was asked: a player's click brings their roll and nothing else", async () => {
  const me = place(mine());
  const wall = place(npc("Guard"), 100);
  Socket.on("climbStep", (d, u) => Climb._step(d, u));
  await assert.rejects(asPlayer("climbStep", { action: "climb-hold", scene: "s1", token: me.id, total: 30, attack: 1 }), DENIED, "no card");
  const own = await post(false, { content: `<button data-ncm-action="climb-hold" data-token="${me.id}" data-attack="1">`, flags: { [M]: { card: true } } });
  await assert.rejects(asPlayer("climbStep", { action: "climb-hold", scene: "s1", token: me.id, message: own.id, total: 30 }), DENIED, "a card of their own making");
  await assert.rejects(asPlayer("climbStep", { action: "climb-hold", scene: "s1", token: wall.id, total: 1 }), DENIED, "someone else's fall");
  const real = await post(true, { content: `<button type="button" data-ncm-action="climb-hold" data-token="${me.id}" data-attack="17">`, flags: { [M]: { card: true } } });
  assert.equal(Rights.offered("pl1", real.id, "climb-hold", { token: me.id }).attack, "17");
});

test("a masked roll is posted by the GM for those who know them: the readers are worked out there, and no buttons ride along", async () => {
  const doc = npc("Doc Mags");
  await asPlayer("maskedRoll", { content: `<button data-ncm-action="applyDamage">`, speaker: { actor: doc.id }, whisper: ["pl1"], flags: { [M]: { maskedRoll: "real", card: true, plainRoll: true } } });
  const m = chat.at(-1);
  assert.deepEqual([m.whisper, m.flags[M].card, m.flags[M].plainRoll], [["gm1"], undefined, true]);
  assert.doesNotMatch(m.content, /data-ncm-action/);
});

/* ---------------------------------------- */
/*  No GM, and what a player sees           */
/* ---------------------------------------- */

test("no GM on: said in words before anything is rolled or spent", async () => {
  const me = place(runner());
  const guard = place(npc("Guard"), 200);
  me.actor.flags[M] = { hack: { links: { [guard.id]: { name: "Guard", walls: 0, total: 0, aware: true, at: null, vehicle: false } } } };
  asGM(false);
  testUsers.gm.active = false;
  assert.equal(Socket.ready(), false);
  assert.match(notes.at(-1)[1], /GM needs to be connected/);
  assert.equal(await Hack.quickhack(me.actor, HACKS[0]._id, guard.id, { token: me }), null);
  assert.equal(me.actor.flags[M].hack.cooldowns, undefined, "the Cooldown isn't spent");
  assert.equal(chat.length, 0);
  notes.length = 0;
  assert.equal(await Socket.ask("secClaim", {}), null);
  assert.match(notes.at(-1)[1], /GM needs to be connected/);
});

test("NPC health hidden: the carousel's colours and Death Save badge don't give it away", async () => {
  const me = mine();
  const boss = npc("Boss", [], { system: { derivedStats: { hp: { value: 0, max: 40 }, seriouslyWounded: 20, deathSave: { value: 6, penalty: 2, basePenalty: 0 } } } });
  const combat = makeCombat([me, boss]);
  game.combat = combat;
  await Settings.set("npcHealth", "hidden");
  const card = () => Carousel.context(combat).cards.find((c) => c.name !== me.name);
  try {
    asGM(false);
    const seen = card();
    assert.deepEqual([seen.woundTone, seen.deathSave, seen.showWound], ["ok", null, false]);
    asGM(true);
    const gm = card();
    assert.notEqual(gm.woundTone, "ok");
    assert.equal(gm.deathSave, 2);
  } finally {
    await Settings.set("npcHealth", "wound");
  }
});

test("a blind roll keeps its secret from the one who rolled: no smart retry offered", async () => {
  const me = mine();
  const a = { kind: "attack", actorId: me.id, flavor: "smart", ammoType: "smart", total: 12, dv: 15, targets: [] };
  const wait = foundry.applications.api.DialogV2.wait;
  let asked = 0;
  foundry.applications.api.DialogV2.wait = async () => (asked++, null);
  try {
    const open = await post(false, { flags: { [M]: { arsenal: a } } });
    await Arsenal.promptRetry(open);
    assert.equal(asked, 1);
    const blind = await post(false, { blind: true, flags: { [M]: { arsenal: { ...a } } } });
    await Arsenal.promptRetry(blind);
    assert.equal(asked, 1);
  } finally {
    foundry.applications.api.DialogV2.wait = wait;
  }
});

test("every follow-up to a roll is for whoever the roll was for", async () => {
  const { Quality } = await import("../scripts/arsenal/quality.js");
  const { Iconics } = await import("../scripts/arsenal/iconics.js");
  const { Roller } = await import("../scripts/roller/roller.js");
  const { Tarot } = await import("../scripts/roller/tarot.js");
  const { Gear } = await import("../scripts/neonfx/gear.js");
  const me = place(mine());
  const foe = place(npc("Foe"), 100);
  Object.assign(me.actor.system.stats, { luck: { value: 9, max: 9 } });
  me.actor.items.set("heart", { id: "heart", type: "cyberware", name: "Second Heart", system: { isInstalled: true }, flags: {}, update: async () => {} });
  me.actor.items.set("tip", { id: "tip", type: "cyberware", name: "Shock Tip Cyberfinger", system: { isInstalled: true }, flags: {} });
  me.actor.items.set("syn", { id: "syn", type: "cyberware", name: "Synaptic Accelerator", system: { isInstalled: true }, flags: {} });
  const seen = [];
  const was = game.dice3d;
  game.dice3d = { showForRoll: async (r, user, sync, users, blind) => seen.push([users ?? null, !!blind]) };
  const roll = { kind: "skill", title: "Stealth", initial: 3, crit: 0, total: 15, flat: 12, actorId: me.actor.id };
  const one = { ...roll, initial: 1, crit: 6, critFail: true, total: 7 };
  const a = { kind: "damage", actorId: me.actor.id, itemId: "x", tokenId: me.id, targets: [foe.id], table: { die: 6, entries: {} }, equalizer: true };
  const shot = { ...a, kind: "attack", total: 10, dv: 13, flavor: "smart", ammoType: "smart" };
  const press = (action, data = {}) => ({ dataset: { ncmAction: action, ...data } });
  // Each: what it answers, and who does it (the roller, or the GM).
  const all = {
    secondChance: [{ roll }, false, (m) => Roller.edge(m, "secondChance")],
    closeCall: [{ roll: one }, false, (m) => Roller.edge(m, "closeCall")],
    opportunity: [{ roll }, true, (m) => Roller.edge(m, "opportunity")],
    complication: [{ roll: one }, true, (m) => Roller.edge(m, "complication")],
    tarot: [{ roll }, true, (m) => Tarot.click({ isOwner: false }, press("roller-tarot", { target: "", from: m.id }))],
    table: [{ arsenal: a }, false, (m) => Arsenal.rollTable(a, m)],
    equalizer: [{ arsenal: a }, false, (m) => Arsenal.equalize(m)],
    smartRetry: [{ arsenal: shot }, false, (m) => Arsenal.smartRetry(m)],
    netRound: [{ arsenal: a }, false, (m) => Iconics.netRound(a, m)],
    shockTip: [{ arsenal: a }, false, async (m) => {
      await me.actor.update({ [`flags.${M}.-=uses`]: null });
      return Gear.shockTip(me.actor, [foe.id], {}, m);
    }],
    cover: [{ arsenal: a }, true, (m) => Cover.card([{ label: "Wall", before: 10, after: 4 }], m)],
    heart: [{ roll }, false, (m) => Gear._heart(me.actor, press("gear-heart-pass", { item: "heart", from: m.id }), "pass")]
  };
  const reaches = [
    [{}, undefined],
    [{ whisper: ["gm1"], blind: true }, ["gm1"]],
    [{ whisper: ["pl1"] }, ["pl1"]],
    [{ whisper: ["gm1"] }, ["gm1", "pl1"]]
  ];
  await Settings.set("tarotDeck", {});
  try {
    for (const [name, [flags, gm, act]] of Object.entries(all)) {
      for (const [extra, whisper] of reaches) {
        me.actor.system.stats.luck.value = 9;
        for (const key of Object.keys(me.actor.flags[M] ?? {})) delete me.actor.flags[M][key];
        await Settings.set("stakesSession", (Number(Settings.get("stakesSession")) || 0) + 1);
        const message = await post(false, { ...extra, flags: { [M]: structuredClone(flags) } });
        const said = `${name}, ${JSON.stringify(extra)}`;
        chat.length = seen.length = 0;
        chat.push(message);
        asGM(gm);
        await act(message);
        const out = chat.slice(1);
        assert.ok(out.length, `${said}: posted`);
        for (const m of out) {
          assert.deepEqual(m.whisper?.length ? [...m.whisper] : undefined, whisper, said);
          if (extra.blind) assert.equal(m.author.id, "gm1", `${said}: the GM posts it`);
          if (whisper) assert.equal(m.rolls, undefined, `${said}: no dice for the others to see`);
        }
        for (const [users, blind] of seen) assert.deepEqual([users ?? undefined, blind], [whisper, !!extra.blind], `${said}: its 3D dice`);
        if (name === "secondChance") assert.equal(seen.length, 1);
      }
    }
    // What a roll offers its character: their players and the GM, unless the roll was kept.
    for (const [extra, whisper] of reaches) {
      for (const r of [{ ...roll, kind: "deathSave", initial: 10, total: 20 }, { kind: "initiative", initial: 1, actorId: me.actor.id }]) {
        for (const key of Object.keys(me.actor.flags[M] ?? {})) delete me.actor.flags[M][key];
        const message = await post(false, { ...extra, flags: { [M]: { roll: r } } });
        chat.length = 0;
        asGM(false);
        await Gear.onRoll(message, "pl1");
        assert.equal(chat.length, 1, r.kind);
        assert.deepEqual([...chat[0].whisper].sort(), whisper ?? ["gm1", "pl1"], r.kind);
        assert.equal(chat[0].author.id, extra.blind ? "gm1" : "pl1");
        assert.match(chat[0].content, new RegExp(`data-from="${message.id}"`));
      }
    }
    // The GM's Tarot offer: three 6s on a blind roll aren't the roller's to hear of.
    const blind = await post(false, { whisper: ["gm1"], blind: true });
    chat.length = 0;
    asGM(false);
    await Tarot.offer({ ...roll, faces: [6, 6, 6] }, blind);
    assert.deepEqual([chat[0].whisper, chat[0].author.id], [["gm1"], "gm1"]);
    // An area: its later cards follow the attack's, or the damage's when that was the one kept.
    const open = await post(false, {});
    const kept = await post(false, { whisper: ["pl1"] });
    chat.push(blind, open, kept);
    assert.deepEqual(Blast.reach({ attackId: open.id }, open.id), {});
    assert.deepEqual(Blast.reach({ attackId: open.id }, kept.id), Quality.reach(kept));
    assert.deepEqual(Blast.reach({ attackId: kept.id }, blind.id), Quality.reach(blind));
    // The damage card's own cover button says which card it is.
    asGM(true);
    const { damagePiece } = Cover;
    Cover.damagePiece = async () => ({ label: "Table", before: 10, after: 4 });
    try {
      chat.length = 0;
      chat.push(kept);
      await Cover.damage({ scene: "s1", kind: "piece", id: "t" }, 6, { message: kept.id });
      assert.deepEqual(chat.at(-1).whisper, ["pl1"]);
    } finally {
      Cover.damagePiece = damagePiece;
    }
    // A kept roll made again: its card, and its Chain Reaction's dice, for the same people.
    let reach = null;
    me.actor.createRoll = () => ({ rollCard: "modules/cpr-neon-combat-manager/templates/chat-card.hbs", resultTotal: 9, _evaluated: true, async roll() { reach = this[M]?.reach; } });
    for (const [message, whisper] of [[kept, ["pl1"]], [blind, ["gm1"]]]) {
      chat.length = 0;
      await CPR.skillCheck(me.actor, "Stealth", Quality.reach(message));
      assert.deepEqual([chat[0].whisper, !!chat[0].blind, chat[0].rolls], [whisper, !!message.blind, undefined]);
      assert.deepEqual(reach, { whisper, gmOnly: !!message.blind });
    }
  } finally {
    game.dice3d = was;
    asGM(true);
  }
});
