/** Who's aboard: the portraits on a vehicle's token, the occupant target, and the quickhack and attack flows against someone with no token. */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { makeActor, registerSettings, settle, asGM, missingKeys, notes, chat, dice, registry, testUsers } from "./helpers/foundry.mjs";
import { damageRoll, attackRoll } from "./helpers/cpr-rolls.mjs";

const M = "cpr-neon-combat-manager";
const HOME = "cpr-neon-at-home";
const VAS = "mmutons-cyberpunk-red-vas";
const Settings = await registerSettings();
game.socket.emit = () => {};

const tokens = [];
const sceneTokens = { get: (id) => tokens.find((t) => t.id === id)?.document ?? null, [Symbol.iterator]: () => tokens.map((t) => t.document)[Symbol.iterator]() };
const scene = { id: "scene1", tokens: sceneTokens, grid: { size: 100, distance: 2 }, walls: [] };
game.scenes.set(scene.id, scene);
globalThis.canvas = { ready: true, scene, grid: { size: 100 }, dimensions: { size: 100, distance: 2 }, tokens: { placeables: tokens, controlled: [], get: (id) => tokens.find((t) => t.id === id) ?? null }, walls: { placeables: [] } };
let n = 0;
function makeToken(actor, x = 0, { own = true } = {}) {
  const id = `oc${++n}`;
  const token = {
    id, name: actor.name, actor, x, y: 0, w: 100, h: 100, visible: true, center: { x: x + 50, y: 50 },
    get isTargeted() {
      return game.user.targets.has(token);
    },
    setTarget(on = true, { releaseOthers = true } = {}) {
      const set = game.user.targets;
      if (releaseOthers) {
        for (const t of [...set]) {
          if (t === token) continue;
          set.delete(t);
          Hooks.callAll("targetToken", game.user, t, false);
        }
      }
      if (on) set.add(token);
      else set.delete(token);
      Hooks.callAll("targetToken", game.user, token, on);
    }
  };
  token.document = { id, name: actor.name, uuid: `Scene.scene1.Token.${id}`, actor, x, y: 0, width: 1, height: 1, hidden: false, parent: scene, object: token, texture: { src: "ride.webp" } };
  registry.set(token.document.uuid, token.document);
  if (own) actor.getActiveTokens = () => [token];
  tokens.push(token);
  return token;
}

const D = await import("../scripts/chase/occupants-data.js");
const { Occupants, TARGET_FLAG, CONCEAL_FLAG } = await import("../scripts/chase/occupants.js");
const { Registry } = await import("../scripts/conditions/registry.js");
const { Conditions } = await import("../scripts/conditions/engine.js");
const { CPR } = await import("../scripts/cpr.js");
const Rules = await import("../scripts/hack/rules.js");
const { Hack } = await import("../scripts/hack/hack.js");
const { Chase } = await import("../scripts/chase/chase.js");
const { Rides } = await import("../scripts/chase/rides.js");
const { Hud } = await import("../scripts/hud/hud.js");
const { Arsenal } = await import("../scripts/arsenal/arsenal.js");
const { Defense } = await import("../scripts/arsenal/defense.js");
const { Cover } = await import("../scripts/cover/cover.js");
const { Stakes } = await import("../scripts/stakes/stakes.js");

Hooks.on("preCreateActiveEffect", (e, d, o, u) => Conditions.onPreCreate(e, d, o, u));
Hooks.on("createActiveEffect", (e, o, u) => Conditions.onCreate(e, o, u));
Hooks.on("deleteActiveEffect", (e, o, u) => Conditions.onDelete(e, o, u));
Registry.refresh();
Hack.init();
Hack.wait = async () => {};
Chase.init();
Rides.init();
Occupants.init();

const PORT = { name: "Neuroport", type: "cyberware", system: { isInstalled: true } };
const ICE = (id) => ({ _id: id, name: "Self-ICE", type: "cyberware", system: { isInstalled: true } });
const DLV = { _id: "dlv", name: "Drive Land Vehicle", type: "skill", system: { level: 5, stat: "ref" } };
const qh = (name, type, dv, cooldown, quiet, extra = {}) => ({ _id: `qh${Rules.hackKey(name)}`, name, type: "program", flags: { [HOME]: { quickhack: { type, dv, cooldown, quiet, needs: "", ...extra } } } });
const HACKS = [qh("Synapse Burnout", "Combat", 10, 10, false), qh("Overheat", "Combat", 8, 6, false), qh("Engine Kill", "Control", 10, 6, false, { vehicle: true })];

function person(name, items = [], data = {}) {
  const actor = makeActor({ name, ...data }, items);
  for (const i of actor.items) i.actor = actor;
  registry.set(actor.uuid, actor);
  game.actors.set(actor.id, actor);
  return actor;
}
/** A ride with people in its seats (the first drives), and its token. */
function ride(name, people = [], { x = 300, seats = Math.max(2, people.length) } = {}) {
  const actor = makeActor({ name, type: "mook", system: { stats: { move: { value: 20 } }, derivedStats: { hp: { value: 50, max: 50 } } } });
  actor.flags[VAS] = { positions: Array.from({ length: seats }, (_, i) => ({ id: `s${i}`, order: i, name: i ? `Passenger Seat${i > 1 ? ` ${i}` : ""}` : "Driver's Seat", occupants: people[i] ? [people[i].uuid] : [] })) };
  registry.set(actor.uuid, actor);
  return { actor, token: makeToken(actor, x) };
}
function netrunner(name = "Lattice", rank = 6, { token = true } = {}) {
  const actor = person(name, [
    { _id: "roleNet", name: "Netrunner", type: "role", system: { rank } },
    { _id: "deck1", name: "Cyberdeck", type: "cyberdeck", system: { equipped: "equipped", installedItems: { list: HACKS.map((h) => h._id) } } },
    ...HACKS
  ]);
  actor.system.roleInfo = { activeNetRole: "roleNet" };
  return { actor, token: token ? makeToken(actor) : null };
}
const lastCard = () => chat.at(-1);
const key = (token, actor) => `${token.id}~${actor.id}`;

beforeEach(async () => {
  asGM(true);
  for (const u of Object.values(testUsers)) {
    u.targets = new Set();
    delete u.flags[M];
  }
  Occupants._mine = undefined;
  notes.length = 0;
  chat.length = 0;
  dice.length = 0;
  tokens.length = 0;
  game.combat = null;
  for (const [k, v] of Object.entries({ hackFlow: true, hackFx: false, chaseGrid: true, conditionChat: "off", occupantTokens: true, occupantsShown: "shown", arsenalDefense: true, arsenalDefenseMelee: "prompt", coverOn: true })) await Settings.set(k, v);
});

/* ---------------------------------------- */
/*  Pure                                    */
/* ---------------------------------------- */

test("a link key: a token's own id, or the vehicle's token and the occupant's actor", () => {
  assert.equal(D.linkKey("tokA"), "tokA");
  assert.equal(D.linkKey("tokA", "actB"), "tokA~actB");
  assert.equal(D.linkKey(null, "actB"), null);
  assert.deepEqual(D.parseLinkKey("tokA"), { tokenId: "tokA", actorId: null, occupant: false });
  assert.deepEqual(D.parseLinkKey("tokA~actB"), { tokenId: "tokA", actorId: "actB", occupant: true });
  assert.deepEqual(D.parseLinkKey(undefined), { tokenId: null, actorId: null, occupant: false });
  // Safe where it's used: one segment of a flag path, one part of a HUD key.
  assert.ok(!/[.:]/.test(D.KEY_SEP));
});

test("who sees what of a vehicle's occupants: the GM, those with a stake in it, the GM's word on it, the world's default", () => {
  const v = D.rowView;
  assert.equal(v({ gm: true, hidden: true, concealed: true, mode: "gm" }), "full");
  assert.equal(v({ hidden: true, knows: true }), "none", "a hidden vehicle shows a player nothing");
  assert.equal(v({ knows: true, concealed: true, mode: "gm" }), "full", "its owner, or someone with one of theirs aboard");
  assert.deepEqual(D.SHOWN.map((mode) => v({ mode })), ["full", "silhouette", "none"]);
  assert.equal(v({ mode: "nonsense" }), "full");
  // The GM's word on one vehicle beats the default, either way.
  assert.equal(v({ concealed: true, mode: "shown" }), "silhouette");
  assert.equal(v({ concealed: true, mode: "gm" }), "none");
  assert.equal(v({ concealed: false, mode: "gm" }), "full");
  assert.equal(v({ concealed: false, mode: "silhouettes" }), "full");
});

test("names and dispositions as Foundry would give that actor's token", () => {
  const T = CONST.TOKEN_DISPLAY_MODES;
  assert.deepEqual([T.NONE, T.CONTROL, T.OWNER_HOVER, T.HOVER, T.OWNER, T.ALWAYS].map((displayName) => D.nameShown({ displayName })), [false, false, false, true, false, true]);
  assert.equal(D.nameShown({ owner: true, displayName: T.NONE }), true);
  assert.equal(D.nameShown({ gm: true }), true);
  assert.deepEqual([-1, 0, 1, -2, 7].map((d) => D.dispositionShown(d)), ["hostile", "neutral", "friendly", null, null]);
  assert.equal(D.dispositionShown(-2, { gm: true }), "secret");
});

test("the portraits: seat order, the driver first, silhouettes with the seat only, the pick, others' pips, a count past what fits", () => {
  const T = CONST.TOKEN_DISPLAY_MODES;
  const people = [
    { uuid: "Actor.a", name: "Doc Mags", img: "doc.webp", seat: "Driver's Seat", driver: true, linked: true, displayName: T.HOVER, disposition: -1 },
    { uuid: "Actor.b", name: "Meat", img: "meat.webp", seat: "Passenger Seat", displayName: T.OWNER, disposition: 1, owner: true },
    { uuid: "Actor.c", name: "Nix", img: "nix.webp", seat: "Back Seat", displayName: T.NONE, disposition: -2 }
  ];
  const full = D.portraits(people, { view: "full", picked: "Actor.c", pips: { "Actor.a": ["#f00"] } });
  assert.equal(full.more, 0);
  assert.deepEqual(full.list.map((p) => [p.name, p.img, p.seat, p.driver, p.linked, p.anon, p.disposition, p.picked, p.pips]), [
    ["Doc Mags", "doc.webp", "Driver's Seat", true, true, false, "hostile", false, ["#f00"]],
    ["Meat", "meat.webp", "Passenger Seat", false, false, false, "friendly", false, []],
    [null, "nix.webp", "Back Seat", false, false, false, null, true, []]
  ], "a face whose token wouldn't name them has no name; a secret disposition isn't told");
  assert.equal(D.portraits(people, { view: "full", gm: true }).list[2].name, "Nix");
  assert.equal(D.portraits(people, { view: "full", gm: true }).list[2].disposition, "secret");
  assert.equal(D.portraits(people, { view: "full", knows: true }).list[2].name, "Nix", "aboard with them, you know who they are");
  // Silhouettes: the seat, and nothing else of anyone who isn't yours.
  const anon = D.portraits(people, { view: "silhouette" });
  assert.deepEqual(anon.list.map((p) => [p.name, p.img, p.seat, p.anon, p.linked, p.disposition, p.driver]), [
    [null, null, "Driver's Seat", true, false, null, true],
    ["Meat", "meat.webp", "Passenger Seat", false, false, "friendly", false],
    [null, null, "Back Seat", true, false, null, false]
  ]);
  assert.deepEqual(D.portraits(people, { view: "none" }), { list: [], more: 0 });
  assert.deepEqual(D.portraits([], { view: "full" }), { list: [], more: 0 }, "an empty vehicle shows nothing");
  // More than fit: the last place is the count.
  const bus = Array.from({ length: 9 }, (_, i) => ({ uuid: `Actor.${i}`, name: `P${i}`, seat: `Seat ${i}`, driver: i === 0 }));
  const row = D.portraits(bus, { view: "full", gm: true });
  assert.deepEqual([row.list.length, row.more, row.list[0].driver], [D.MAX_PORTRAITS - 1, 4, true]);
  assert.deepEqual([D.portraits(bus.slice(0, D.MAX_PORTRAITS), { gm: true }).list.length, D.portraits(bus.slice(0, D.MAX_PORTRAITS), { gm: true }).more], [D.MAX_PORTRAITS, 0]);
  // What they're called on a card: a name that's yours to know, else the vehicle and the seat.
  assert.equal(D.label({ name: "Doc Mags", ride: "Thorton Galena", seat: "Driver's Seat" }), "Doc Mags");
  assert.equal(D.label({ name: null, ride: "Thorton Galena", seat: "Driver's Seat" }), "Thorton Galena · Driver's Seat");
});

test("who the target is: a token of its own first, else the occupant picked, else nothing here", () => {
  const p = D.precedence;
  assert.deepEqual(p({ targets: ["a"] }), { kind: "token", id: "a" });
  assert.deepEqual(p({ targets: ["car"], occupant: "car" }), { kind: "occupant", id: "car" });
  assert.deepEqual(p({ targets: [], occupant: "car" }), { kind: "occupant", id: "car" });
  assert.deepEqual(p({ targets: ["a"], occupant: "car" }), { kind: "token", id: "a" }, "a real token beats the pick");
  assert.equal(p({ targets: ["a", "car"], occupant: "car" }), null, "several at once name no one");
  assert.equal(p({ targets: [] }), null);
  const t = { scene: "s1", vehicleTokenId: "car", actorUuid: "Actor.a" };
  assert.equal(D.targetHolds(t, { scene: "s1", tokens: ["car"], aboard: ["Actor.a"] }), true);
  assert.equal(D.targetHolds(t, { scene: "s2", tokens: ["car"], aboard: ["Actor.a"] }), false, "another scene");
  assert.equal(D.targetHolds(t, { scene: "s1", tokens: [], aboard: ["Actor.a"] }), false, "the token's gone");
  assert.equal(D.targetHolds(t, { scene: "s1", tokens: ["car"], aboard: [] }), false, "they got out");
  assert.equal(D.targetHolds(null), false);
});

test("the row sits over the token, sized by the zoom, on the screen", () => {
  const screen = { w: 1000, h: 800 };
  const at = D.layout({ count: 3, rect: { x: 400, y: 300, w: 100, h: 100 }, screen });
  assert.deepEqual(at, { size: 36, left: 392, top: 258, width: 116, below: false });
  // Zoomed out the portraits stop shrinking; zoomed in they stop growing.
  assert.equal(D.layout({ count: 1, rect: { x: 400, y: 300, w: 20, h: 20 }, screen }).size, D.SIZE.min);
  assert.equal(D.layout({ count: 1, rect: { x: 400, y: 300, w: 600, h: 600 }, screen }).size, D.SIZE.max);
  // No room above: under the token. Off an edge: pulled back in.
  const top = D.layout({ count: 2, rect: { x: 400, y: 10, w: 100, h: 100 }, screen });
  assert.deepEqual([top.below, top.top], [true, 116]);
  assert.equal(D.layout({ count: 4, rect: { x: -40, y: 300, w: 100, h: 100 }, screen }).left, D.SIZE.off);
  assert.equal(D.layout({ count: 4, rect: { x: 960, y: 300, w: 100, h: 100 }, screen }).left, 1000 - 156 - D.SIZE.off);
  assert.equal(D.layout({ count: 0, rect: { x: 0, y: 100, w: 100, h: 100 } }).width, 0);
});

test("Cyberpunk RED's damage card: the vehicle's entry becomes the occupant's, by actor", () => {
  const entry = (name, actorId, tokenId) => `<div class="text-left text-small">\n            1.  ${name}\n          <a class="clickable"\n             data-action="applyDamage"\n             data-scope="local"\n             data-actor-id="${actorId}"\n             data-token-id="${tokenId}"\n             data-total-damage="14">x</a></div>`;
  const card = `<div class="rollcard">${entry("Thorton Galena", "carActor", "carTok")}${entry("Guard", "gActor", "gTok")}</div>`;
  const out = D.retargetCard(card, "carTok", { actorId: "docActor", name: "Doc <Mags>" });
  assert.match(out, /1\.\s+Doc &lt;Mags&gt;\s+<a class="clickable"/);
  assert.match(out, /data-actor-id="docActor"\s+data-token-id=""/);
  assert.match(out, /data-actor-id="gActor"\s+data-token-id="gTok"/, "the others are left alone");
  assert.ok(!out.includes("carActor") && !out.includes("Thorton Galena"));
  assert.equal(D.retargetCard(card, "nope", { actorId: "x", name: "y" }), card);
  assert.equal(D.retargetCard(card, "carTok", {}), card);
});

/* ---------------------------------------- */
/*  The row                                 */
/* ---------------------------------------- */

test("a vehicle's row: everyone aboard for the GM, by the world's setting and the GM's word for a player with no stake in it", async () => {
  const doc = person("Doc Mags", [DLV, PORT]);
  const meat = person("Meat");
  const car = ride("Thorton Galena", [doc, meat]);
  doc.prototypeToken = { texture: { src: "doc-token.webp" }, displayName: CONST.TOKEN_DISPLAY_MODES.HOVER, disposition: -1 };
  await Rides.link(doc, car.token.id);

  const gm = Occupants.context(car.token);
  assert.deepEqual(gm.list.map((p) => [p.name, p.img, p.seat, p.driver, p.linked, p.disposition]), [
    ["Doc Mags", "doc-token.webp", "Driver's Seat", true, true, "hostile"],
    ["Meat", "icons/svg/mystery-man.svg", "Passenger Seat", false, false, null]
  ]);
  assert.deepEqual([gm.view, gm.gm, gm.concealed, gm.suit], ["full", true, false, false]);
  // The row's HTML: a wheel on the driver, the link mark, and the GM's eye; names escaped into the tooltip.
  const html = Occupants.html(gm).join("");
  assert.equal((html.match(/data-occ="pick"/g) ?? []).length, 2);
  assert.match(html, /fa-dharmachakra/);
  assert.match(html, /ncm-occ-link/);
  assert.match(html, /data-occ="conceal"/);
  assert.match(html, /Doc Mags · Driver&#39;s Seat · hostile · at the wheel, by Personal Link · click to target/);

  // A player with no one aboard and no claim on the car.
  asGM(false);
  for (const a of [doc, meat, car.actor]) a.isOwner = false;
  let row = Occupants.context(car.token);
  assert.deepEqual(row.list.map((p) => [p.name, p.anon]), [["Doc Mags", false], [null, false]], "shown: a name only where their token would give it");
  assert.ok(!Occupants.html(row).join("").includes("data-occ=\"conceal\""), "the eye is the GM's");
  await Settings.set("occupantsShown", "silhouettes");
  row = Occupants.context(car.token);
  assert.deepEqual(row.list.map((p) => [p.name, p.img, p.seat, p.anon]), [[null, null, "Driver's Seat", true], [null, null, "Passenger Seat", true]]);
  assert.match(Occupants.html(row).join(""), /Someone · Driver&#39;s Seat · at the wheel/);
  assert.equal(Occupants.label(car.token, doc), "Thorton Galena · Driver's Seat");
  await Settings.set("occupantsShown", "gm");
  assert.equal(Occupants.context(car.token), null);
  // One of theirs aboard: they know who's in it, whatever the setting.
  meat.isOwner = true;
  assert.deepEqual(Occupants.context(car.token).list.map((p) => p.name), ["Doc Mags", "Meat"]);
  meat.isOwner = false;
  // The GM's word on this vehicle.
  car.actor.flags[M] = { [CONCEAL_FLAG]: false };
  assert.equal(Occupants.context(car.token).view, "full");
  await Settings.set("occupantsShown", "shown");
  car.actor.flags[M][CONCEAL_FLAG] = true;
  assert.equal(Occupants.context(car.token).view, "silhouette");
  // A hidden vehicle shows nothing; an empty one shows nothing to anyone.
  car.actor.flags[M] = {};
  car.token.document.hidden = true;
  assert.equal(Occupants.context(car.token), null);
  asGM(true);
  assert.equal(Occupants.setConcealed(car.actor, true) instanceof Promise, true);
  await settle();
  assert.equal(Occupants.concealed(car.actor), true);
  assert.equal(Occupants.context(car.token).concealed, true);
  await Occupants.setConcealed(car.actor, null);
  assert.equal(Occupants.concealed(car.actor), null);
  assert.equal(Occupants.context(ride("Parked", []).token), null);
  assert.equal(Occupants.context(makeToken(person("On Foot"))), null, "not a ride");
});

test("which rows show: the vehicle hovered, controlled, targeted, or holding someone's pick", async () => {
  const doc = person("Doc Mags");
  const car = ride("Thorton Galena", [doc]);
  const van = ride("Villefort Columbus", [person("Meat")], { x: 600 });
  const walker = makeToken(person("On Foot"), 900);
  assert.deepEqual(Occupants.wanted(), []);
  Hooks.callAll("hoverToken", car.token, true);
  Hooks.callAll("hoverToken", walker, true);
  assert.deepEqual(Occupants.wanted().map((t) => t.id), [], "only the last one hovered, and it's no ride");
  Hooks.callAll("hoverToken", car.token, true);
  assert.deepEqual(Occupants.wanted().map((t) => t.id), [car.token.id]);
  Occupants._hover = null;
  canvas.tokens.controlled = [van.token];
  assert.deepEqual(Occupants.wanted().map((t) => t.id), [van.token.id]);
  canvas.tokens.controlled = [];
  game.user.targets.add(car.token);
  assert.deepEqual(Occupants.wanted().map((t) => t.id), [car.token.id]);
  game.user.targets.clear();
  // Another user's pick shows its row here, with their pip on the portrait.
  testUsers.player.flags[M] = { [TARGET_FLAG]: { scene: "scene1", vehicleTokenId: van.token.id, actorUuid: Occupants.people(van.actor)[0].uuid } };
  testUsers.player.color = "#ff00aa";
  assert.deepEqual(Occupants.wanted().map((t) => t.id), [van.token.id]);
  const row = Occupants.context(van.token);
  assert.deepEqual(row.list[0].pips, ["#ff00aa"]);
  assert.equal(row.list[0].picked, false);
  assert.match(Occupants.html(row).join(""), /ncm-occ-pips"><i style="background:#ff00aa"/);
  // Off for the world: nothing.
  await Settings.set("occupantTokens", false);
  assert.equal(Occupants.target(testUsers.player), null);
});

test("on the page: one row per vehicle over its token, redrawn only when it changes, gone with the token or the scene; clicks pick, a context click opens a sheet", async () => {
  const made = [];
  const el = () => {
    const node = {
      children: [], dataset: {}, listeners: {}, hidden: false, innerHTML: "", className: "",
      style: { props: {}, setProperty(k, v) {
        this.props[k] = v;
      } },
      append(child) {
        node.children.push(child);
        child.parent = node;
      },
      remove() {
        node.removed = true;
        if (node.parent) node.parent.children = node.parent.children.filter((c) => c !== node);
      },
      addEventListener(name, fn) {
        node.listeners[name] = fn;
      }
    };
    made.push(node);
    return node;
  };
  const body = el();
  globalThis.document = { createElement: el, body };
  globalThis.window = { innerWidth: 1600, innerHeight: 900 };
  canvas.stage = { scale: { x: 0.5 }, worldTransform: { a: 0.5, d: 0.5, tx: 100, ty: 200 } };

  const doc = person("Doc Mags");
  const meat = person("Meat");
  const car = ride("Thorton Galena", [doc, meat], { x: 1000 });
  assert.equal(Occupants.render(), null, "nothing hovered, nothing drawn");
  assert.equal(body.children.length, 0);
  Hooks.callAll("hoverToken", car.token, true);
  const host = Occupants.render();
  assert.deepEqual([host.id, body.children.length, host.children.length], ["ncm-occupants", 1, 1]);
  const row = host.children[0];
  assert.deepEqual([row.className, row.dataset.token], ["ncm-occ-row", car.token.id]);
  assert.equal((row.innerHTML.match(/data-occ="pick"/g) ?? []).length, 2);
  // Over the token: at half zoom a 100px token is 50px wide at (600, 200); three chips of 22px (two portraits and the GM's eye).
  assert.deepEqual([row.style.left, row.style.top, row.style.props["--ncm-occ-size"]], ["588px", "172px", "22px"]);
  // Nothing changed: the row's HTML isn't written again. A pan only moves it.
  row.innerHTML = "kept";
  Occupants.render();
  assert.equal(row.innerHTML, "kept");
  canvas.stage.worldTransform.tx = 300;
  Occupants.place();
  assert.equal(row.style.left, "788px");
  // A pick redraws it with the ring.
  await Occupants.pick(car.token, meat);
  Occupants.render();
  assert.match(row.innerHTML, /is-picked/);

  // Clicks: a portrait picks (again: lets go), the eye conceals; a context click opens the sheet of one you own.
  const click = (occ, uuid, extra = {}) => ({
    shiftKey: false, preventDefault() {}, stopPropagation() {}, ...extra,
    target: { closest: (sel) => (sel === "[data-occ]" ? { dataset: { occ, uuid }, closest: () => row } : null) }
  });
  await host.listeners.click(click("pick", doc.uuid));
  assert.equal(Occupants.target().actor, doc);
  await host.listeners.click(click("pick", doc.uuid));
  assert.equal(Occupants.target(), null);
  await host.listeners.click(click("conceal"));
  assert.equal(Occupants.concealed(car.actor), true);
  let opened = null;
  doc.sheet = { render: () => (opened = doc) };
  meat.sheet = { render: () => (opened = meat) };
  meat.isOwner = false;
  host.listeners.contextmenu(click("pick", meat.uuid));
  assert.equal(opened, null, "not yours: no sheet");
  host.listeners.contextmenu(click("pick", doc.uuid));
  assert.equal(opened, doc);

  // The token goes: its row with it; the last row takes the container.
  Hooks.callAll("deleteToken", car.token.document);
  assert.equal(row.removed, true);
  tokens.length = 0;
  assert.equal(Occupants.render(), null);
  assert.deepEqual([Occupants.el, Occupants.rows.size, body.children.length], [null, 0, 0]);
  // A scene torn down leaves nothing behind.
  const van = ride("Villefort Columbus", [doc]);
  Hooks.callAll("hoverToken", van.token, true);
  assert.ok(Occupants.render());
  Hooks.callAll("canvasTearDown");
  assert.deepEqual([Occupants.el, Occupants.rows.size, body.children.length], [null, 0, 0]);
  Occupants._hover = null;
  delete canvas.stage;
  delete globalThis.document;
  delete globalThis.window;
});

/* ---------------------------------------- */
/*  The occupant target                     */
/* ---------------------------------------- */

test("picking a portrait: an occupant target with the vehicle's token targeted, let go by a second click or by targeting elsewhere", async () => {
  const doc = person("Doc Mags");
  const meat = person("Meat");
  const car = ride("Thorton Galena", [doc, meat]);
  const guard = makeToken(person("Guard"), 800);

  const got = await Occupants.pick(car.token, doc, { toggle: true });
  assert.deepEqual([got.vehicleTokenId, got.actor, got.seat, got.name], [car.token.id, doc, "Driver's Seat", "Doc Mags"]);
  assert.deepEqual(game.user.flags[M][TARGET_FLAG], { scene: "scene1", vehicleTokenId: car.token.id, actorUuid: doc.uuid });
  assert.deepEqual([...game.user.targets], [car.token], "core targeting shows the vehicle");
  assert.equal(Occupants.context(car.token).list[0].picked, true);
  assert.match(Occupants.html(Occupants.context(car.token)).join(""), /is-picked[^>]*aria-pressed="true"/);
  // The one resolver: the occupant, with the vehicle's token to measure to and a key of their own.
  assert.deepEqual(Occupants.meant(), { actor: doc, token: car.token, name: "Doc Mags", key: key(car.token, doc), occupant: true, seat: "Driver's Seat", seatId: "s0", uuid: doc.uuid });
  assert.deepEqual(Occupants.actorsOf([...game.user.targets]), [doc]);

  // Another portrait moves the pick; the same one again lets go, and the vehicle with it.
  await Occupants.pick(car.token, meat, { toggle: true });
  assert.equal(Occupants.target().actor, meat);
  assert.equal(await Occupants.pick(car.token, meat, { toggle: true }), null);
  assert.equal(Occupants.target(), null);
  assert.equal(game.user.flags[M]?.[TARGET_FLAG], undefined);
  assert.equal(game.user.targets.size, 0);
  assert.equal(Occupants.meant(), null);

  // Targeting something else lets go of it; a real token is then the target.
  await Occupants.pick(car.token, doc);
  guard.setTarget(true, { releaseOthers: true });
  await settle();
  assert.equal(Occupants.target(), null);
  assert.deepEqual([Occupants.meant().actor.name, Occupants.meant().occupant, Occupants.meant().key], ["Guard", false, guard.id]);
  // Shift: the pick joins the user's other targets; several at once name no one target.
  await Occupants.pick(car.token, doc, { add: true });
  assert.deepEqual([...game.user.targets].map((t) => t.id).sort(), [car.token.id, guard.id].sort());
  assert.equal(Occupants.target().actor, doc);
  assert.equal(Occupants.meant(), null);
  assert.deepEqual(Occupants.actorsOf([...game.user.targets]).map((a) => a.name).sort(), ["Doc Mags", "Guard"]);
  // Untargeting the vehicle by hand lets go too.
  car.token.setTarget(false, { releaseOthers: false });
  await settle();
  assert.equal(Occupants.target(), null);

  // Nothing targeted and nothing picked: the caller's fallback.
  game.user.targets.clear();
  assert.deepEqual(Occupants.meant({ fallback: () => ({ actor: meat, token: null }) }), { actor: meat, token: null, name: "Meat", key: null, occupant: false, fallback: true });
  // The api's clear.
  await Occupants.pick(car.token, doc);
  await Occupants.clear({ release: true });
  assert.deepEqual([Occupants.target(), game.user.targets.size], [null, 0]);
  // Someone who isn't aboard can't be picked.
  assert.equal(await Occupants.pick(car.token, person("Stranger")), null);
});

test("an occupant with a token of their own on the scene: that token is targeted, the Foundry way, and no occupant target is kept", async () => {
  const doc = person("Doc Mags");
  const car = ride("Thorton Galena", [doc]);
  const own = makeToken(doc, 320);
  const guard = makeToken(person("Guard"), 800);
  assert.equal(Occupants.context(car.token).list[0].token, true);
  assert.match(Occupants.html(Occupants.context(car.token)).join(""), /click to target their token/);
  const got = await Occupants.pick(car.token, doc, { toggle: true });
  assert.equal(got.token, own);
  assert.deepEqual([...game.user.targets], [own]);
  assert.equal(Occupants.target(), null);
  assert.deepEqual([Occupants.meant().actor, Occupants.meant().key, Occupants.meant().occupant], [doc, own.id, false]);
  // Again: untargeted (as a click on a targeted token does). With shift it adds.
  await Occupants.pick(car.token, doc, { toggle: true });
  assert.equal(game.user.targets.size, 0);
  guard.setTarget(true);
  await Occupants.pick(car.token, doc, { add: true, toggle: true });
  assert.deepEqual([...game.user.targets].map((t) => t.id).sort(), [guard.id, own.id].sort());
});

test("the pick stops holding when they get out, the token goes, or the scene changes; and it's each user's own", async () => {
  const doc = person("Doc Mags");
  const car = ride("Thorton Galena", [doc]);
  await Occupants.pick(car.token, doc);
  assert.equal(Occupants.target().actor, doc);
  assert.equal(Occupants.target(testUsers.player), null, "the player has none");
  canvas.scene.id = "elsewhere";
  assert.equal(Occupants.target(), null);
  canvas.scene.id = "scene1";
  car.actor.flags[VAS].positions[0].occupants = [];
  assert.equal(Occupants.target(), null);
  car.actor.flags[VAS].positions[1].occupants = [doc.uuid];
  assert.equal(Occupants.target().seat, "Passenger Seat", "still aboard, another seat");
  tokens.length = 0;
  assert.equal(Occupants.target(), null);
  assert.equal(Occupants.forTargets([car.token], null), null);
});

test("the Action HUD on a vehicle's token: the one of yours you picked from its portraits, else the old guess", async () => {
  const doc = person("Doc Mags", [DLV]);
  const meat = person("Meat");
  const car = ride("Thorton Galena", [doc, meat]);
  canvas.tokens.controlled = [car.token];
  assert.equal(Hud.target().actor, doc, "the driver, as before");
  await Occupants.pick(car.token, meat);
  assert.equal(Occupants.rider(car.token), meat);
  assert.deepEqual([Hud.target().actor, Hud.target().token], [meat, car.token]);
  // Not yours: no acting for them.
  meat.isOwner = false;
  assert.equal(Occupants.rider(car.token), null);
  assert.equal(Hud.target().actor, doc);
  canvas.tokens.controlled = [];
});

/* ---------------------------------------- */
/*  Quickhacking                            */
/* ---------------------------------------- */

test("Jack In, Breach and a quickhack on someone aboard with no token: a link under their own key, measured and drawn to the vehicle", async () => {
  const run = netrunner();
  const doc = person("Doc Mags", [DLV, ICE("i1")]);
  const meat = person("Meat");
  const car = ride("Thorton Galena", [doc, meat]);
  const sent = [];
  const { HackFx } = await import("../scripts/hack/fx.js");
  const real = HackFx.send;
  HackFx.send = (beat, ctx) => sent.push([beat, ctx.runner, ctx.target]);

  await Occupants.pick(car.token, doc);
  dice.push(7, 4); // Interface 6 + 7 against WILL 5 + 4
  const inn = await Hack.jackIn(run.actor, { token: run.token });
  assert.deepEqual([inn.won, inn.walls], [true, 1]);
  const k = key(car.token, doc);
  const link = Hack.state(run.actor).links[k];
  assert.deepEqual([link.name, link.vehicle, link.walls, link.occupant], ["Doc Mags", false, 1, doc.uuid], "against the person, not the vehicle");
  assert.equal(Hack.state(run.actor).links[car.token.id], undefined);
  assert.match(lastCard().content, /Lattice jacks in to Doc Mags/);
  assert.match(lastCard().content, /Aboard Thorton Galena \(Driver&#39;s Seat\)/);
  assert.deepEqual(sent.at(-1), ["jackIn", run.token.id, car.token.id], "the animation goes to the vehicle's token");
  const [l] = Hack.links(run.actor);
  assert.deepEqual([l.id, l.token, l.actor, l.name, l.occupant], [k, car.token, doc, "Doc Mags", true]);
  assert.equal(await Hack.jackIn(run.actor, { token: run.token }), null, "already in");
  // The Action HUD names them, and its keys still split on colons.
  const entries = Hack.entries(run.actor, run.token);
  assert.ok(entries.some((e) => e.run === `hack:breach:${k}` && /Doc Mags/.test(e.label)));
  assert.equal(`hack:breach:${k}`.split(":").length, 3);

  // Breach (6 + 5 beats DV6), then Synapse Burnout (6 + 8 against DV10): the damage is the occupant's, by actor.
  dice.push(5);
  assert.equal((await Hack.breach(run.actor, k, { token: run.token })).down, true);
  assert.equal(Hack.state(run.actor).links[k].walls, 0);
  assert.deepEqual(sent.at(-1), ["breach", run.token.id, car.token.id]);
  dice.push(8);
  const hit = await Hack.quickhack(run.actor, "qhsynapseburnout", null, { token: run.token });
  await settle();
  assert.deepEqual([hit.hit, hit.damage], [true, "3d6"]);
  assert.ok(sent.some(([beat, , target]) => beat === "upload" && target === car.token.id));
  const card = chat.find((m) => /hack-damage/.test(m.content)).content;
  assert.match(card, new RegExp(`data-actors="${doc.uuid}"`));
  assert.match(card, /data-targets=""/, "never the vehicle");
  const hp = doc.system.derivedStats.hp.value;
  dice.push(4, 4, 4);
  const rolled = await Hack.rollDamage(run.actor, { title: "Synapse Burnout", formula: "3d6", targets: "", actors: doc.uuid });
  assert.equal(rolled.total, 12);
  assert.match(lastCard().content, /Doc Mags/);
  assert.match(lastCard().content, /applyDamage/, "an Apply card for them");
  assert.equal(doc.system.derivedStats.hp.value, hp, "nothing applied by itself");
  assert.equal(car.actor.system.derivedStats.hp.value, 50);
  // A condition lands on them, not on the vehicle.
  game.time.worldTime += 100000;
  dice.push(8);
  const burn = await Hack.quickhack(run.actor, "qhoverheat", k, { token: run.token });
  await settle();
  assert.equal(burn.hit, true);
  assert.ok(Conditions.has(burn.condition, doc));
  assert.equal(Conditions.has(burn.condition, car.actor), false);
  // A vehicle quickhack doesn't run on a person aboard.
  game.time.worldTime += 100000;
  assert.equal(await Hack.quickhack(run.actor, "qhenginekill", k, { token: run.token }), null);

  // Jack Out, by the key.
  assert.equal(await Hack.jackOut(run.actor, k, { token: run.token }), 1);
  assert.deepEqual(Hack.state(run.actor).links, {});
  assert.match(lastCard().content, /Doc Mags/);
  // A macro's way in: the vehicle's token and who aboard it.
  game.user.targets.clear();
  await Occupants.clear();
  dice.push(7, 4);
  assert.equal((await Hack.jackIn(run.actor, { token: run.token, target: car.token, occupant: meat })).won, true);
  assert.ok(Hack.state(run.actor).links[key(car.token, meat)]);
  assert.equal(await Hack.jackIn(run.actor, { token: run.token, target: car.token, occupant: person("Stranger") }), null, "not aboard");
  HackFx.send = real;
});

test("the linked driver, end to end: their portrait, their Passwalls, then the vehicle", async () => {
  const run = netrunner();
  const doc = person("Doc Mags", [DLV, PORT, ICE("i1"), ICE("i2")]);
  const car = ride("Thorton Galena", [doc]);
  await Rides.link(doc, car.token.id);
  chat.length = 0;

  // Straight at the vehicle: turned away, the driver's in the way.
  car.token.setTarget(true);
  assert.equal(await Hack.jackIn(run.actor, { token: run.token }), null);
  assert.match(lastCard().content, /Doc Mags is between Lattice and Thorton Galena/);
  assert.equal(Hack.dashBlock(run.actor, car.actor).why, "driver");

  // The driver has no token: their portrait. Jack In, and both Passwalls down.
  await Occupants.pick(car.token, doc);
  dice.push(7, 4);
  assert.equal((await Hack.jackIn(run.actor, { token: run.token })).walls, 2);
  const k = key(car.token, doc);
  assert.equal(Hack.dashBlock(run.actor, car.actor).why, "driver", "their Passwalls are still up");
  dice.push(5); // 11 against DV8
  assert.equal((await Hack.breach(run.actor, null, { token: run.token })).down, true);
  assert.equal(Hack.dashBlock(run.actor, car.actor).why, "driver", "one left");
  dice.push(5);
  assert.equal((await Hack.breach(run.actor, k, { token: run.token })).down, true);
  assert.equal(Hack.dashBlock(run.actor, car.actor).why, null);

  // Now the vehicle itself: let go of the portrait, the token is the target.
  await Occupants.pick(car.token, doc, { toggle: true });
  assert.equal(Occupants.target(), null);
  car.token.setTarget(true);
  dice.push(7, 4);
  const inn = await Hack.jackIn(run.actor, { token: run.token });
  assert.equal(inn.won, true);
  assert.equal(Hack.state(run.actor).links[car.token.id].vehicle, true);
  assert.deepEqual(Object.keys(Hack.state(run.actor).links).sort(), [car.token.id, k].sort());
  // With both links, the one acted on follows what's aimed at: the portrait, or the token.
  assert.equal(Hack._link(run.actor).id, car.token.id);
  await Occupants.pick(car.token, doc);
  assert.equal(Hack._link(run.actor).id, k);
});

test("someone aboard throws a Netrunner out: Eject on their Action HUD, the lockout under their key", async () => {
  const run = netrunner();
  const doc = person("Doc Mags", [{ _id: "conc", name: "Concentration", type: "skill", system: { level: 4, stat: "will" } }]);
  const car = ride("Thorton Galena", [doc]);
  await Occupants.pick(car.token, doc);
  dice.push(2, 9); // 8 against 14: they know
  const inn = await Hack.jackIn(run.actor, { token: run.token });
  assert.equal(inn.aware, true);
  const k = key(car.token, doc);
  assert.match(lastCard().content, new RegExp(`data-ncm-action="hack-eject"[^>]*data-actor="${doc.uuid}"[^>]*data-runner="${run.token.id}"`));
  assert.deepEqual(Hack.keysOf(doc), [k]);
  assert.deepEqual(Hack.intruders(null, Hack.keysOf(doc)).map((x) => [x.runner.id, x.key]), [[run.token.id, k]]);
  assert.deepEqual(Hack.intruders(car.token), [], "they're in the driver, not in the vehicle");
  assert.ok(Hack.entries(doc, car.token).some((e) => e.run === `hack:eject:${run.token.id}`), "Eject, for the one aboard (the HUD hands them the vehicle's token)");

  const real = CPR.skillCheck;
  CPR.skillCheck = async () => ({ total: 30 });
  const out = await Hack.eject(doc, run.token.id, { token: car.token });
  CPR.skillCheck = real;
  assert.equal(out.ejected, true);
  assert.deepEqual(Hack.state(run.actor).links, {});
  assert.ok(Hack.state(run.actor).lockouts[k] > 0);
  // Locked out of them, by their key; the vehicle itself is another door.
  assert.equal(await Hack.jackIn(run.actor, { token: run.token }), null);
  assert.ok(notes.some(([, m]) => /Doc Mags/.test(m)));
});

test("links to someone aboard go when they get out, and when the vehicle's token goes", async () => {
  const run = netrunner();
  const doc = person("Doc Mags");
  const meat = person("Meat");
  const car = ride("Thorton Galena", [doc, meat]);
  for (const who of [doc, meat]) {
    dice.push(7, 4);
    await Hack.jackIn(run.actor, { token: run.token, target: car.token, occupant: who });
  }
  dice.push(7, 4);
  await Hack.jackIn(run.actor, { token: run.token, target: car.token });
  assert.equal(Object.keys(Hack.state(run.actor).links).length, 3);

  // Meat gets out: their link stops showing at once, and the GM's client clears it.
  const seats = structuredClone(car.actor.flags[VAS].positions);
  seats[1].occupants = [];
  car.actor.flags[VAS].positions = seats;
  assert.deepEqual(Hack.links(run.actor).map((l) => l.id).sort(), [car.token.id, key(car.token, doc)].sort());
  Hooks.callAll("updateActor", car.actor, { flags: { [VAS]: { positions: seats } } }, {}, game.user.id);
  await settle();
  assert.deepEqual(Object.keys(Hack.state(run.actor).links).sort(), [car.token.id, key(car.token, doc)].sort());
  // A player's client leaves it alone.
  asGM(false);
  Hooks.callAll("deleteToken", car.token.document);
  await settle();
  assert.equal(Object.keys(Hack.state(run.actor).links).length, 2);
  asGM(true);
  // The vehicle's token is deleted: its own link and its occupants' go.
  Hooks.callAll("deleteToken", car.token.document);
  await settle();
  assert.deepEqual(Hack.state(run.actor).links, {});
});

test("a Netrunner riding with no token of their own: they act from the vehicle's token, and it isn't themself", async () => {
  const run = netrunner("Spider", 6, { token: false });
  const doc = person("Doc Mags", [DLV]);
  const car = ride("Thorton Galena", [doc, run.actor]);
  const guard = makeToken(person("Guard"), 800);
  assert.equal(Hack._token(run.actor, null), car.token);
  // Their own ride (plugged in), from its token as the Action HUD hands it over.
  dice.push(7, 4);
  const inn = await Hack.jackIn(run.actor, { token: car.token, target: car.token });
  assert.equal(inn?.won, true, "not refused as a Jack In to themself");
  // The driver beside them, from the portrait; never themself.
  await Occupants.pick(car.token, doc);
  dice.push(2, 9);
  assert.equal((await Hack.jackIn(run.actor, { token: car.token })).aware, true);
  await Occupants.pick(car.token, run.actor);
  assert.equal(await Hack.jackIn(run.actor, { token: car.token }), null);
  assert.ok(notes.some(([, m]) => /always in their own Neuroport/.test(m)));
  // The driver knows of them: the stand-in for a Netrunner with no token carries their key.
  const k = key(car.token, run.actor);
  assert.deepEqual(Hack.intruders(null, Hack.keysOf(doc)).map((x) => [x.runner.id, x.runner.name, x.runner.actor]), [[k, "Spider", run.actor]]);
  assert.match(chat.findLast((m) => /hack-eject/.test(m.content)).content, new RegExp(`data-runner="${k}"`));
  const real = CPR.skillCheck;
  CPR.skillCheck = async () => ({ total: 30 });
  assert.equal((await Hack.eject(doc, k, { token: car.token })).ejected, true);
  CPR.skillCheck = real;
  // A Reboot throws them out of the vehicle too.
  guard.setTarget(true);
  assert.ok(Hack.state(run.actor).links[car.token.id]);
  Hack.state(run.actor).links[car.token.id].aware = true;
  CPR.skillCheck = async () => ({ total: 30 });
  const boot = await Hack.reboot(doc, car.token.id);
  CPR.skillCheck = real;
  assert.deepEqual([boot.ok, boot.out], [true, ["Spider"]]);
  assert.deepEqual(Hack.state(run.actor).links, {});
});

/* ---------------------------------------- */
/*  Attacks                                 */
/* ---------------------------------------- */

const gun = { _id: "w1", name: "Pistol", type: "weapon", system: { isRanged: true, equipped: "equipped", weaponType: "medPistol", fireModes: { autoFire: 0, suppressiveFire: false }, dvTable: "DV Pistol" } };
const tagged = (content = '<div class="rollcard"></div>') => {
  const m = { content, u: {}, updateSource(u) {
    Object.assign(this.u, u);
  } };
  Arsenal.tag(m, game.user.id);
  return m.u;
};

test("shooting at someone aboard: the range to the vehicle, their own REF and dodge, their seat's glass, and the card says so", async () => {
  const { Dv } = await import("../scripts/arsenal/dv.js");
  game.tables = { getName: (name) => (name === "DV Pistol" ? { results: [{ range: [0, 6], description: "13" }, { range: [7, 12], description: "15" }] } : null) };
  Dv.clear();
  const fury = person("Fury", [gun]);
  const me = makeToken(fury, 0);
  const doc = person("Doc Mags", [], { system: { stats: { ref: { value: 8 } } } });
  const meat = person("Meat");
  const car = ride("Thorton Galena", [doc, meat], { x: 500 });
  car.actor.system.stats.ref = { value: 3 };
  const item = fury.items.get("w1");

  // No portrait picked: the vehicle is the target, as before.
  car.token.setTarget(true);
  await Arsenal.preRoll(item, attackRoll());
  assert.equal(Arsenal.pending.tag.occupants, undefined);
  assert.deepEqual(Arsenal.pending.tag.hits.map((h) => [h.name, h.ref, h.who]), [["Thorton Galena", 3, undefined]]);

  await Occupants.pick(car.token, doc);
  await Arsenal.preRoll(item, attackRoll());
  const a = Arsenal.pending.tag;
  assert.deepEqual(a.occupants, { [car.token.id]: { uuid: doc.uuid, id: doc.id, name: "Doc Mags", ride: "Thorton Galena", seat: "Driver's Seat", world: true } });
  assert.deepEqual(a.targets, [car.token.id]);
  assert.deepEqual(a.hits, [{ name: "Thorton Galena", dv: 15, ref: 8, dodge: true, who: "Doc Mags" }], "the DV at the vehicle's range (10m); REF 8 dodges; a window isn't cover");
  const flags = tagged()[`flags.${M}.arsenal`];
  assert.equal(flags.occupants[car.token.id].name, "Doc Mags");

  // On the card: who it's at, and what the rules make of it.
  const { Compat } = await import("../scripts/compat.js");
  const realEl = Compat.element;
  let box = null;
  const card = { after: (el) => (box = el) };
  globalThis.document = { createElement: () => ({ querySelector: () => null, querySelectorAll: () => [] }) };
  Compat.element = () => ({ querySelector: (sel) => (sel === ".rollcard" ? card : null) });
  await Settings.set("arsenalHitCheck", true);
  Arsenal.decorate({ flags: { [M]: { arsenal: { ...a, total: 17 } } }, content: "" }, {});
  assert.match(box.innerHTML, /Thorton Galena/);
  assert.match(box.innerHTML, /Aimed at Doc Mags, aboard\./);
  assert.match(box.innerHTML, /Doc Mags is aboard Thorton Galena\. The range is to the vehicle; they dodge as they could on foot\./);
  assert.match(box.innerHTML, /unless their seat has Bulletproof Glass/);

  // Their seat has Bulletproof Glass: that's their cover (the vehicle's SP isn't).
  Object.assign(car.actor.flags[VAS].positions[0], { bulletproofGlass: true, glassHpMax: 15, glassHp: 15 });
  const cover = Cover.forShot(me, car.token, { rider: doc.uuid });
  assert.deepEqual([cover.kind, cover.hp, cover.thickness], ["glass", 15, "thin"]);
  assert.equal(Cover.forShot(me, car.token, { rider: meat.uuid }), null, "the next seat has none");
  await Arsenal.preRoll(item, attackRoll());
  assert.equal(Arsenal.pending.tag.hits[0].cover.kind, "glass");
  Arsenal.decorate({ flags: { [M]: { arsenal: { ...Arsenal.pending.tag, total: 17 } } }, content: "" }, {});
  assert.match(box.innerHTML, /Thorton Galena: Driver&#39;s Seat/);

  // The damage card: tagged for them, the cover offered, and the card's own entry made theirs.
  await Arsenal.preRoll(item, damageRoll());
  const d = Arsenal.pending.tag;
  assert.deepEqual([d.kind, d.occupants[car.token.id].uuid, d.cover?.[0]?.kind], ["damage", doc.uuid, "glass"]);
  const entry = `<div class="rollcard"><div class="text-left text-small">\n 1.  Thorton Galena\n <a class="clickable"\n data-action="applyDamage"\n data-scope="local"\n data-actor-id="${car.actor.id}"\n data-token-id="${car.token.id}"\n data-total-damage="12">x</a></div></div>`;
  const u = tagged(entry);
  assert.match(u.content, new RegExp(`1\\.\\s+Doc Mags \\(Thorton Galena\\)\\s+<a class="clickable"[^>]*data-actor-id="${doc.id}"\\s+data-token-id=""`));
  Arsenal.decorate({ flags: { [M]: { arsenal: u[`flags.${M}.arsenal`] } }, content: u.content }, {});
  assert.match(box.innerHTML, /For Doc Mags, aboard Thorton Galena: their entry below applies to their own armor and HP, not the vehicle's\./);
  // Someone the card can't find by actor id: it says to apply by hand, and leaves the entry alone.
  game.actors.delete(doc.id);
  await Arsenal.preRoll(item, damageRoll());
  assert.equal(Arsenal.pending.tag.occupants[car.token.id].world, false);
  const byHand = tagged(entry);
  assert.equal(byHand.content, undefined);
  Arsenal.decorate({ flags: { [M]: { arsenal: byHand[`flags.${M}.arsenal`] } }, content: entry }, {});
  assert.match(box.innerHTML, /apply this to them by hand/);
  game.actors.set(doc.id, doc);

  // Never at yourself: riding it, your shot at it is at the vehicle.
  car.actor.flags[VAS].positions[1].occupants = [fury.uuid];
  await Occupants.pick(car.token, fury);
  await Arsenal.preRoll(item, attackRoll());
  assert.equal(Arsenal.pending.tag.occupants, undefined);

  Compat.element = realEl;
  delete globalThis.document;
  delete game.tables;
  Dv.clear();
});

test("the defender is the one aboard: their Evade or Tank, their Evasion, and conditions from the card are theirs", async () => {
  const fury = person("Fury", [gun]);
  const doc = person("Doc Mags", [], { owners: [testUsers.player.id], system: { stats: { ref: { value: 8 } } } });
  const car = ride("Thorton Galena", [doc], { x: 500 });
  const occupants = { [car.token.id]: { uuid: doc.uuid, id: doc.id, name: "Doc Mags", ride: "Thorton Galena", seat: "Driver's Seat", world: true } };
  const a = { kind: "attack", actorId: fury.id, itemId: "w1", ranged: true, mode: "single", total: 17, dv: 13, targets: [car.token.id], hits: [{ name: "Thorton Galena", dv: 13 }], occupants };

  await Defense.afterAttack(a, { id: "m1" });
  assert.equal(chat.length, 1);
  const prompt = lastCard();
  assert.match(prompt.content, /Doc Mags/);
  assert.match(prompt.content, new RegExp(`data-ncm-action="arsenal-evade"[^>]*data-actor="${doc.uuid}"`), "their player's button");
  assert.match(prompt.content, new RegExp(`data-occupant="${doc.uuid}"`));
  assert.match(prompt.content, /data-dv="13"/);
  assert.deepEqual(prompt.whisper.sort(), ["gm1", "pl1"], "to the occupant's player, not the vehicle's");
  // Without the pick the vehicle answers, as before: with REF 3 it gets no choice.
  car.actor.system.stats.ref = { value: 3 };
  await Defense.afterAttack({ ...a, occupants: undefined }, { id: "m2" });
  assert.equal(chat.length, 1);

  // Evade and Tank resolve in their name; a melee strike is their Evasion.
  const base = { target: car.token.document.uuid, occupant: doc.uuid, name: "Doc Mags", attack: 17 };
  assert.equal(await Defense.resolve(null, { ...base, evasion: 19 }), "dodged");
  assert.match(lastCard().content, /Doc Mags/);
  assert.ok(!/Thorton Galena/.test(lastCard().content));
  assert.equal(lastCard().speaker.alias, "Doc Mags");
  assert.equal(await Defense.resolve(null, { ...base, dv: 13, tank: true }), "hit");
  const real = CPR.skillCheck;
  let rolledFor = null;
  CPR.skillCheck = async (actor) => ((rolledFor = actor), { total: 20 });
  assert.equal(await Defense.defendAsGM({ ...base, melee: true }), "dodged");
  assert.equal(rolledFor, doc);
  await Defense.afterAttack({ ...a, ranged: false }, { id: "m3" });
  assert.match(lastCard().content, /arsenal-evade/);
  assert.ok(!/arsenal-tank/.test(lastCard().content), "a strike is always answered");
  CPR.skillCheck = real;

  // A weapon's effect from its card (the GM's client): on them, not on the vehicle.
  await Arsenal.conditionsAsGM({ scene: "scene1", tokens: [car.token.id], ids: ["prone"], occupants });
  assert.ok(Conditions.has("prone", doc));
  assert.equal(Conditions.has("prone", car.actor), false);
  await Arsenal.conditionsAsGM({ scene: "scene1", tokens: [car.token.id], ids: ["prone"] });
  assert.ok(Conditions.has("prone", car.actor), "with no one picked, the token's own actor as before");
  // The Stakes' Critically Hit list reads the pick too.
  await Occupants.pick(car.token, doc);
  assert.deepEqual(Occupants.actorsOf([...game.user.targets]), [doc]);
  assert.equal(typeof Stakes.pickInjury, "function");
});

/* ---------------------------------------- */
/*  A concealed occupant in chat            */
/* ---------------------------------------- */

test("who someone aboard is a stranger to: never the GM or their own players; a card's text without their name", () => {
  assert.equal(D.concealedFrom({ gm: true, mode: "silhouettes" }), false);
  assert.equal(D.concealedFrom({ owner: true, mode: "gm" }), false);
  assert.equal(D.concealedFrom({ mode: "shown" }), false);
  assert.equal(D.concealedFrom({ mode: "silhouettes" }), true);
  assert.equal(D.concealedFrom({ mode: "gm" }), true, "no row at all is no name either");
  assert.equal(D.concealedFrom({ mode: "silhouettes", knows: true }), false, "aboard with them, or the vehicle's theirs");
  assert.equal(D.concealedFrom({ mode: "shown", concealed: true }), true, "the GM's word on that vehicle");
  assert.equal(D.concealedFrom({ mode: "silhouettes", concealed: false }), false);
  assert.equal(D.concealedFrom({ mode: "shown", hidden: true }), true);

  const alias = "Thorton Galena · Driver's Seat";
  assert.equal(D.unnamed("<b>Doc Mags</b> dodges; Doc Mags's turn", "Doc Mags", alias), "<b>Thorton Galena · Driver&#39;s Seat</b> dodges; Thorton Galena · Driver&#39;s Seat's turn");
  assert.equal(D.unnamed('<a data-name="Al">Al</a> Also Al.', "Al", "X"), '<a data-name="Al">X</a> Also X.', "whole words, and never inside a tag");
  assert.equal(D.unnamed("<p>O&#39;Neil rolls</p>", "O'Neil", "Car · Seat"), "<p>Car · Seat rolls</p>", "as the card escaped it");
  assert.equal(D.unnamed("<p>nothing</p>", "", alias), "<p>nothing</p>");
});

test("the mask: who a concealed occupant is hidden from, and what they're called", async () => {
  const doc = person("Doc Mags");
  const meat = person("Meat", [], { owners: [testUsers.player.id] });
  const car = ride("Thorton Galena", [doc]);
  assert.equal(Occupants.mask(doc), null, "shown: everyone may know them");
  await Settings.set("occupantsShown", "silhouettes");
  assert.deepEqual(Occupants.mask(doc), { alias: "Thorton Galena · Driver's Seat", hide: ["pl1"], show: ["gm1"], token: car.token });
  assert.equal(Occupants.alias(doc), "Thorton Galena · Driver's Seat");
  // The GM's word on the one vehicle, either way.
  await Occupants.setConcealed(car.actor, false);
  assert.equal(Occupants.mask(doc), null);
  await Settings.set("occupantsShown", "shown");
  await Occupants.setConcealed(car.actor, true);
  assert.deepEqual(Occupants.mask(doc).hide, ["pl1"]);
  // One of the player's own aboard: they know who's in it.
  car.actor.flags[VAS].positions[1].occupants = [meat.uuid];
  assert.equal(Occupants.mask(doc), null);
  assert.equal(Occupants.mask(meat), null, "and their own is never a stranger to them");
  car.actor.flags[VAS].positions[1].occupants = [];
  // A token of their own on the scene: chat names it as Foundry does.
  const own = makeToken(doc, 900);
  assert.equal(Occupants.mask(doc), null);
  tokens.splice(tokens.indexOf(own), 1);
  assert.ok(Occupants.mask(doc));
  // Out of the vehicle: no one to conceal.
  car.actor.flags[VAS].positions[0].occupants = [];
  assert.equal(Occupants.mask(doc), null);
  assert.equal(Occupants.mask(person("Bystander")), null);
});

test("a concealed occupant's roll: the real card for those who know them, the same dice under the vehicle and seat for the rest", async () => {
  const { Socket } = await import("../scripts/socket.js");
  const doc = person("Doc Mags");
  const car = ride("Thorton Galena", [doc]);
  await Settings.set("occupantsShown", "silhouettes");

  // Posted by someone who knows them (the GM here): both cards are theirs to post.
  await CPR.showPlain(doc, { title: "WILL against the Jack In", base: 5, faces: [7], total: 12 });
  assert.equal(chat.length, 2);
  const [real, twin] = chat;
  assert.deepEqual([real.speaker.alias, real.whisper], ["Doc Mags", ["gm1"]]);
  assert.deepEqual([twin.speaker, twin.whisper], [{ alias: "Thorton Galena · Driver's Seat" }, ["pl1"]]);
  assert.equal(twin.content, real.content, "the same dice and total");
  assert.match(twin.content, /5 \+ 1d10 .*7.* = <b>12<\/b>/);
  assert.deepEqual([real.flags[M].maskedRoll, twin.flags[M].maskedRoll, twin.flags[M].plainRoll], ["real", "alias", true]);

  // A system roll card that names them: the second card doesn't.
  chat.length = 0;
  await CPR.say(doc, { content: "<div class=\"rollcard\">Evasion <span>Doc Mags</span> 17</div>", speaker: ChatMessage.getSpeaker({ actor: doc }) });
  assert.match(chat[0].content, /Doc Mags/);
  assert.equal(chat[1].content, "<div class=\"rollcard\">Evasion <span>Thorton Galena · Driver&#39;s Seat</span> 17</div>");

  // A secret roll was the GM's and their players' alone: one card, as before.
  chat.length = 0;
  await CPR.showPlain(doc, { title: "Interface against the Ghost", base: 5, faces: [7], total: 12, secret: true });
  assert.equal(chat.length, 1);
  assert.deepEqual([chat[0].speaker.alias, chat[0].whisper], ["Doc Mags", ["gm1"]]);

  // Posted from the client of someone they're concealed from (a Netrunner's player rolls the target's WILL):
  // Foundry shows a whisper to whoever posts it, so the real card is the GM's to post.
  chat.length = 0;
  asGM(false);
  const request = Socket.request;
  const asked = [];
  Socket.request = async (action, data) => (asked.push(action), Socket.handlers.get(action)(data, "pl1"));
  await CPR.showPlain(doc, { title: "WILL against the Jack In", base: 5, faces: [7], total: 12 });
  assert.deepEqual(asked, ["maskedRoll"]);
  assert.deepEqual(chat.map((m) => [m.speaker.alias, m.whisper]), [["Doc Mags", ["gm1"]], ["Thorton Galena · Driver's Seat", ["pl1"]]]);
  // The GM's client posts nothing but this module's own whisper.
  assert.equal(await Socket.handlers.get("maskedRoll")({ content: "x", flags: {} }, "pl1"), false);
  assert.equal(await Socket.handlers.get("maskedRoll")({ content: "x", whisper: [], flags: { [M]: { maskedRoll: "real" } } }, "pl1"), false);
  // No GM on: the dice go to everyone under the vehicle and seat, and no one posts the name.
  chat.length = 0;
  Socket.request = async () => {
    throw new Error("no GM");
  };
  const warn = console.warn;
  console.warn = () => {};
  await CPR.showPlain(doc, { title: "WILL against the Jack In", base: 5, faces: [7], total: 12 });
  console.warn = warn;
  Socket.request = request;
  assert.equal(chat.length, 1);
  assert.deepEqual([chat[0].speaker, chat[0].whisper], [{ alias: "Thorton Galena · Driver's Seat" }, undefined]);
  asGM(true);

  // Revealed: the next roll is one card, in their name; the old ones are as they were.
  chat.length = 0;
  await Occupants.setConcealed(car.actor, false);
  await CPR.showPlain(doc, { title: "WILL against the Jack In", base: 5, faces: [7], total: 12 });
  assert.equal(chat.length, 1);
  assert.deepEqual([chat[0].speaker.alias, chat[0].whisper], ["Doc Mags", undefined]);
  // Someone shown, or on foot, never gets a second card.
  chat.length = 0;
  await CPR.showPlain(person("Guard"), { title: "WILL", base: 5, faces: [7], total: 12 });
  assert.equal(chat.length, 1);
});

test("a Jack In on a concealed occupant: their WILL roll and every card the table reads go by the vehicle and seat", async () => {
  const run = netrunner();
  const doc = person("Doc Mags", [{ _id: "conc", name: "Concentration", type: "skill", system: { level: 4, stat: "will" } }]);
  const car = ride("Thorton Galena", [doc]);
  await Settings.set("occupantsShown", "silhouettes");
  await Occupants.pick(car.token, doc);
  dice.push(2, 9); // 8 against 14: they know
  const inn = await Hack.jackIn(run.actor, { token: run.token });
  assert.equal(inn.aware, true);
  const k = key(car.token, doc);
  // The Netrunner's own roll, then theirs twice (real, and under the seat), then the card.
  assert.deepEqual(chat.map((m) => [m.speaker.alias, m.whisper ?? null]), [
    ["Lattice", null],
    ["Doc Mags", ["gm1"]],
    ["Thorton Galena · Driver's Seat", ["pl1"]],
    ["Lattice", null]
  ]);
  const open = chat.filter((m) => !m.whisper || m.whisper.includes("pl1"));
  assert.ok(open.every((m) => !/Doc Mags/.test(m.content) && !/Doc Mags/.test(m.speaker.alias)), "nothing the player reads names them");
  assert.match(lastCard().content, /Thorton Galena · Driver&#39;s Seat/);
  // The HUD is each user's own: the GM's says who.
  assert.equal(Hack.links(run.actor)[0].name, "Doc Mags");

  // They kick the Netrunner out: the card is theirs, under the seat.
  chat.length = 0;
  const real = CPR.skillCheck;
  CPR.skillCheck = async () => ({ total: 30 });
  assert.equal((await Hack.eject(doc, run.token.id, { token: car.token })).ejected, true);
  CPR.skillCheck = real;
  assert.deepEqual(lastCard().speaker, { alias: "Thorton Galena · Driver's Seat" });
  assert.match(lastCard().content, /Thorton Galena · Driver&#39;s Seat kicks Lattice out/);
  assert.ok(chat.filter((m) => !m.whisper || m.whisper.includes("pl1")).every((m) => !/Doc Mags/.test(m.content)));
  assert.ok(Hack.state(run.actor).lockouts[k] > 0);

  // Neuro-Spike's Resist card, and the damage entry made for them by actor.
  chat.length = 0;
  CPR.skillCheck = async () => ({ total: 3 });
  await Hack.spike(doc, null);
  CPR.skillCheck = real;
  assert.deepEqual(lastCard().speaker, { alias: "Thorton Galena · Driver's Seat" });
  assert.ok(!/Doc Mags/.test(lastCard().content));

  // Shown again: their name, as it was before any of this.
  chat.length = 0;
  await Occupants.setConcealed(car.actor, false);
  CPR.skillCheck = async () => ({ total: 3 });
  await Hack.spike(doc, null);
  CPR.skillCheck = real;
  assert.equal(lastCard().speaker.alias, "Doc Mags");
  assert.match(lastCard().content, /Doc Mags/);
});

test("an attack on a concealed occupant: the cards name the seat, whoever attacks; whispered to those who know them, the name stays", async () => {
  const doc = person("Doc Mags", [], { system: { stats: { ref: { value: 8 } } } });
  const car = ride("Thorton Galena", [doc], { x: 500 });
  await Settings.set("occupantsShown", "silhouettes");
  await Occupants.pick(car.token, doc);
  // The GM attacks (and sees who it is): what the attack carries into its cards is the seat.
  assert.equal(Occupants.target().name, "Doc Mags");
  const aboard = Occupants.forTargets([car.token], null);
  assert.equal(aboard[car.token.id].name, "Thorton Galena · Driver's Seat");

  const base = { target: car.token.document.uuid, occupant: doc.uuid, name: aboard[car.token.id].name, attack: 17 };
  assert.equal(await Defense.resolve(null, { ...base, evasion: 19 }), "dodged");
  assert.deepEqual(lastCard().speaker, { alias: "Thorton Galena · Driver's Seat" });
  assert.ok(!/Doc Mags/.test(lastCard().content));
  // The result kept to the GM and their players: it's theirs, in their name.
  await Settings.set("arsenalDefenseVisibility", "gm");
  await Defense.resolve(null, { ...base, evasion: 19 });
  assert.equal(lastCard().speaker.alias, "Doc Mags");
  await Settings.set("arsenalDefenseVisibility", "public");
  // The Evade or Tank prompt goes to their players and the GM alone.
  await Defense.prompt(doc, car.token, { ...base, dv: 13 });
  assert.equal(lastCard().speaker.alias, "Doc Mags");
  assert.deepEqual(lastCard().whisper, ["gm1"]);
  // A condition's card, when those go to everyone.
  await Settings.set("conditionChat", "all");
  await Arsenal.conditionsAsGM({ scene: "scene1", tokens: [car.token.id], ids: ["prone"], occupants: aboard });
  const gained = chat.filter((m) => /Prone/i.test(m.content)).at(-1);
  assert.ok(gained && !/Doc Mags/.test(gained.content) && gained.speaker.alias === "Thorton Galena · Driver's Seat");
  await Settings.set("conditionChat", "off");
});

test("every string the feature uses is in the language file", () => {
  const mine = [...missingKeys].filter((k) => /Occupants|occupant/i.test(k));
  assert.deepEqual(mine, []);
});

test("a ricochet comes round the cover between them: the attack card says so, and neither card offers the cover", async () => {
  const { Arsenal } = await import("../scripts/arsenal/arsenal.js");
  const { Rebuilds } = await import("../scripts/arsenal/rebuilds.js");
  const { Cover } = await import("../scripts/cover/cover.js");
  const { Compat } = await import("../scripts/compat.js");
  const { Dv } = await import("../scripts/arsenal/dv.js");
  game.tables = { getName: (name) => (name === "DV Pistol" ? { results: [{ range: [0, 50], description: "15" }] } : null) };
  Dv.clear();
  asGM(true);
  await Settings.set("coverOn", true);
  await Settings.set("arsenalHitCheck", true);
  const shooter = makeActor({ name: "Ray" }, [{ _id: "pw", name: "Heavy Pistol (Power)", type: "weapon", system: { isRanged: true, weaponType: "heavyPistol", dvTable: "DV Pistol", damage: "3d6", rof: 2, fireModes: {}, installedItems: { list: [] } } }]);
  for (const i of shooter.items) i.actor = shooter;
  const from = makeToken(shooter, 0);
  const to = makeToken(makeActor({ name: "Ganger" }), 800);
  shooter.getActiveTokens = () => [from];
  const walls = scene.walls;
  const el = Compat.element;
  const doc = globalThis.document;
  scene.walls = [{ id: "cw", c: [500, -200, 500, 400], door: 0, ds: 0, move: 20, sight: 20, light: 20, sound: 20, flags: { [M]: { cover: { material: "concrete", thickness: "thick" } } } }];
  let box = null;
  globalThis.document = { createElement: () => ({ querySelector: () => null, querySelectorAll: () => [] }) };
  Compat.element = () => ({ querySelector: (sel) => (sel === ".rollcard" ? { after: (x) => (box = x) } : null) });
  const show = (tag) => {
    Arsenal.decorate({ flags: { [M]: { arsenal: { ...tag, total: 20 } } }, content: "" }, {});
    return box.innerHTML;
  };
  try {
    game.user.targets = new Set([to]);
    const gun = shooter.items.get("pw");
    await Arsenal.preRoll(gun, attackRoll());
    assert.equal(Arsenal.pending.tag.hits[0].cover.kind, "wall");
    assert.match(show(Arsenal.pending.tag), /Behind Concrete/);
    await Arsenal.preRoll(gun, damageRoll());
    assert.equal(Arsenal.pending.tag.cover.length, 1);

    await Rebuilds.toggleRicochet(shooter, gun);
    await Arsenal.preRoll(gun, attackRoll());
    const a = Arsenal.pending.tag;
    assert.equal(a.ricochet, true);
    assert.equal(a.hits[0].cover, undefined);
    assert.match(a.hits[0].round, /Concrete/);
    const html = show(a);
    assert.ok(!/Behind Concrete/.test(html));
    assert.match(html, /Ricocheted around Concrete/);
    await Arsenal.preRoll(gun, damageRoll());
    assert.equal(Arsenal.pending.tag.cover, undefined, "its damage isn't the cover's");

    // The next shot is a straight one again.
    await Arsenal.preRoll(gun, attackRoll());
    assert.equal(Arsenal.pending.tag.hits[0].cover.kind, "wall");
    assert.equal(Cover.forShot(from, to, { bounced: true }), null);
  } finally {
    delete game.tables;
    Dv.clear();
    scene.walls = walls;
    Compat.element = el;
    globalThis.document = doc;
    game.user.targets = new Set();
  }
});
