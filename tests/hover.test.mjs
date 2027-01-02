/** Tactical hover info: who's told what, the DV rows, where the panels go, when they show, and living beside other modules' displays. */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { makeActor, registerSettings, asGM, testUsers, notes, missingKeys, worldSettings, root } from "./helpers/foundry.mjs";

const M = "cpr-neon-combat-manager";
const OTHER = "mmutons-cpr-hover-info";
const DIWAKO = "diwako-cpred-additions";
const VAS = "mmutons-cyberpunk-red-vas";
const Settings = await registerSettings();
const D = await import("../scripts/hover/hover-data.js");
const F = await import("../scripts/hover/hover-facts.js");
const V = await import("../scripts/hover/hover-view.js");
const { Hover, HOVER_HOOK } = await import("../scripts/hover/hover.js");
const { Dv } = await import("../scripts/arsenal/dv.js");
const { DvDisplay } = await import("../scripts/arsenal/dv-display.js");
const { CPR } = await import("../scripts/cpr.js");
const { Cover } = await import("../scripts/cover/cover.js");
const { Occupants } = await import("../scripts/chase/occupants.js");
const { Conditions } = await import("../scripts/conditions/engine.js");
const { Cloak } = await import("../scripts/senses/cloak.js");
const { Registry } = await import("../scripts/conditions/registry.js");

Registry.refresh();

const later = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const { player, gm } = testUsers;

/* ---------------------------------------- */
/*  A table                                 */
/* ---------------------------------------- */

const TABLES = {
  "DV Rifle": [{ range: [0, 6], description: "17" }, { range: [7, 12], description: "16" }, { range: [13, 50], description: "15" }],
  "DV Assault Rifle (Autofire)": [{ range: [0, 12], description: "22" }, { range: [13, 25], description: "20" }, { range: [26, 999], description: "-1" }],
  "DV Grenade": [{ range: [0, 6], description: "16" }, { range: [7, 50], description: "15" }],
  "DV Short": [{ range: [0, 6], description: "13" }]
};
game.tables = { getName: (n) => (TABLES[n] ? { results: TABLES[n] } : null) };
const keys = {};
game.keybindings = { register: (id, key, data) => (keys[key] = data) };

const scene = { id: "s1", grid: { size: 100, distance: 2, units: "m" }, flags: {}, regions: [], walls: [], tokens: new Map() };

/** Permission as Foundry has it: { [user id]: level }, and the GM everything. */
const LEVEL = { LIMITED: 1, OBSERVER: 2, OWNER: 3 };
function person(data = {}, items = [], perms = {}) {
  const a = makeActor({ hasPlayerOwner: false, ...data }, items);
  a.testUserPermission = (u, level) => u.isGM || (perms[u.id] ?? 0) >= LEVEL[level];
  return a;
}
function place(id, x, actor, extra = {}) {
  const doc = { id, name: `Token ${id}`, x, y: 200, width: 1, height: 1, elevation: 0, disposition: 0, displayName: 50, hidden: false, flags: {}, parent: scene, actor, ...extra };
  const t = { id, x, y: 200, w: 100, h: 100, visible: true, document: doc, actor, get name() {
    return doc.name;
  }, get center() {
    return { x: this.x + 50, y: this.y + 50 };
  } };
  doc.object = t;
  scene.tokens.set(id, doc);
  canvas.tokens.placeables.push(t);
  return t;
}
const weapon = (name, extra = {}, rest = {}) => ({ name, type: "weapon", system: { isRanged: true, equipped: "equipped", weaponType: "assaultRifle", weaponSkill: "Shoulder Arms", handsReq: 2, dvTable: "DV Rifle", fireModes: {}, magazine: { value: 20, max: 25 }, installedItems: { list: [] }, ...extra }, ...rest });
const skills = (weapons, armor) => [{ name: "Weaponstech", type: "skill", system: { level: weapons } }, { name: "Basic Tech", type: "skill", system: { level: armor } }];
const wear = (name, sp, ablation, extra = {}) => ({ _id: "vest", name, type: "armor", system: { equipped: "equipped", isBodyLocation: true, isHeadLocation: true, bodyLocation: { sp, ablation }, headLocation: { sp, ablation } }, ...extra });
const worn = (value, max) => ({ externalData: { currentArmorBody: { id: "vest", value, max }, currentArmorHead: { id: "vest", value, max } } });
/** A ganger in SP18 with 6 gone, two pistols and a rifle. */
const ganger = (perms = {}, more = []) => person({ name: "Ganger", system: { derivedStats: { hp: { value: 30, max: 40 } }, ...worn(12, 18) } }, [wear("Metalgear", 18, 6), weapon("Ajax"), ...more], perms);

/* A page: enough of the DOM for the panels, their sizes given. */
const SIZE = { range: [60, 20], intel: [200, 120], dv: [160, 100] };
function element(cls = "") {
  const attrs = {};
  const classes = new Set();
  const el = {
    cls, attrs, classes, style: { setProperty: (k, v) => (el.style[k] = v) }, dataset: {}, listeners: {}, hidden: false, textContent: "", _html: "", isConnected: true,
    offsetWidth: SIZE[cls]?.[0] ?? 0, offsetHeight: SIZE[cls]?.[1] ?? 0,
    get innerHTML() {
      return el._html;
    },
    set innerHTML(v) {
      el._html = v;
      if (!cls && String(v).includes("ncm-hv-range")) el.kids = Object.fromEntries(["line", "range", "intel", "dv", "live"].map((k) => [k, element(k)]));
    },
    classList: { toggle: (c, on) => (on ? classes.add(c) : classes.delete(c)) },
    querySelector: (sel) => (sel === "line" ? (el.inner ??= element("inner")) : el.kids?.[sel.replace(".ncm-hv-", "")] ?? null),
    setAttribute: (k, v) => (attrs[k] = v), removeAttribute: (k) => delete attrs[k], toggleAttribute: (k, on) => (on ? (attrs[k] = "") : delete attrs[k]),
    addEventListener: (k, fn) => (el.listeners[k] = fn), contains: () => false,
    focus: () => (document.activeElement = el),
    remove: () => {
      el.isConnected = false;
      body.kids = body.kids.filter((k) => k !== el);
    }
  };
  return el;
}
const body = { kids: [], append: (el) => body.kids.push(el) };
const doc = { body, activeElement: null, on: {}, createElement: () => element(), addEventListener: (k, fn) => (doc.on[k] = fn), removeEventListener: (k) => delete doc.on[k] };
globalThis.document = doc;
globalThis.window = { innerWidth: 1600, innerHeight: 900 };
Hover.init();
const panel = () => body.kids[0] ?? null;
const shown = (part) => (panel() && !panel().kids[part].hidden ? panel().kids[part].innerHTML : "");
const box = (part) => ({ x: parseInt(panel().kids[part].style.left, 10), y: parseInt(panel().kids[part].style.top, 10), w: SIZE[part][0], h: SIZE[part][1] });
const apart = (a, b) => a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;

const point = (t) => {
  canvas.mousePosition = t ? { x: t.x + 50, y: t.y + 50 } : { x: -500, y: -500 };
};
const enter = (t) => {
  point(t);
  Hooks.callAll("hoverToken", t, true);
};
const leave = (t) => Hooks.callAll("hoverToken", t, false);

beforeEach(async () => {
  Hover.under.clear();
  Hover.close();
  Hover._focus = null;
  Hover._down = null;
  asGM(true);
  notes.length = 0;
  for (const id of [OTHER, DIWAKO]) game.modules.delete(id);
  game.combat = null;
  gm.targets = new Set();
  player.targets = new Set();
  player.character = null;
  scene.tokens.clear();
  scene.walls = [];
  worldSettings.clear();
  doc.activeElement = null;
  globalThis.canvas = {
    ready: true, scene, dimensions: { size: 100, distance: 2 }, grid: { size: 100 }, controls: { addChild() {} }, stage: { scale: { x: 1 } }, app: { view: "board" },
    clientCoordinatesFromCanvas: (p) => ({ x: p.x, y: p.y }), mousePosition: { x: -500, y: -500 },
    tokens: { controlled: [], placeables: [], get: (id) => scene.tokens.get(id)?.object ?? null }
  };
  const defaults = { hoverDelay: 0, dvOnlyInCombat: false };
  for (const k of ["hoverEnabled", "hoverSkill", "hoverNever", "hoverNeverExact", "hoverIntel", "hoverRange", "hoverLine", "hoverScale", "hoverDelay", "hoverPalette", "hoverCarried", "hoverCarriedClient",
    "dvShow", "dvOnlyInCombat", "dvWhere", "dvPosition", "dvWeaponNames", "arsenalDvDisplay", "npcHealth", "fxMotion", "vitalLinks", "cloakCheck", "coverOn"]) await Settings.set(k, defaults[k] ?? Settings.def(k).default);
  Dv.clear();
  DvDisplay.clear();
  Hover.cache.clear();
  Hover.syncDv();
});

/* ---------------------------------------- */
/*  The rules, as plain data                */
/* ---------------------------------------- */

test("the gate: every row of the visibility table, for the GM, an owner and a stranger", () => {
  const rows = [
    ["hidden", { hidden: true }, ["hidden"], false, false],
    ["secret", { secret: true }, ["secret"], true, false],
    ["unseen", { visible: false }, [], false, false],
    ["cloaked", { cloaked: true }, ["cloaked"], true, false],
    ["cloaked, seen through", { cloaked: true, seen: true }, ["cloaked"], true, true],
    ["in the open", {}, [], true, true]
  ];
  for (const [name, how, tags, owner, stranger] of rows) {
    assert.deepEqual(D.gate({ gm: true, ...how }), { open: true, tags, why: null }, `${name}: the GM`);
    assert.equal(D.gate({ owner: true, ...how }).open, owner, `${name}: an owner`);
    assert.equal(D.gate(how).open, stranger, `${name}: a stranger`);
    assert.deepEqual(D.gate({ owner: true, ...how }).tags, [], `${name}: tags are the GM's`);
  }
  assert.equal(D.gate({ hidden: true, secret: true }).why, "hidden", "the first that applies");
});

test("the bands' edges, and the switch", () => {
  assert.deepEqual([9, 10, 13, 14, null, undefined, 0].map((n) => D.bandOf(n)), ["untrained", "trained", "trained", "sharp", "untrained", "untrained", "untrained"]);
  assert.equal(D.bandOf(2, { gating: false }), "sharp");
  assert.deepEqual(D.tiers({ gm: true, weapons: 1, armor: 1 }), { weapons: "full", armor: "full" });
  assert.deepEqual(D.tiers({ observer: true }), { weapons: "known", armor: "known" });
  assert.deepEqual(D.tiers({ weapons: 14, armor: 9 }), { weapons: "sharp", armor: "untrained" });
  assert.equal(D.overall({ weapons: "untrained", armor: "trained" }), "trained");
});

test("weapons by tier: name, type or size, ammo to those who run them", () => {
  const list = [
    { name: "Ajax", weaponType: "assaultRifle", ranged: true, hands: 2, bladed: true, ammo: { value: 3, max: 25, type: "AP" } },
    { name: "Lexington", weaponType: "medPistol", ranged: true, hands: 1, ammo: { value: 1, max: 12, type: "" } },
    { name: "Lexington", weaponType: "medPistol", ranged: true, hands: 1, ammo: { value: 1, max: 12, type: "" } },
    { name: "Unity", weaponType: "medPistol", ranged: true, hands: 1 },
    { name: "Burner", weaponType: "shotgun", ranged: true, hands: 2, heavy: true },
    { name: "Mantis", weaponType: "heavyMelee", cyber: true }, { name: "Fists", weaponType: "unarmed" }, { name: "Karate", weaponType: "martialArts" }
  ];
  const at = (tier, never) => D.weaponLines(list, { tier, never });
  assert.deepEqual(at("full").map((w) => [w.label, w.kind, w.count, w.ammo?.value]), [["Ajax", "both", 1, 3], ["Lexington", "ranged", 2, 1], ["Unity", "ranged", 1, undefined], ["Burner", "ranged", 1, undefined], ["Mantis", "melee", 1, undefined]]);
  assert.deepEqual(at("known").map((w) => w.label), ["Ajax", "Lexington", "Unity", "Burner", "Mantis"]);
  assert.deepEqual(at("sharp").map((w) => w.label), ["Ajax", "Lexington", "Unity", "Burner"], "chrome isn't out where a stranger sees it");
  assert.deepEqual(at("trained").map((w) => [w.label, w.count]), [["assaultRifle", 1], ["medPistol", 3], ["shotgun", 1]]);
  assert.deepEqual(at("untrained").map((w) => [w.label, w.kind, w.count]), [["longGun", "ranged", 1], ["sidearm", "ranged", 1], ["heavy", "ranged", 1]]);
  for (const t of ["known", "sharp", "trained", "untrained"]) assert.ok(at(t).every((w) => !("ammo" in w)), t);
  assert.deepEqual(at("sharp", { words: "lexi, BURN", exact: "unit" }).map((w) => w.label), ["Ajax", "Unity"]);
  assert.deepEqual(at("sharp", { exact: "unity;ajax" }).map((w) => w.label), ["Lexington", "Burner"]);
  assert.equal(at("full", { words: "a" }).length, 5, "the owner's own gear is always theirs to see");
  assert.equal(D.sizeWord({ ranged: true, hands: 1, weaponType: "rocketLauncher" }), "heavy");
  assert.equal(D.sizeWord({}), "melee");
});

test("armor: SP to those who run it or read it, a name, a class or a word to the rest", () => {
  const a = { name: "Metalgear", sp: 12, full: 18, total: { sp: 12, full: 18 } };
  const at = (tier, o = { body: a, head: a }, never = {}) => D.armorLines(o, { tier, never });
  assert.deepEqual(at("full"), [{ where: "both", label: "Metalgear", condition: "damaged", sp: 12, spMax: 18 }], "SP18 less 6");
  assert.deepEqual(at("known"), at("full"));
  assert.deepEqual(at("sharp"), [{ where: "both", label: "Metalgear", condition: "damaged" }]);
  assert.deepEqual(at("trained"), [{ where: "both", label: "metalgear", condition: "damaged" }]);
  assert.deepEqual(at("untrained"), [{ where: "both", label: "armored", condition: null }]);
  const light = { name: "Kevlar", sp: 7, full: 7, total: { sp: 7, full: 7 } };
  assert.deepEqual(at("untrained", { body: light }), []);
  assert.deepEqual(at("trained", { body: light, head: a }).map((l) => [l.where, l.label, l.condition]), [["body", "light", "intact"], ["head", "metalgear", "damaged"]]);
  // Skin weave under a jacket: a stranger reads the jacket.
  const woven = { name: "Leathers", sp: 4, full: 4, total: { sp: 11, full: 11 } };
  assert.deepEqual(at("full", { body: woven })[0], { where: "body", label: "Leathers", condition: "intact", sp: 11, spMax: 11, chrome: true });
  assert.deepEqual(at("sharp", { body: woven })[0], { where: "body", label: "Leathers", condition: "intact" });
  const bare = { name: "", sp: 0, full: 0, total: { sp: 7, full: 7 } };
  assert.equal(at("full", { body: bare })[0].label, "chrome");
  for (const t of ["sharp", "trained", "untrained"]) assert.deepEqual(at(t, { body: bare }), [], t);
  assert.deepEqual(at("sharp", { body: { ...a, concealed: true } }), []);
  assert.deepEqual(at("known", { body: a }, { words: "metal" }), []);
  assert.equal(at("full", { body: { ...a, concealed: true } }).length, 1);
  const shield = { name: "Bulletproof Shield", hp: { value: 4, max: 10 } };
  assert.deepEqual(at("full", { shield })[0], { where: "shield", label: "Bulletproof Shield", condition: null, hp: 4, hpMax: 10 });
  assert.deepEqual(at("trained", { shield })[0], { where: "shield", label: "shield", condition: null });
});

test("armor classes and conditions at their edges", () => {
  assert.deepEqual([18, 17, 14, 13, 12, 11, 7, 6, 1, 0].map(D.armorClass), ["metalgear", "heavyArmor", "heavyArmor", "medium", "medium", "light", "light", "padded", "padded", null]);
  assert.deepEqual([18, 17, 13, 12, 7, 6, 1, 0].map((now) => D.condition(18, now)), ["intact", "marked", "marked", "damaged", "damaged", "failing", "failing", "gone"]);
});

test("health: npcHealth as the carousel has it, numbers to those who may, a spoof fools the rest", () => {
  const o = { hp: { value: 10, max: 40 }, wound: "seriouslyWounded" };
  assert.deepEqual(D.healthFor({ ...o, tier: "full" }), { kind: "numbers", value: 10, max: 40, pct: 25, wound: "seriouslyWounded" });
  assert.equal(D.healthFor({ ...o, tier: "known" }).kind, "numbers");
  assert.equal(D.healthFor({ ...o, tier: "sharp", vitals: true }).kind, "numbers");
  assert.equal(D.healthFor({ ...o, tier: "sharp", npcHealth: "hidden" }), null);
  assert.deepEqual(D.healthFor({ ...o, tier: "sharp", npcHealth: "wound" }), { kind: "wound", wound: "seriouslyWounded" });
  assert.deepEqual(D.healthFor({ ...o, tier: "sharp", npcHealth: "bar" }), { kind: "bar", pct: 25, wound: "seriouslyWounded" });
  assert.equal(D.healthFor({ ...o, tier: "untrained", npcHealth: "hidden", friendly: true }).kind, "bar");
  assert.deepEqual(D.healthFor({ ...o, tier: "known", spoofed: true }), { kind: "numbers", value: 40, max: 40, pct: 100, wound: "notWounded" });
  assert.equal(D.healthFor({ ...o, tier: "full", spoofed: true }).value, 10);
  assert.equal(D.healthFor({ hp: { value: 0, max: 0 } }), null);
  assert.deepEqual(D.healthFor({ hp: { value: 5, max: 20 }, kind: "cover" }).kind, "numbers");
  assert.equal(D.healthFor({ hp: { value: 5, max: 20 }, kind: "machine" }).wound, "failing");
});

test("DV rows: Autofire, underbarrels, out of range, empty, once each", () => {
  const at = (dv, table = "t") => ({ table, dv, found: true });
  const report = { weapons: [
    { name: "Ajax", weaponType: "assaultRifle", ...at(16), autofire: at(null), upgrades: [{ name: "GL", weaponType: "grenadeLauncher", ...at(15), empty: true, autofire: null }] },
    { name: "Ajax", weaponType: "assaultRifle", ...at(16), upgrades: [] },
    { name: "Homebrew", weaponType: "smg", table: "nowhere", dv: null, found: false, upgrades: [] }
  ] };
  assert.deepEqual(D.dvRows(report), [
    { label: "Ajax", mode: "single", dv: 16, step: "hard", empty: false },
    { label: "Ajax", mode: "autofire", dv: null, step: null, empty: false },
    { label: "GL", mode: "single", dv: 15, step: "fair", empty: true, attachmentOf: "Ajax" }
  ]);
  assert.deepEqual(D.dvRows(report, { names: false }).map((r) => r.label), ["assaultRifle", "assaultRifle", "grenadeLauncher"]);
  assert.deepEqual(D.dvRows(null), []);
  assert.deepEqual([13, 14, 15, 16, 17, 18, 30, null].map(D.dvStep), ["easy", "fair", "fair", "hard", "hard", "veryHard", "veryHard", null]);
  const many = V.dvHtml({ dv: Array.from({ length: 11 }, (_, i) => ({ label: `W${i}`, mode: "single", dv: 13, step: "easy" })) });
  assert.match(many, /\+3 more/);
  assert.match(V.dvHtml({ dv: D.dvRows(report) }), /–.*out of range.*empty/s);
});

test("the range: rounded, height counted, none where the map's heights say nothing", () => {
  assert.deepEqual(D.rangeOf({ distance: 13.6, up: -3.2, by: "levels" }, "m"), { value: 14, units: "m", by: "levels", rise: -3, cover: null });
  assert.equal(D.rangeOf({ distance: 100, up: 9, by: "link" }).rise, 0);
  assert.equal(D.rangeOf({ distance: 100, up: 9, by: "band" }).rise, 0);
  const html = (r) => V.rangeHtml({ range: { value: 14, units: "m", by: "grid", rise: 0, cover: null, ...r } });
  assert.match(html({ rise: 6 }), /\+6 m/);
  assert.match(html({ rise: -3 }), /−3 m/);
  assert.match(html({ by: "link" }), /Linked area/);
  assert.match(html({ by: "band" }), /Range band/);
  assert.match(html({ cover: { label: "Steel", hp: 25, max: 50 } }), /Steel, 25\/50/);
});

test("placement: off the token and each other, on the screen, at every edge and zoom", () => {
  const screen = { w: 1600, h: 900 };
  const sizes = { range: { w: 60, h: 20 }, intel: { w: 200, h: 120 }, dv: { w: 160, h: 100 } };
  for (const side of [25, 100, 300]) for (const x of [0, 700, 1600 - side]) for (const y of [0, 400, 900 - side]) for (const labels of [null, "left", "right"]) for (const row of [null, -34, side + 4]) {
    const rect = { x, y, w: side, h: side };
    const occupants = row === null || y + row < 0 || y + row > 870 ? null : { x, y: y + row, w: 64, h: 30 };
    const at = D.place({ rect, sizes, screen, occupants, labels });
    const boxes = Object.entries(at).map(([k, p]) => ({ k, ...p, ...sizes[k] }));
    const where = JSON.stringify({ rect, labels, occupants, at });
    for (const b of boxes) {
      assert.ok(Number.isInteger(b.x) && Number.isInteger(b.y), `whole pixels ${where}`);
      assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= 1600 && b.y + b.h <= 900, `${b.k} on screen ${where}`);
      assert.ok(apart(b, rect), `${b.k} off the token ${where}`);
      if (occupants) assert.ok(apart(b, occupants), `${b.k} off the portraits ${where}`);
      for (const c of boxes) if (c !== b) assert.ok(apart(b, c), `${b.k} and ${c.k} ${where}`);
    }
  }
  const rect = { x: 700, y: 400, w: 100, h: 100 };
  assert.deepEqual(D.place({ rect, sizes, screen }), { range: { x: 720, y: 372 }, intel: { x: 492, y: 400 }, dv: { x: 808, y: 400 } });
  assert.ok(D.place({ rect, sizes, screen, labels: "left" }).intel.x > 800);
  // A token that fills the screen: the parts stay on it, and off each other.
  const big = D.place({ rect: { x: -200, y: -200, w: 2000, h: 1300 }, sizes, screen });
  assert.ok(apart({ ...big.intel, ...sizes.intel }, { ...big.dv, ...sizes.dv }));
});

test("the DV colors can be read on the panel, in both palettes", () => {
  const css = readFileSync(path.join(root, "styles", "hover.css"), "utf8");
  const vars = readFileSync(path.join(root, "styles", "neon-combat.css"), "utf8");
  const lum = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const safe = /data-palette="safe"\] \{([^}]+)\}/.exec(css)[1].match(/#[0-9a-f]{6}/g);
  const neon = ["green", "cyan", "yellow", "pink"].map((n) => new RegExp(`--ncm-${n}: (#[0-9a-f]{6})`).exec(vars)[1]);
  assert.equal(safe.length, 4);
  // The panel is 92% its own dark over whatever the map is: at worst, white.
  const back = lum("#1b1b1f");
  for (const c of [...safe, ...neon]) assert.ok((lum(c) + 0.05) / (back + 0.05) >= 4.5, `${c} ${(lum(c) + 0.05) / (back + 0.05)}`);
});

/* ---------------------------------------- */
/*  What a token gives                      */
/* ---------------------------------------- */

test("the GM and an owner get it all, whoever is selected; a stranger's snapshot has no SP and no ammo", async () => {
  const mine = person({ name: "Rogue", system: { stats: { tech: { value: 8 } } } }, skills(6, 6), { pl1: 3 });
  const from = place("a", 0, mine);
  const to = place("b", 600, ganger());
  for (const controlled of [[], [from]]) {
    canvas.tokens.controlled = controlled;
    const s = await Hover.snapshot(to);
    assert.deepEqual([s.tier, s.health.value, s.armor[0].sp, s.armor[0].spMax, s.armor[0].condition, s.weapons[0].ammo.value], ["full", 30, 12, 18, "damaged", 20]);
  }
  asGM(false);
  const s = await Hover.snapshot(to);
  assert.deepEqual([s.tier, s.health.kind, s.armor[0].label, s.weapons[0].label], ["sharp", "wound", "Metalgear", "Ajax"]);
  assert.doesNotMatch(JSON.stringify([s.armor, s.weapons, s.health]), /"(sp|spMax|ammo|value|hp)"/);
  // Their own token, with no Skill to speak of.
  mine.system.stats.tech.value = 1;
  assert.equal((await Hover.snapshot(from)).tier, "full");
  assert.equal((await Hover.snapshot(from)).range, null, "no range to yourself");
});

test("Skill bases of 9, 10, 13 and 14, from the selected token, else the player's character", async () => {
  const to = place("b", 600, ganger());
  asGM(false);
  const look = person({ system: { stats: { tech: { value: 5 } } } }, skills(0, 0), { pl1: 3 });
  const from = place("a", 0, look);
  const words = async (level) => {
    for (const i of look.items) i.system.level = level;
    const s = await Hover.snapshot(to);
    return [s.tier, s.weapons[0].label, s.armor[0].label];
  };
  canvas.tokens.controlled = [from];
  const type = F.typeLabel("assaultRifle");
  assert.deepEqual(await words(4), ["untrained", "Long gun", "Armored"]);
  assert.deepEqual(await words(5), ["trained", type, "Metalgear-grade"]);
  assert.deepEqual(await words(8), ["trained", type, "Metalgear-grade"]);
  assert.deepEqual(await words(9), ["sharp", "Ajax", "Metalgear"]);
  canvas.tokens.controlled = [];
  assert.equal((await words(9))[0], "untrained", "nobody to look with");
  player.character = look;
  assert.equal((await words(9))[0], "sharp");
  look.bonuses = { weaponstech: -5, basicTech: -5 };
  assert.equal((await words(9))[0], "untrained", "what always counts against the Skill");
  await Settings.set("hoverSkill", false);
  assert.equal((await words(0))[0], "sharp");
});

test("a selected token that isn't this player's measures nothing and lends no eyes", async () => {
  const to = place("b", 600, ganger());
  const theirs = place("a", 0, person({ system: { stats: { tech: { value: 9 } } } }, skills(9, 9)));
  asGM(false);
  canvas.tokens.controlled = [theirs];
  const s = await Hover.snapshot(to, { from: theirs });
  assert.deepEqual([s.tier, s.range, s.dv], ["untrained", null, []]);
});

test("hidden, secret, unseen and cloaked: nothing at all for a stranger, whatever is asked", async () => {
  const mine = place("a", 0, person({}, [weapon("Mine")], { pl1: 3 }));
  canvas.tokens.controlled = [mine];
  const to = place("b", 600, ganger());
  const cases = [
    ["hidden", () => (to.document.hidden = true), () => (to.document.hidden = false)],
    ["secret", () => (to.document.disposition = -2), () => (to.document.disposition = 0)],
    ["unseen", () => (to.visible = false), () => (to.visible = true)],
    ["cloaked", () => to.actor.createEmbeddedDocuments("ActiveEffect", [{ name: "Camo", flags: { [M]: { condition: "chromeOpticalCamo" } }, statuses: ["chromeOpticalCamo"] }]), () => to.actor.effects.clear()]
  ];
  for (const [name, on, off] of cases) {
    await on();
    asGM(false);
    assert.equal(await Hover.snapshot(to), null, name);
    enter(to);
    await later(40);
    assert.equal(panel(), null, `${name}: nothing drawn`);
    assert.equal(Hover.pin(to), false, `${name}: nor pinned`);
    assert.equal(DvDisplay.allows(to), false, `${name}: nor DVs on the map`);
    leave(to);
    asGM(true);
    const s = await Hover.snapshot(to);
    assert.deepEqual(s.tags, name === "unseen" ? [] : [name], `${name}: the GM's tag`);
    await off();
  }
  assert.ok(Cloak.mode !== "off");
});

test("a cloak their selected token has seen through hides nothing more", async () => {
  const mine = place("a", 0, person({}, [], { pl1: 3 }));
  const to = place("b", 600, ganger());
  await to.actor.createEmbeddedDocuments("ActiveEffect", [{ name: "Camo", flags: { [M]: { condition: "chromeOpticalCamo" } }, statuses: ["chromeOpticalCamo"] }]);
  to.document.flags = { [M]: { seenThrough: { a: true } } };
  asGM(false);
  assert.equal(await Hover.snapshot(to), null, "not with nobody selected");
  canvas.tokens.controlled = [mine];
  assert.ok(await Hover.snapshot(to));
});

test("npcHealth's three ways, a player's character, and a name the token keeps", async () => {
  const to = place("b", 600, ganger(), { displayName: 0 });
  asGM(false);
  const health = async (v) => {
    await Settings.set("npcHealth", v);
    return (await Hover.snapshot(to)).health;
  };
  assert.equal(await health("hidden"), null);
  assert.deepEqual(await health("wound"), { kind: "wound", wound: "lightlyWounded" });
  assert.deepEqual(await health("bar"), { kind: "bar", pct: 75, wound: "lightlyWounded" });
  to.actor.hasPlayerOwner = true;
  assert.equal((await health("hidden")).kind, "bar");
  assert.equal((await Hover.snapshot(to)).name, null);
  assert.match(V.intelHtml(await Hover.snapshot(to)), /Unknown/);
  to.document.displayName = 30;
  assert.equal((await Hover.snapshot(to)).name, "Token b");
});

test("OBSERVER knows the figures, but not the ammo", async () => {
  const to = place("b", 600, ganger({ pl1: 2 }));
  asGM(false);
  const s = await Hover.snapshot(to);
  assert.deepEqual([s.tier, s.health.kind, s.armor[0].sp, s.weapons[0].ammo], ["known", "numbers", 12, undefined]);
});

test("a Biomon Link gives vitals and nothing else, to the character's own token alone", async () => {
  const mine = person({ type: "character" }, [], { pl1: 3 });
  const pal = person({ type: "character", system: { derivedStats: { hp: { value: 30, max: 40 } }, ...worn(12, 18) } }, [wear("Metalgear", 18, 6)]);
  await Settings.set("linkNeedsImplant", false);
  await Settings.set("vitalLinks", { l: { id: "l", name: "Crew", members: [mine.id, pal.id] } });
  const to = place("b", 600, pal);
  asGM(false);
  const s = await Hover.snapshot(to);
  assert.deepEqual([s.tier, s.health.kind, s.health.value], ["untrained", "numbers", 30]);
  assert.equal(s.armor[0].sp, undefined);
  pal.isToken = true;
  assert.equal((await Hover.snapshot(to)).health.kind, "wound");
  await Settings.set("linkNeedsImplant", true);
});

test("an unlinked token answers for itself, not for the actor it came from", async () => {
  const base = ganger();
  const own = person({ name: "Ganger", system: { derivedStats: { hp: { value: 3, max: 40 } }, externalData: { currentArmorBody: { value: 0 }, currentArmorHead: { value: 0 } } } }, [weapon("Crusher", { weaponType: "shotgun" })]);
  own.id = base.id;
  own.isToken = true;
  const s = await Hover.snapshot(place("b", 600, own));
  assert.deepEqual([s.health.value, s.weapons.map((w) => w.label), s.armor], [3, ["Crusher"], []]);
});

test("the concealed flag and the never lists: gone for a stranger, still there for the GM", async () => {
  const to = place("b", 600, ganger({}, [weapon("Sleeve Gun", {}, { flags: { [M]: { concealed: true } } }), weapon("Holdout X"), weapon("Kendachi")]));
  await Settings.set("hoverNever", "holdout");
  await Settings.set("hoverNeverExact", "kendachi, metalgear");
  await Settings.set("hoverSkill", false);
  assert.equal((await Hover.snapshot(to)).weapons.length, 4);
  asGM(false);
  const s = await Hover.snapshot(to);
  assert.deepEqual([s.weapons.map((w) => w.label), s.armor], [["Ajax"], []]);
  asGM(true);
  const item = [...to.actor.items].find((i) => i.name === "Ajax");
  const controls = [];
  const renders = [];
  Hooks.callAll("getHeaderControlsItemSheetV2", { document: item, render: async (o) => renders.push(o) }, controls);
  await controls[0].onClick();
  assert.deepEqual(renders, [{ window: {} }], "its header menu is drawn again, to say what the next click does");
  assert.equal(item.flags[M].concealed, true);
  assert.notEqual(Hover.itemControl(item).label, controls[0].label);
  asGM(false);
  assert.equal(Hover.itemControl(item), null, "the GM's to say");
});

test("conditions: a stranger isn't told of the spoof, nor what it hides", async () => {
  const to = place("b", 600, ganger());
  await to.actor.createEmbeddedDocuments("ActiveEffect", [{ name: "Spoof", flags: { [M]: { condition: "qhVitalsSpoof" } }, statuses: ["qhVitalsSpoof"] }]);
  assert.ok((await Hover.snapshot(to)).conditions.some((c) => c.id === "qhVitalsSpoof"));
  asGM(false);
  await Settings.set("npcHealth", "bar");
  const s = await Hover.snapshot(to);
  assert.deepEqual([s.health.pct, s.conditions.filter((c) => c.id === "qhVitalsSpoof")], [100, []]);
});

test("cover pieces, vehicles, machines and containers", async () => {
  const crate = person({ type: "mook", name: "Crate", system: { derivedStats: { hp: { value: 25, max: 50 } } } });
  crate.flags = { [M]: { cover: { material: "steel", thickness: "thick" } } };
  const car = person({ name: "Galena", system: { derivedStats: { hp: { value: 30, max: 50 } }, stats: { move: { value: 20 } }, externalData: { currentArmorBody: { value: 13, max: 13 }, currentArmorHead: { value: 0 } } } });
  car.flags = { [VAS]: { positions: [{ id: "d", occupants: ["Actor.secret"] }] } };
  const ice = person({ type: "blackIce", name: "Hellhound", system: { stats: { rez: { value: 5, max: 20 } } } });
  const box = person({ type: "container", name: "Loot" }, [weapon("Prize")]);
  const tokens = [crate, car, ice, box].map((a, i) => place(`k${i}`, 600 + i * 200, a));
  const [c, v, m, b] = await Promise.all(tokens.map((t) => Hover.snapshot(t)));
  assert.deepEqual([c.kind, c.health.value, c.extra.map((x) => x.value), c.armor, c.weapons], ["cover", 25, ["Steel", "Thick"], [], []]);
  assert.deepEqual([v.kind, v.armor[0].sp, v.extra[0].value], ["vehicle", 13, "20"]);
  assert.match(V.intelHtml(v), /SDP 30\/50/);
  assert.doesNotMatch(JSON.stringify(v), /secret/, "who's aboard isn't here to give away");
  assert.deepEqual([m.kind, m.health.value], ["machine", 5]);
  assert.equal(b.intel, false);
  assert.equal(V.intelHtml(b), "");
  asGM(false);
  const [c2, v2, m2] = await Promise.all(tokens.map((t) => Hover.snapshot(t)));
  assert.equal(c2.health.value, 25, "cover's HP is everyone's");
  assert.deepEqual([v2.armor, v2.extra, v2.health], [[], [], { kind: "wound", wound: "damaged" }]);
  assert.deepEqual(m2.health, { kind: "wound", wound: "failing" });
});

test("another player's snapshot: only with word that they can see the token, and never from a token that isn't theirs", async () => {
  const to = place("b", 600, ganger());
  const from = place("a", 0, person());
  assert.equal(await Hover.snapshot(to, { user: player }), null);
  const s = await Hover.snapshot(to, { user: player, visible: true, from });
  assert.deepEqual([s.tier, s.range], ["untrained", null]);
});

test("range, height and DVs: a weapon with an underbarrel and Autofire, one out of reach, one empty", async () => {
  const shooter = person({}, [
    weapon("Ajax", { fireModes: { autoFire: 4 }, installedItems: { list: ["u"] } }),
    { _id: "u", name: "Underbarrel GL", type: "itemUpgrade", system: { isRanged: true, dvTable: "DV Grenade", weaponType: "grenadeLauncher", magazine: { value: 0, max: 2 }, modifiers: { secondaryWeapon: { configured: true } }, installedItems: { list: [] } } },
    weapon("Stubby", { dvTable: "DV Short", magazine: { value: 0, max: 6 } })
  ], { pl1: 3 });
  const from = place("a", 0, shooter);
  const to = place("b", 300, ganger(), { elevation: 8 });
  asGM(false);
  canvas.tokens.controlled = [from];
  const s = await Hover.snapshot(to);
  assert.deepEqual([s.range.value, s.range.rise, s.range.units], [10, 8, "m"]);
  assert.deepEqual(s.dv.map((r) => [r.label, r.mode, r.dv, r.empty]), [["Ajax", "single", 16, false], ["Ajax", "autofire", 22, false], ["Underbarrel GL", "single", 15, true], ["Stubby", "single", null, true]]);
  to.x = to.document.x = 1450;
  assert.deepEqual((await Hover.snapshot(to)).dv.map((r) => [r.dv, r.step])[1], [null, null], "past the Autofire table");
  canvas.tokens.controlled = [];
  const none = await Hover.snapshot(to);
  assert.deepEqual([none.range, none.dv, none.weapons.length], [null, [], 1], "nobody selected: what it is, and no more");
});

test("the DV display's text is what it was", async () => {
  const from = place("a", 0, person({}, [weapon("Ajax", { installedItems: { list: ["u"] } }), { _id: "u", name: "GL", type: "itemUpgrade", system: { isRanged: true, dvTable: "DV Grenade", weaponType: "grenadeLauncher", installedItems: { list: [] } } }, weapon("Stubby", { dvTable: "DV Short" }), weapon("Odd", { dvTable: "DV Nowhere" })]));
  canvas.tokens.controlled = [from];
  const to = place("b", 400, ganger());
  assert.deepEqual(await Dv.textFor(to), { text: "DV 16: Ajax\nDV 15: GL", lines: [{ label: "Ajax", dv: 16 }, { label: "GL", dv: 15 }], right: true });
  assert.deepEqual(Dv.measure(from, to), { distance: 8, by: "grid", up: 0, across: 8 });
  assert.equal(Dv.distance(from, to), 8);
});

test("cover in the way: hidden cover and a stranger's vehicle give nothing away", () => {
  const from = place("a", 0, person({}, [], { pl1: 3 }));
  const to = place("b", 800, ganger());
  const car = person({ name: "Galena" });
  const wall = place("w", 400, car, { name: "Militech van", displayName: 0 });
  const was = Cover.forShot;
  const ref = { kind: "vehicle", id: "w", label: "Militech van (SP 13)", hp: 40, max: 50 };
  Cover.forShot = () => ref;
  assert.deepEqual(F.coverBetween(from, to, { full: true }), { label: "Militech van (SP 13)", hp: 40, max: 50 });
  asGM(false);
  assert.deepEqual(F.coverBetween(from, to), { label: "A vehicle" });
  wall.document.displayName = 50;
  assert.deepEqual(F.coverBetween(from, to), { label: "Militech van" });
  wall.document.hidden = true;
  assert.equal(F.coverBetween(from, to), null);
  Object.assign(ref, { kind: "piece", label: "Secret crate" });
  assert.equal(F.coverBetween(from, to), null);
  wall.document.hidden = false;
  wall.document.displayName = 0;
  car.flags = { [M]: { cover: { material: "steel", thickness: "thin" } } };
  assert.deepEqual(F.coverBetween(from, to), { label: "Steel (Thin)", hp: 40, max: 50 });
  Cover.forShot = () => ({ kind: "wall", id: "x", label: "Stone (Thick)", hp: 9, max: 40 });
  assert.deepEqual(F.coverBetween(from, to), { label: "Stone (Thick)", hp: 9, max: 40 });
  Cover.forShot = () => ({ kind: "piece", id: "b", label: "Itself", hp: 1, max: 1, self: true });
  assert.equal(F.coverBetween(from, to), null);
  Cover.forShot = was;
});

/* ---------------------------------------- */
/*  On the screen                           */
/* ---------------------------------------- */

/** One of the GM's own selected, and someone to point at. */
const pair = (o = {}) => {
  const from = place("a", 200, person({}, [weapon("Mine")]));
  const to = place("b", 700, ganger(), o);
  canvas.tokens.controlled = [from];
  return [from, to];
};

test("pointing at a token opens the parts beside it, and leaving takes them away at once", async () => {
  const [, to] = pair();
  enter(to);
  assert.equal(panel(), null, "after the delay");
  await later(40);
  assert.match(shown("range"), /10 m/);
  assert.match(shown("intel"), /Token b.*HP 30\/40.*Metalgear.*SP 12\/18.*Ajax/s);
  assert.match(shown("dv"), /16.*Mine.*Hard/s);
  assert.equal(panel().attrs["aria-hidden"], "true");
  assert.ok(panel().classes.has("is-fading"));
  const rect = { x: 700, y: 200, w: 100, h: 100 };
  for (const p of ["range", "intel", "dv"]) assert.ok(apart(box(p), rect), p);
  // The map moves: only the place changes.
  const asked = Dv.report;
  Dv.report = () => assert.fail("nothing is worked out again");
  canvas.clientCoordinatesFromCanvas = (p) => ({ x: p.x + 100, y: p.y });
  const before = box("intel").x;
  Hooks.callAll("canvasPan");
  await later(5);
  assert.equal(box("intel").x, before + 100);
  Dv.report = asked;
  leave(to);
  assert.equal(panel(), null);
  assert.equal(doc.on.pointerover, undefined, "nothing left listening");
});

test("your own token: what it is, no range and no DVs", async () => {
  const [from] = pair();
  enter(from);
  await later(40);
  assert.ok(shown("intel"));
  assert.equal(shown("range") + shown("dv"), "");
});

test("a sweep over twenty tokens leaves nothing behind, and an answer that comes late never shows", async () => {
  const [, to] = pair();
  const crowd = Array.from({ length: 20 }, (_, i) => place(`c${i}`, 1000 + i * 100, ganger()));
  await Settings.set("hoverDelay", 20);
  for (const t of crowd) {
    enter(t);
    leave(t);
  }
  point(null);
  await later(50);
  assert.equal(panel(), null);
  await Settings.set("hoverDelay", 0);
  // Slow tables: the pointer is on someone else by the time they're read.
  const report = Dv.report;
  Dv.report = async (t, o) => {
    if (t === to) await later(60);
    return report.call(Dv, t, o);
  };
  enter(to);
  await later(30);
  assert.ok(shown("intel"), "the rest shows meanwhile");
  assert.equal(shown("dv"), "");
  leave(to);
  enter(crowd[3]);
  await later(100);
  assert.match(shown("intel"), /Token c3/);
  assert.equal(Hover.open.token, crowd[3]);
  assert.equal(Hover.open.snap.tokenId, "c3");
  Dv.report = report;
});

test("the highlight key hovers everyone: only the one under the pointer counts", async () => {
  const [from, to] = pair();
  point(null);
  for (const t of [from, to]) Hooks.callAll("hoverToken", t, true);
  await later(30);
  assert.equal(panel(), null);
  point(from);
  Hover.soon();
  await later(30);
  assert.equal(Hover.open.token, from);
});

test("it closes when the token is hidden, deleted or out of sight, on a drag, the token HUD and a new scene", async () => {
  const [from, to] = pair();
  const open = async () => {
    Hover.under.clear();
    enter(to);
    await later(35);
    assert.ok(panel());
  };
  for (const [name, act] of [
    ["the token HUD", () => Hooks.callAll("renderTokenHUD")],
    ["a drag", () => Hooks.callAll("refreshToken", { isPreview: true }, {})],
    ["a template", () => Hooks.callAll("drawMeasuredTemplate", { isPreview: true })],
    ["a new scene", () => Hooks.callAll("canvasTearDown")],
    ["the interface", () => doc.on.pointerover({ target: "sidebar" })],
    ["deleted", () => Hooks.callAll("deleteToken", to.document)]
  ]) {
    await open();
    act();
    assert.equal(panel(), null, name);
  }
  asGM(false);
  from.actor.testUserPermission = () => true;
  await open();
  to.visible = false;
  Hooks.callAll("sightRefresh");
  assert.equal(panel(), null, "out of sight");
  to.visible = true;
  await open();
  to.document.hidden = true;
  Hooks.callAll("updateToken", to.document, { hidden: true });
  assert.equal(panel(), null, "hidden");
  to.document.hidden = false;
  canvas.hud = { token: { rendered: true } };
  enter(to);
  await later(30);
  assert.equal(panel(), null, "nor under an open HUD");
});

test("it keeps up: HP, who's selected, a move; and what's kept is forgotten when something changes", async () => {
  const [, to] = pair();
  enter(to);
  await later(40);
  assert.equal(Hover.cache.size, 1);
  await to.actor.update({ "system.derivedStats.hp.value": 5 });
  assert.equal(Hover.cache.size, 0);
  await later(100);
  assert.match(shown("intel"), /HP 5\/40/);
  canvas.tokens.controlled = [];
  Hooks.callAll("controlToken");
  await later(100);
  assert.equal(shown("range") + shown("dv"), "");
});

test("settings take effect at once: parts, combat only, size, palette, motion, off", async () => {
  const [, to] = pair();
  enter(to);
  await later(40);
  const after = async (k, v) => {
    await Settings.set(k, v);
    await later(100);
  };
  await after("hoverIntel", "combat");
  assert.equal(shown("intel"), "");
  assert.ok(shown("range"));
  game.combat = { started: true, flags: {} };
  Hooks.callAll("updateCombat", game.combat, {});
  await later(100);
  assert.ok(shown("intel"));
  await after("hoverRange", "off");
  assert.equal(shown("range"), "");
  await after("hoverScale", 1.5);
  await after("hoverPalette", "safe");
  assert.deepEqual([panel().style["--ncm-hv-scale"], panel().dataset.palette], ["1.5", "safe"]);
  await after("hoverLine", "always");
  assert.equal(panel().kids.line.attrs.hidden, undefined);
  assert.equal(panel().kids.line.inner.attrs.x1, "250");
  await after("dvShow", false);
  assert.equal(shown("dv"), "");
  await after("hoverEnabled", false);
  assert.equal(panel(), null);
  assert.deepEqual([Hover.active.on, Hover.active.reason], [false, "off"]);
  await Settings.set("hoverEnabled", true);
  await Settings.set("fxMotion", false);
  leave(to);
  enter(to);
  await later(40);
  assert.ok(!panel().classes.has("is-fading"));
});

test("pinned by the key: on the target, focus and Escape, held for a look, gone with the target", async () => {
  const [, to] = pair();
  const key = keys.hoverPin;
  assert.deepEqual(key.editable, []);
  key.onDown({});
  assert.match(notes.at(-1)[1], /Target a token/);
  gm.targets.add(to);
  const button = { isConnected: true, focus: () => (doc.activeElement = button) };
  doc.activeElement = button;
  key.onDown({});
  key.onUp({});
  await later(100);
  assert.deepEqual([panel().attrs.role, panel().attrs["aria-hidden"], doc.activeElement === panel()], ["region", undefined, true]);
  assert.match(panel().attrs["aria-label"], /Token b/);
  assert.match(panel().kids.live.textContent, /Token b\. HP 30\/40/);
  assert.match(shown("intel"), /data-hover="close"/);
  assert.match(shown("dv"), /ncm-hv-note/);
  enter(canvas.tokens.controlled[0]);
  leave(to);
  await later(30);
  assert.equal(Hover.open.token, to, "pointing elsewhere changes nothing");
  let stopped = 0;
  panel().listeners.keydown({ key: "Escape", preventDefault() {}, stopPropagation: () => stopped++ });
  assert.deepEqual([Hover.open, stopped, doc.activeElement === button], [null, 1, true]);
  Hover.under.clear();
  key.onDown({});
  key.onDown({ repeat: true });
  assert.ok(Hover.open?.pinned);
  Hover._down -= 1000;
  key.onUp({});
  assert.equal(Hover.open, null, "held, it goes with the key");
  key.onDown({});
  gm.targets.clear();
  Hooks.callAll("targetToken", game.user, to, false);
  assert.equal(Hover.open, null, "the target changed");
  assert.equal(Hover.pin(to), true);
  await later(30);
  to.document.hidden = true;
  asGM(false);
  Hooks.callAll("updateToken", to.document, {});
  assert.equal(Hover.open, null, "the gate shut");
});

test("a listener adds lines, can change nothing else, and one that throws is let go", async () => {
  const [, to] = pair();
  const add = Hooks.on(HOVER_HOOK, (token, snap, { tier }) => {
    snap.extra.push({ id: "bounty", label: "Bounty <b>", value: `${tier}` });
    snap.armor = [];
    snap.name = "Someone";
  });
  const s = await Hover.snapshot(to);
  assert.deepEqual([s.extra.length, s.armor.length, s.name], [1, 1, "Token b"]);
  assert.match(V.intelHtml(s), /Bounty &lt;b&gt;/);
  Hooks.off(HOVER_HOOK, add);
  const bad = Hooks.on(HOVER_HOOK, () => {
    throw new Error("theirs");
  });
  const was = console.error;
  console.error = () => {};
  assert.deepEqual((await Hover.snapshot(to)).extra, []);
  console.error = was;
  Hooks.off(HOVER_HOOK, bad);
});

test("the range chip and the portraits aboard never overlap", async () => {
  const [, to] = pair();
  Occupants.rows.set("b", { el: { style: {}, dataset: {} }, count: 3 });
  const row = Occupants.boxOf(to);
  enter(to);
  await later(40);
  assert.ok(row.w > 0 && apart(box("range"), row), JSON.stringify([row, box("range")]));
  Occupants.rows.clear();
  assert.equal(Occupants.boxOf(to), null);
});

/* ---------------------------------------- */
/*  One set of DVs                          */
/* ---------------------------------------- */

test("dvWhere: the panel, the map, or both, never two by accident", async () => {
  const [, to] = pair();
  const see = async (where) => {
    leave(to);
    await Settings.set("dvWhere", where);
    enter(to);
    await later(40);
    return [!!shown("dv"), DvDisplay.draws];
  };
  assert.deepEqual(await see("panel"), [true, false]);
  assert.deepEqual(await see("canvas"), [false, true]);
  assert.deepEqual(await see("both"), [true, true]);
  await Settings.set("arsenalDvDisplay", false);
  assert.deepEqual(await see("panel"), [false, false], "the table's switch");
  await Settings.set("arsenalDvDisplay", true);
  await Settings.set("hoverEnabled", false);
  assert.equal(DvDisplay.draws, true, "no panel at this table: the map has them");
  await Settings.set("hoverEnabled", true);
  const release = DvDisplay.claim("my-tooltip");
  assert.deepEqual(await see("both"), [false, false], "another module's display");
  release();
  await Settings.set("dvOnlyInCombat", true);
  assert.deepEqual((await see("panel"))[0], false);
});

test("Diwako's module on: it draws the DVs, the rest is ours", async () => {
  const [, to] = pair();
  game.modules.set(DIWAKO, { id: DIWAKO, active: true });
  Hover.syncDv();
  enter(to);
  await later(40);
  assert.ok(shown("intel") && shown("range"));
  assert.equal(shown("dv"), "");
  assert.equal(DvDisplay.draws, false);
});

test("the other hover module on: ours stands back part by part, and the GM is told once", async () => {
  const [, to] = pair();
  const theirs = {};
  game.modules.set(OTHER, { id: OTHER, active: true, title: "Theirs" });
  const get = game.settings.get;
  game.settings.get = function (id, key) {
    return id === OTHER ? (key in theirs ? theirs[key] : (() => {
      throw new Error("unknown");
    })()) : get.call(this, id, key);
  };
  await Hover.ready();
  await Hover.ready();
  assert.equal(notes.filter(([, m]) => /Theirs is on/.test(m)).length, 1);
  assert.deepEqual([Hover.active.on, Hover.active.reason], [false, "thirdParty"]);
  assert.equal(DvDisplay.draws, false, "nor a second set of DVs on the map");
  enter(to);
  await later(40);
  assert.equal(panel(), null);
  assert.equal(Hover.pin(to), false);
  Object.assign(theirs, { showHoverInfo: true, showDVDisplay: true, showTargetLine: false, showDistanceDisplay: false });
  assert.deepEqual(Hover.active, { on: true, reason: "thirdParty", features: { intel: false, range: true, line: true, dv: false } });
  Hover.pick();
  await later(40);
  assert.ok(shown("range"));
  assert.equal(shown("intel") + shown("dv"), "");
  game.settings.get = get;
});

test("its settings read as ours", () => {
  const c = (o) => D.carryPlan("client", o);
  assert.deepEqual(c({}), {});
  assert.deepEqual(c({ showHoverInfo: false, hoverInfoOnlyInCombat: true }), { hoverIntel: "off" });
  assert.deepEqual(c({ hoverInfoOnlyInCombat: true, showDistanceDisplay: false }), { hoverIntel: "combat", hoverRange: "off" });
  assert.deepEqual(c({ distanceDisplayOnlyInCombat: true }), { hoverRange: "combat" });
  assert.deepEqual(c({ showDVDisplay: false, dvDisplayOnlyInCombat: false }), { dvShow: false, dvOnlyInCombat: false });
  assert.deepEqual(c({ dvDisplayOnlyInCombat: true }), { dvOnlyInCombat: true });
  assert.deepEqual([c({ showTargetLine: true }), c({ showTargetLine: true, targetLineOnlyInCombat: true }), c({ targetLineOnlyInCombat: true })], [{ hoverLine: "always" }, { hoverLine: "combat" }, {}]);
  assert.deepEqual([c({ globalScale: 5 }), c({ globalScale: 0.1 }), c({ globalScale: 1.23 }), c({ globalScale: "x" })], [{ hoverScale: 2 }, { hoverScale: 0.5 }, { hoverScale: 1.2 }, {}]);
  assert.deepEqual(c({ colorblindMode: true }), { hoverPalette: "safe" });
  assert.deepEqual(D.carryPlan("world", { skillBasedInfo: false, weaponWordExclusions: "Popup, Sleeve", armorWordExclusions: "sleeve,Weave", armorExactExclusions: "Skin" }), { hoverSkill: false, hoverNever: "Popup, Sleeve, Weave", hoverNeverExact: "Skin" });
});

test("its settings come over once it's off: once, only over a default, and theirs aren't touched", async () => {
  const was = game.settings.storage;
  const browser = { [`${OTHER}.showDistanceDisplay`]: "false", [`${OTHER}.colorblindMode`]: "true", [`${OTHER}.globalScale`]: "1.5" };
  worldSettings.set("1", { key: `${OTHER}.skillBasedInfo`, value: "false" });
  worldSettings.set("2", { key: `${OTHER}.weaponWordExclusions`, value: '"Popup"' });
  const before = JSON.stringify([[...worldSettings], browser]);
  game.settings.storage = { get: (scope) => (scope === "client" ? { getItem: (k) => browser[k] ?? null } : worldSettings) };
  game.modules.set(OTHER, { id: OTHER, active: true });
  assert.deepEqual(await Hover.carryOver(), [], "not while it's on");
  game.modules.set(OTHER, { id: OTHER, active: false });
  await Settings.set("hoverScale", 0.8);
  asGM(false);
  assert.deepEqual((await Hover.carryOver()).sort(), ["hoverPalette", "hoverRange"], "a player's own browser only");
  assert.equal(Settings.get("hoverScale"), 0.8, "chosen here already");
  asGM(true);
  assert.deepEqual((await Hover.ready()).sort(), ["hoverNever", "hoverSkill"]);
  assert.match(notes.at(-1)[1], /took over these hover info settings/);
  assert.deepEqual(Settings.get("hoverCarried").settings, { hoverSkill: false, hoverNever: "Popup" });
  assert.equal(JSON.stringify([[...worldSettings], browser]), before);
  await Settings.set("hoverSkill", true);
  assert.deepEqual(await Hover.carryOver(), []);
  assert.equal(Settings.get("hoverSkill"), true);
  game.settings.storage = was;
});

test("nothing of theirs stored: nothing marked, so a later look still finds it", async () => {
  assert.deepEqual(await Hover.carryOver(), []);
  assert.deepEqual([Settings.get("hoverCarriedClient"), Settings.get("hoverCarried")], [false, {}]);
});

test("why: each part, and what keeps it away", async () => {
  const [, to] = pair();
  await Settings.set("hoverRange", "combat");
  const w = await Hover.why(to);
  assert.deepEqual([w.parts.intel, w.parts.range, w.parts.line, w.tier], [{ shown: true, reason: null }, { shown: false, reason: "setting: combat" }, { shown: false, reason: "setting: off" }, "full"]);
});

test("every word it uses is there", () => {
  const word = (k) => game.i18n.localize(`NEONCOMBAT.HoverInfo.${k}`);
  for (const [, k] of D.ARMOR_CLASSES) word(`Word.${k}`);
  for (const k of ["sidearm", "longGun", "heavy", "melee", "armored", "worn", "chrome", "shield"]) word(`Word.${k}`);
  for (const k of ["intact", "marked", "damaged", "failing", "gone"]) word(`Condition.${k}`);
  for (const [, k] of D.DV_STEPS) word(`Step.${k}`);
  for (const k of ["hidden", "secret", "cloaked"]) word(`Tag.${k}`);
  for (const k of ["body", "head", "both", "shield"]) word(`Where.${k}`);
  assert.equal(missingKeys.size, 0, [...missingKeys].join(", "));
  assert.equal(CPR.armor(ganger(), { chrome: false }).body, 12);
});
