/** The Action HUD: layouts, the catalog of a character's actions, running them, and the templates. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeActor, makeCombat, registerSettings, asGM, testUsers, missingKeys, notes, chat } from "./helpers/foundry.mjs";

await registerSettings();
const { Registry } = await import("../scripts/conditions/registry.js");
const { Conditions } = await import("../scripts/conditions/engine.js");
const Lay = await import("../scripts/hud/layout.js");
const { catalog } = await import("../scripts/hud/catalog.js");
const { Run } = await import("../scripts/hud/run.js");
const { Hud } = await import("../scripts/hud/hud.js");
const { Compat } = await import("../scripts/compat.js");
Hooks.on("preCreateActiveEffect", (e, d, o, u) => Conditions.onPreCreate(e, d, o, u));
Hooks.on("createActiveEffect", (e, o, u) => Conditions.onCreate(e, o, u));
Registry.refresh();

const { player } = testUsers;

/** A solo with a Militech Crusher (shotgun, no autofire), an SMG (autofire), a knife, skills and a role. */
function solo() {
  return makeActor({ name: "Velvet", owners: [player.id] }, [
    { _id: "smg", name: "Militech Viper", type: "weapon", system: { equipped: "equipped", isRanged: true, magazine: { value: 0, max: 30 }, fireModes: { autoFire: 3, suppressiveFire: true }, damage: "2d6" } },
    { _id: "knife", name: "Combat Knife", type: "weapon", system: { equipped: "equipped", isRanged: false, damage: "1d6" } },
    { _id: "stash", name: "Spare Pistol", type: "weapon", system: { equipped: "carried", isRanged: true } },
    { _id: "eva", name: "Evasion", type: "skill", system: { stat: "dex", level: 6 } },
    { _id: "per", name: "Perception", type: "skill", system: { stat: "int", level: 4 } },
    { _id: "mel", name: "Melee Weapon", type: "skill", system: { stat: "dex", level: 5 } },
    { _id: "solo", name: "Solo", type: "role", system: { hasRoll: true, mainRoleAbility: "Combat Awareness", abilities: [{ name: "Threat Detection", hasRoll: true }, { name: "Damage Deflection", hasRoll: false }] } },
    { _id: "blue", name: "Blue Glass", type: "drug", system: { amount: 2 } }
  ]);
}

/* ---------------------------------------- */
/*  Layouts                                 */
/* ---------------------------------------- */

test("the template is the combat basics; a layout shows its visible groups, picks in order, empty groups left out", () => {
  const t = Lay.template();
  assert.deepEqual(t.groups.filter((g) => !g.hidden).map((g) => g.id), ["turn", "weapons", "skills", "role", "net", "chrome", "status", "utility", "macros"]);
  // A layout saved before the Chrome group existed gets it shown; other groups it predates stay hidden.
  const old = Lay.normalize({ v: 1, groups: [{ id: "turn", source: "turn", picks: null }] });
  assert.equal(old.groups.find((g) => g.id === "chrome").hidden, false);
  assert.equal(old.groups.find((g) => g.id === "net").hidden, true);
  const cat = {
    turn: [{ key: "turn:initiative" }],
    weapons: [{ key: "weapon:a" }, { key: "weapon:b" }],
    skills: [{ key: "skill:perception" }, { key: "skill:evasion" }, { key: "skill:stealth" }],
    stats: [{ key: "stat:ref" }]
  };
  const shown = Lay.resolve(t, cat);
  assert.deepEqual(shown.map((g) => g.id), ["turn", "weapons", "skills"], "no role, net, status or utility to show; STATs hidden");
  assert.deepEqual(shown[2].entries.map((e) => e.key), ["skill:evasion", "skill:perception", "skill:stealth"], "the template's order, missing skills skipped");
  // A group of your own mixes sources.
  let l = Lay.addGroup(t, "Go-to", "mine");
  l = Lay.addPick(l, "mine", "stat:ref");
  l = Lay.addPick(l, "mine", "weapon:b");
  assert.deepEqual(Lay.resolve(l, cat).at(-1), { id: "mine", source: null, name: "Go-to", icon: "fa-solid fa-star", entries: [{ key: "stat:ref" }, { key: "weapon:b" }] });
});

test("editing a layout: reorder groups and actions, choose instead of Auto, hide built-ins, remove your own", () => {
  let l = Lay.template();
  l = Lay.moveGroup(l, "skills", -1);
  assert.deepEqual(l.groups.slice(0, 3).map((g) => g.id), ["turn", "skills", "weapons"]);
  l = Lay.setAuto(l, "weapons", false, ["weapon:a", "weapon:b"]);
  assert.deepEqual(l.groups.find((g) => g.id === "weapons").picks, ["weapon:a", "weapon:b"], "starts from what it shows");
  l = Lay.movePick(l, "weapons", "weapon:b", -1);
  l = Lay.addPick(l, "weapons", "weapon:a");
  assert.deepEqual(l.groups.find((g) => g.id === "weapons").picks, ["weapon:b", "weapon:a"], "adding again moves it to the end");
  l = Lay.removePick(l, "skills", "skill:stealth");
  assert.ok(!l.groups.find((g) => g.id === "skills").picks.includes("skill:stealth"));
  l = Lay.setGroup(l, "turn", { name: "My Turn" });
  l = Lay.removeGroup(l, "turn");
  assert.equal(l.groups.find((g) => g.id === "turn").hidden, true, "a built-in group hides");
  l = Lay.addGroup(l, "X", "x1");
  l = Lay.removeGroup(l, "x1");
  assert.equal(l.groups.some((g) => g.id === "x1"), false);
  // Junk and older layouts come out usable.
  const fixed = Lay.normalize({ groups: [{ id: "skills", source: "skills", picks: ["skill:a", "skill:a"] }, { id: "bad", source: "spells" }, null] });
  assert.deepEqual(fixed.groups[0].picks, ["skill:a"]);
  assert.equal(fixed.groups.some((g) => g.id === "bad"), false);
  assert.equal(fixed.groups.find((g) => g.id === "weapons").hidden, true, "built-in groups it lacks come back hidden");
});

/* ---------------------------------------- */
/*  The catalog                             */
/* ---------------------------------------- */

test("a character's actions: equipped weapons with their fire modes, skills with their base, roles, conditions, STATs, drugs", async () => {
  const vee = solo();
  await vee.setFlag("cyberpunk-red-core", "firetype-smg", "autofire");
  await Conditions.add("prone", vee);
  const c = catalog(vee);
  assert.deepEqual(c.weapons.map((w) => w.key), ["weapon:militechviper", "weapon:combatknife", "hands:bare", "hands:equip"], "equipped only, then Bare Hands and Equip / Change Weapon");
  const smg = c.weapons[0];
  assert.deepEqual(smg.buttons.map((b) => b.key), ["atk:smg", "aim:smg", "auto:smg", "supp:smg", "dmg:smg", "rld:smg", "ammo:smg"]);
  assert.equal(smg.buttons.find((b) => b.on).key, "auto:smg", "the weapon's fire mode shows");
  assert.equal(smg.sub, "0/30");
  assert.equal(smg.alert, true, "empty magazine");
  assert.deepEqual(c.weapons[1].buttons.map((b) => b.key), ["atk:knife", "aim:knife", "dmg:knife"], "melee: no reload");
  assert.deepEqual(c.skills.map((s) => [s.key, s.run, s.sub]), [["skill:evasion", "sk:eva", "+12"], ["skill:meleeweapon", "sk:mel", "+11"], ["skill:perception", "sk:per", "+9"]]);
  assert.deepEqual(c.role.map((r) => r.run), ["ra:solo:main:Combat Awareness", "ra:solo:sub:Threat Detection"]);
  assert.equal(c.net.length, 0, "no cyberdeck, no Netrunning");
  assert.equal(c.status.find((s) => s.key === "cond:prone").on, true);
  assert.ok(!c.status.some((s) => /tarot|stakes|lightlyWounded/.test(s.key)));
  assert.equal(c.stats.find((s) => s.key === "stat:ref").sub, "7");
  assert.deepEqual(c.gear.map((g) => [g.key, g.sub]), [["drug:blueglass", "×2"]]);
  assert.deepEqual(c.turn.map((t) => t.key), ["turn:initiative", "turn:run", "turn:endTurn", "turn:deathSave", "turn:facedown"]);
  assert.equal(c.turn[0].off, true, "no encounter");
});

test("in a fight: Initiative shows, End Turn lights up on your turn, Death Save when Mortally Wounded", async () => {
  const vee = solo();
  const combat = makeCombat([vee]);
  combat.combatants.contents[0].initiative = 17;
  game.combat = combat;
  await vee.update({ "system.derivedStats.hp.value": 0, "system.derivedStats.deathSave.penalty": 2 });
  const t = catalog(vee).turn;
  assert.equal(t[0].sub, "17");
  assert.equal(t[2].alert, true);
  assert.deepEqual([t[3].alert, t[3].sub], [true, "+2"]);
  assert.deepEqual([t[1].key, t[1].on, t[1].off], ["turn:run", false, false], "a Run to take, on their Turn");
  game.combat = null;
});

test("in a stealth segment, the Stealth roll joins the Turn group", async () => {
  const { EncounterMode } = await import("../scripts/combat/mode.js");
  const vee = makeActor({ name: "Vee" }, [{ _id: "sth", name: "Stealth", type: "skill", system: { stat: "dex", level: 6 } }]);
  const combat = makeCombat([vee]);
  game.combat = combat;
  assert.ok(!catalog(vee).turn.some((t) => t.key === "turn:stealth"), "not in full combat");
  await combat.setFlag("cpr-neon-combat-manager", "mode", "stealth");
  assert.equal(EncounterMode.isStealth(combat), true);
  const t = catalog(vee).turn;
  const s = t.find((x) => x.key === "turn:stealth");
  assert.deepEqual([s.run, s.alert, t.indexOf(s)], ["sk:sth", true, 3]);
  game.combat = null;
});

/* ---------------------------------------- */
/*  Running actions                         */
/* ---------------------------------------- */

/** A CPR roll stand-in that records what happened to it. */
function fakeRoll(log, name) {
  return {
    name,
    luck: 0,
    async handleRollDialog(ev) {
      log.push(["dialog", name, !!ev?.ctrlKey]);
      return true;
    },
    async roll() {
      log.push(["roll", name]);
    }
  };
}

test("weapon buttons roll through CPR's own rolls; the fire mode sticks for Damage; Reload uses the sheet's", async () => {
  const vee = solo();
  const smg = vee.items.get("smg");
  const log = [];
  smg.createRoll = (type, actor, extra) => (log.push(["create", type, extra?.damageType ?? null]), fakeRoll(log, type));
  smg.confirmRoll = async (r) => (log.push(["confirm", r.name]), r);
  smg.doAction = async (actor, attrs) => log.push(["action", attrs["data-action"].nodeValue]);
  await Run.action(vee, "auto:smg", { event: { type: "click", ctrlKey: true } });
  assert.equal(vee.flags["cyberpunk-red-core"]["firetype-smg"], "autofire");
  assert.deepEqual(log.splice(0), [["create", "autofire", null], ["dialog", "autofire", true], ["confirm", "autofire"], ["roll", "autofire"]]);
  await Run.action(vee, "dmg:smg");
  assert.deepEqual(log[0], ["create", "damage", "autofire"], "Autofire damage");
  log.length = 0;
  await Run.action(vee, "atk:smg");
  assert.equal(vee.flags["cyberpunk-red-core"]["firetype-smg"], undefined, "a plain Attack clears the mode");
  log.length = 0;
  await Run.action(vee, "rld:smg");
  assert.deepEqual(log, [["action", "reload-ammo"]]);
});

test("skills, STATs and LUCK; conditions toggle; a roll card is posted", async () => {
  const vee = solo();
  const log = [];
  vee.items.get("eva").createRoll = (type) => Object.assign(fakeRoll(log, type), { luck: 2, rollCard: "modules/cpr-neon-combat-manager/templates/chat-card.hbs" });
  const before = chat.length;
  await Run.action(vee, "sk:eva");
  assert.deepEqual(log.map((x) => x[0]), ["dialog", "roll"]);
  assert.equal(vee.system.stats.luck.value, 3, "LUCK spent");
  assert.equal(chat.length, before + 1, "its card");
  vee.createRoll = (type, name) => (log.push(["actor", type, name]), fakeRoll(log, type));
  await Run.action(vee, "stat:ref");
  assert.deepEqual(log.find((x) => x[0] === "actor"), ["actor", "stat", "ref"]);
  await Run.action(vee, "cond:prone");
  assert.equal(Conditions.has("prone", vee), true);
  await Run.action(vee, "cond:prone");
  assert.equal(Conditions.has("prone", vee), false);
});

test("a Facedown carries Style Over All's bonus for looking like trouble, and nothing without it", async () => {
  const vee = solo();
  const SOA = "night-city-style-over-all";
  const facedown = async () => {
    const mods = [];
    vee.createRoll = (type) => (assert.equal(type, "facedown"), Object.assign(fakeRoll([], type), { addMod: (m) => mods.push(...m) }));
    assert.ok(await Run.action(vee, "turn:facedown"));
    return mods;
  };
  const soa = (active, getStyleSummary) => game.modules.set(SOA, { id: SOA, active, api: { getStyleSummary } });
  try {
    assert.deepEqual(await facedown(), [], "not installed");
    soa(true, (actor) => ({ threat: { band: "high", plus: actor === vee ? 1 : 0 } }));
    assert.deepEqual(await facedown(), [{ value: 1, source: "Looks like trouble" }]);
    soa(false, () => ({ threat: { plus: 1 } }));
    assert.deepEqual(await facedown(), [], "installed, not active");
    soa(true, () => ({ threat: { band: "low", plus: 0 } }));
    assert.deepEqual(await facedown(), [], "looks harmless");
    soa(true, () => null);
    assert.deepEqual(await facedown(), [], "no read of this actor");
    const warn = console.warn;
    console.warn = () => {};
    soa(true, () => { throw new Error("no config"); });
    assert.deepEqual(await facedown(), [], "an error there doesn't stop the roll");
    console.warn = warn;
  } finally {
    game.modules.delete(SOA);
  }
});

test("turn actions: Initiative needs an encounter; End Turn only on your turn", async () => {
  const vee = solo();
  game.combat = null;
  await Run.action(vee, "turn:initiative");
  assert.match(notes.at(-1)[1], /no encounter/);
  const combat = makeCombat([makeActor({ name: "Other" }), vee]);
  const rolled = [];
  combat.combatants.contents[1].token = {};
  combat.rollInitiative = async (ids) => rolled.push(...ids);
  let next = 0;
  combat.nextTurn = async () => next++;
  game.combat = combat;
  await Run.action(vee, "turn:initiative");
  assert.deepEqual(rolled, [combat.combatants.contents[1].id]);
  await Run.action(vee, "turn:endTurn");
  assert.equal(next, 0);
  assert.match(notes.at(-1)[1], /isn't this character's turn/);
  combat.turn = 1;
  await Run.action(vee, "turn:endTurn");
  assert.equal(next, 1);
  game.combat = null;
});

/* ---------------------------------------- */
/*  Per-player layouts                      */
/* ---------------------------------------- */

test("each player keeps their own layout, and can give one character a layout of its own", async () => {
  asGM(false);
  const vee = solo();
  const hazel = makeActor({ name: "Hazel", owners: [player.id] });
  assert.deepEqual(Hud.layoutFor(vee), Lay.template(), "the template to start");
  const mine = Lay.setGroup(Lay.template(), "net", { hidden: true });
  const draw = Hud.render;
  let drawn = 0;
  Hud.render = async () => { drawn += 1; };
  await Hud.saveLayout(mine);
  assert.equal(drawn, 1, "the HUD is drawn with it by the time it's saved");
  Hud.render = draw;
  assert.equal(Hud.layoutFor(hazel).groups.find((g) => g.id === "net").hidden, true, "for all my characters");
  const veeOnly = Lay.moveGroup(mine, "weapons", -1);
  await Hud.saveLayout(veeOnly, vee);
  assert.equal(Hud.hasOwn(vee), true);
  assert.equal(Hud.layoutFor(vee).groups[0].id, "weapons");
  assert.equal(Hud.layoutFor(hazel).groups[0].id, "turn");
  await Hud.clearLayout(vee);
  assert.equal(Hud.hasOwn(vee), false);
  assert.equal(Hud.layoutFor(vee).groups[0].id, "turn");
  assert.equal(testUsers.gm.flags["cpr-neon-combat-manager"], undefined, "the GM's layout is untouched");
  asGM(true);
});

test("macros: the ones the player can run, run for the character; one dropped on the HUD joins its Macros group", async () => {
  asGM(false);
  const vee = solo();
  const ran = [];
  const mk = (id, name, canExecute = true, pack = null) => ({
    id, name, img: "icons/svg/dice-target.svg", canExecute, pack, uuid: pack ? `Compendium.${pack}.Macro.${id}` : `Macro.${id}`,
    execute: async (scope) => ran.push([name, scope.actor?.name, scope.token ?? null]),
    toObject: () => ({ _id: id, name, type: "script", command: "" })
  });
  const world = [mk("m1", "Neon At Home: Spend IP"), mk("m2", "GM Only", false)];
  const fromPack = mk("p1", "Neon At Home: Biomonitor", true, "cpr-neon-at-home.macros");
  const prior = { macros: game.macros, fromUuid: globalThis.fromUuid, gdc: globalThis.getDocumentClass };
  game.macros = Object.assign(world, { get: (id) => world.find((m) => m.id === id) });
  globalThis.fromUuid = async (uuid) => [...world, fromPack].find((m) => m.uuid === uuid) ?? null;
  globalThis.getDocumentClass = () => ({ create: async (data) => {
    const m = mk(`w${world.length}`, data.name);
    m.author = { id: game.user.id };
    world.push(m);
    return m;
  } });
  try {
    const cat = catalog(vee);
    assert.deepEqual(cat.macros.map((e) => e.label), ["Neon At Home: Spend IP"], "only what the player can run");
    assert.equal(cat.macros[0].key, "macro:neonathomespendip");
    assert.equal(Lay.resolve(Hud.layoutFor(vee), cat).some((g) => g.id === "macros"), false, "nothing picked: no group");
    await Run.action(vee, "macro:m1", { token: "tok" });
    assert.deepEqual(ran.at(-1), ["Neon At Home: Spend IP", "Velvet", "tok"]);
    assert.equal(await Run.action(vee, "macro:m2"), null, "one they can't run doesn't");
    Hud.current = { actor: vee, token: null };
    await Hud.dropMacro({ type: "Macro", uuid: "Macro.m1" });
    await Hud.dropMacro({ type: "Macro", uuid: "Compendium.cpr-neon-at-home.macros.Macro.p1" });
    assert.ok(world.some((m) => m.name === "Neon At Home: Biomonitor"), "imported from the compendium");
    const shown = Lay.resolve(Hud.layoutFor(vee), catalog(vee)).find((g) => g.id === "macros");
    assert.deepEqual(shown.entries.map((e) => e.label), ["Neon At Home: Spend IP", "Neon At Home: Biomonitor"]);
  } finally {
    Hud.current = null;
    await Hud.saveLayout(Lay.template());
    game.macros = prior.macros;
    globalThis.fromUuid = prior.fromUuid;
    globalThis.getDocumentClass = prior.gdc;
    asGM(true);
  }
});

test("the Action HUD and its editor render with every string", async () => {
  const vee = solo();
  const base = "modules/cpr-neon-combat-manager/templates";
  const html = await Compat.renderTemplate(`${base}/action-hud.hbs`, Hud.context(vee));
  assert.ok(html.includes('data-run="auto:smg"') && html.includes('data-run="sk:eva"') && html.includes("Militech Viper"));
  assert.ok(html.includes('data-ah="edit"') && html.includes("HP 40/40"));
  const { HudEditor } = await import("../scripts/hud/hud-editor.js");
  const app = HudEditor.open(vee);
  const ctx = await app._prepareContext();
  const skills = ctx.groups.find((g) => g.id === "skills");
  assert.deepEqual(skills.chips.filter((c) => !c.missing).map((c) => c.label), ["Evasion", "Perception", "Melee Weapon"]);
  assert.ok(skills.chips.find((c) => c.key === "skill:stealth").missing, "the template's Stealth: this character hasn't got it");
  const editor = await Compat.renderTemplate(`${base}/action-hud-editor.hbs`, ctx);
  assert.ok(editor.includes('name="addPick"') && editor.includes('data-action="saveLayout"'));
  assert.equal(missingKeys.size, 0, [...missingKeys].join(", "));
});

test("a button's small label never reads NaN: a number that didn't work out shows nothing", async () => {
  const { cleanSub } = await import("../scripts/hud/hud.js");
  assert.equal(cleanSub({ key: "skill:evasion", sub: "+12" }), "+12");
  assert.equal(cleanSub({ key: "weapon:smg", sub: "0/30" }), "0/30");
  assert.equal(cleanSub({ key: "role:x", sub: "Solo" }), "Solo");
  assert.equal(cleanSub({ key: "util:sheet" }), "");
  const warn = console.warn;
  const said = [];
  console.warn = (m) => said.push(m);
  assert.equal(cleanSub({ key: "skill:athletics", sub: "+NaN" }), "");
  assert.equal(cleanSub({ key: "skill:athletics", sub: "+NaN" }), "");
  assert.equal(cleanSub({ key: "turn:initiative", sub: "NaN" }), "");
  assert.equal(cleanSub({ key: "weapon:x", sub: "undefined/8" }), "");
  console.warn = warn;
  assert.equal(said.filter((m) => /skill:athletics/.test(m)).length, 1, "named in the console once");
});

test("templates read their own values: a helper another module registers under the same name (sub, max, round...) can't take their place", async () => {
  const { readdirSync, readFileSync } = await import("node:fs");
  const dir = new URL("../templates/", import.meta.url);
  for (const f of readdirSync(dir).filter((x) => x.endsWith(".hbs"))) {
    const bare = [...readFileSync(new URL(f, dir), "utf8").matchAll(/\{\{\{?\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}?\}\}/g)].map((m) => m[1]).filter((n) => !["else", "this"].includes(n));
    assert.deepEqual(bare, [], `${f}: every value is looked up as this.<name>`);
  }
  // The case that showed: a "sub" helper (a - b) turned every small label into NaN.
  if (typeof Handlebars !== "undefined" && typeof Handlebars.registerHelper === "function") {
    Handlebars.registerHelper("sub", (a, b) => a - b);
    const html = await Compat.renderTemplate("modules/cpr-neon-combat-manager/templates/action-hud.hbs", { name: "V", hp: { value: 1, max: 1 }, groups: [{ id: "skills", label: "Skills", icon: "x", entries: [{ key: "skill:evasion", run: "sk:1", label: "Evasion", sub: "+12", icon: "x" }] }] });
    assert.match(html, /<small>\+12<\/small>/);
    assert.doesNotMatch(html, /NaN/);
    Handlebars.unregisterHelper("sub");
  }
});

test("scopes: how far each sees, read from its card; the Scope action raises a token's vision to it and puts it back", async () => {
  // Sight range off here: a magnifying scope multiplies what the token itself sees.
  await (await import("../scripts/settings.js")).Settings.set("sightRange", false);
  const { scopeOf, better, scopedRange, scopeLabel } = await import("../scripts/arsenal/scope-data.js");
  assert.deepEqual(scopeOf({ name: "Long Scope", description: "<p>See detail out to 100m. Two-handed Single Shots at 13–50m get +1.</p>" }), { range: 100 });
  assert.deepEqual(scopeOf({ name: "Sniping Scope", description: "See detail out to 800m/yds." }), { range: 800 });
  assert.deepEqual(scopeOf({ name: "Gaki Sniping Scope", description: "A Sniping Scope that sees detail out to 1,000m." }), { range: 1000 });
  assert.deepEqual(scopeOf({ name: "Jue Long Scope", description: "A Long Scope with a built-in Targeting Scope." }), { range: 100 }, "says what it is: that kind's distance");
  assert.deepEqual(scopeOf({ name: "TeleOptics", description: "See detail to 800m/yds." }), { range: 800 });
  assert.deepEqual(scopeOf({ name: "Aviation Tactical Optics Platform", description: "Smart Glasses with Anti-Dazzle, Image Enhance and TeleOptics." }), { range: 800 }, "TeleOptics built into what's worn");
  assert.deepEqual(scopeOf({ name: "Binoculars", description: "2–3× magnification." }), { factor: 3 });
  assert.equal(scopeOf({ name: "Short Scope", description: "Two-handed Single Shots at 0–12m get +1." }), null);
  assert.equal(scopeOf({ name: "Targeting Scope", description: "+1 to Aimed Shots." }), null);
  assert.deepEqual(better({ range: 100 }, { range: 800 }), { range: 800 });
  assert.deepEqual(better({ factor: 3 }, { range: 100 }), { range: 100 });
  assert.deepEqual(better(null, { factor: 3 }), { factor: 3 });
  assert.equal(scopedRange({ base: 30, scope: { range: 800 }, max: 240 }), 240, "no further than the scene");
  assert.equal(scopedRange({ base: 30, scope: { range: 100 } }), 100);
  assert.equal(scopedRange({ base: 30, scope: { factor: 3 } }), 90);
  assert.equal(scopedRange({ base: 200, scope: { range: 100 } }), 200, "never less than unaided");
  assert.equal(scopedRange({ base: 30 }), 30);
  assert.deepEqual([scopeLabel({ range: 800 }), scopeLabel({ factor: 3 })], ["800 m", "×3"]);

  const { Scope } = await import("../scripts/arsenal/scope.js");
  const { Settings } = await import("../scripts/settings.js");
  await Settings.set("scopeVision", true);
  await Settings.set("scopeAngle", 0);
  const M5 = "cpr-neon-combat-manager";
  const actor = makeActor({ name: "Shooter" }, [
    { _id: "rifle", name: "Assault Rifle", type: "weapon", system: { isRanged: true, equipped: "equipped", weaponType: "assaultRifle", installedItems: { list: ["mount"] } } },
    { _id: "mount", name: "Variable Scope Mount", type: "itemUpgrade", system: { description: { value: "Adds 3 slots for scopes only." }, installedItems: { list: ["long", "snipe"] } } },
    { _id: "long", name: "Long Scope", type: "itemUpgrade", system: { description: { value: "See detail out to 100m." } } },
    { _id: "snipe", name: "Sniping Scope", type: "itemUpgrade", system: { description: { value: "See detail out to 800m/yds." } } },
    { _id: "sr", name: "Sniper Rifle", type: "weapon", system: { isRanged: true, equipped: "equipped", weaponType: "sniperRifle" } },
    { _id: "stalker", name: "Militech Stalker", type: "weapon", system: { isRanged: true, equipped: "equipped", weaponType: "sniperRifle", description: { value: "<p>Modular.</p><p><strong>Class:</strong> Exotic Sniper Rifle<br><strong>Range table:</strong> Sniper Rifle<br><strong>Built-in:</strong> Sniping Scope</p><p><small>Item Compendium (2070)</small></p>" } } },
    { _id: "tenome", name: "Tsunami Arms Tenome", type: "weapon", system: { isRanged: true, equipped: "equipped", weaponType: "assaultRifle", description: { value: "<p><strong>Built-in:</strong> Magrail Kit (w/ Headtoll &amp; Silencer), Smart Scope (w/ Targeting Scope &amp; TeleOptics), Tech Rebuild<br><strong>Mods:</strong> Long Scope housing</p>" } } },
    { _id: "pistol", name: "Heavy Pistol", type: "weapon", system: { isRanged: true, equipped: "equipped", weaponType: "heavyPistol" } },
    { _id: "stowed", name: "Spare Rifle", type: "weapon", system: { isRanged: true, equipped: "carried", weaponType: "sniperRifle" } },
    { _id: "eyes", name: "TeleOptics", type: "cyberware", system: { isInstalled: true, description: { value: "See detail to 800m/yds." } } },
    { _id: "binos", name: "Binoculars", type: "gear", system: { equipped: "carried", description: { value: "2–3× magnification." } } }
  ]);
  const src = Scope.sources(actor);
  assert.deepEqual(src.map((s) => [s.key, s.name, s.scope.range ?? `x${s.scope.factor}`]), [
    ["zoom:rifle", "Sniping Scope", 800],
    ["zoom:stalker", "Sniping Scope", 800],
    ["zoom:tenome", "TeleOptics", 800],
    ["zoom:eyes", "TeleOptics", 800],
    ["zoom:binos", "Binoculars", "x3"]
  ], "the best scope fitted (through the mount); a scope the gun comes with; eyes; binoculars. A pistol and a stowed rifle have none");
  // A Sniper Rifle with no scope has nothing to look through, however far its range table goes.
  assert.ok(!src.some((s) => s.key === "zoom:sr"));
  const { builtInScope } = await import("../scripts/arsenal/scope-data.js");
  assert.deepEqual(builtInScope("<p><strong>Built-in:</strong> Bipod, Long Scope<br><strong>Mods:</strong> Sniping Scope rail</p>"), { name: "Long Scope", scope: { range: 100 } }, "only what's built in, not what its Mods line mentions");
  assert.equal(builtInScope("<p>Sees detail out to 800m through any scope.</p><p><strong>Built-in:</strong> Power Rebuild</p>"), null, "its own text isn't a scope");
  assert.equal(builtInScope("<p>No built-in line.</p>"), null);

  // The token: 30 m of sight in a 160° cone, a limited basic sight; a 400 m scene.
  const doc = {
    id: "tok", name: "Shooter", sight: { range: 30, angle: 160 }, flags: {}, parent: { dimensions: { size: 100, distance: 2, sceneWidth: 12000, sceneHeight: 16000 }, grid: { units: "m" } },
    detectionModes: [{ id: "basicSight", enabled: true, range: 30 }, { id: "lightPerception", enabled: true, range: null }],
    async update(u) {
      for (const [k, v] of Object.entries(u)) {
        if (k === "sight.range") this.sight.range = v;
        else if (k === "sight.angle") this.sight.angle = v;
        else if (k === "detectionModes") this.detectionModes = v;
        else if (k === `flags.${M5}.scope`) (this.flags[M5] ??= {}).scope = v;
        else if (k === `flags.${M5}.-=scope`) delete this.flags[M5]?.scope;
      }
    }
  };
  const info = ui.notifications.info;
  ui.notifications.info = () => {};
  assert.equal(await Scope.toggle(actor, "zoom:rifle", { token: doc }), true);
  assert.deepEqual([doc.sight.range, doc.sight.angle], [400, 160], "to the edge of the scene (800 m is past it), in the token's own cone");
  assert.equal(doc.detectionModes[0].range, 400, "a limited basic sight reaches as far");
  assert.equal(doc.detectionModes[1].range, null, "an unlimited sense is left alone");
  assert.equal(Scope.active(doc).key, "zoom:rifle");
  // The HUD: the rifle's button is lit; eyes and binoculars are entries of their own.
  const c = catalog(actor, { token: doc });
  const row = c.weapons.find((w) => w.label === "Assault Rifle");
  assert.equal(row.buttons.find((b) => b.key === "zoom:rifle").on, true);
  assert.ok(!c.weapons.find((w) => w.label === "Heavy Pistol").buttons.some((b) => b.key.startsWith("zoom:")));
  assert.deepEqual(c.weapons.filter((w) => String(w.key).startsWith("zoom:")).map((w) => [w.key, w.sub]), [["zoom:eyes", "800 m"], ["zoom:binos", "×3"]]);
  // Switching to the binoculars: three times what the token sees unaided, not three times the scope.
  await Scope.toggle(actor, "zoom:binos", { token: doc });
  assert.equal(doc.sight.range, 90);
  // Off: as it was.
  assert.equal(await Scope.toggle(actor, "zoom:binos", { token: doc }), false);
  assert.deepEqual([doc.sight.range, doc.sight.angle, doc.detectionModes[0].range, Scope.active(doc)], [30, 160, 30, null]);
  // A narrower field of view, by setting; never a wider one.
  await Settings.set("scopeAngle", 40);
  await Scope.toggle(actor, "zoom:eyes", { token: doc });
  assert.equal(doc.sight.angle, 40);
  await Scope.toggle(actor, "zoom:eyes", { token: doc });
  assert.equal(doc.sight.angle, 160);
  await Settings.set("scopeAngle", 200);
  await Scope.toggle(actor, "zoom:eyes", { token: doc });
  assert.equal(doc.sight.angle, 160, "not widened");
  await Scope.toggle(actor, "zoom:eyes", { token: doc });
  await Settings.set("scopeAngle", 0);
  // Switched off in the settings: no action, no entries.
  await Settings.set("scopeVision", false);
  assert.equal(await Scope.toggle(actor, "zoom:rifle", { token: doc }), null);
  assert.ok(!catalog(actor, { token: doc }).weapons.some((w) => String(w.key).startsWith("zoom:") || (w.buttons ?? []).some((b) => b.key.startsWith("zoom:"))));
  await Settings.set("scopeVision", true);
  ui.notifications.info = info;
});

/** A token as Foundry V13 has it: saved data apart from prepared, unlimited ranges prepared as Infinity, non-finite ones refused, flags merged. */
function v13Token({ sight = {}, modes = [], light = {} } = {}) {
  const src = { sight: { enabled: true, range: 0, angle: 360, ...sight }, detectionModes: modes, light: { dim: 0, bright: 0, angle: 360, color: null, alpha: 0.5, ...light }, flags: {} };
  const copy = (x) => JSON.parse(JSON.stringify(x));
  const doc = {
    id: "v13", name: "Vee", _source: src, sent: [], errors: 0, parent: { dimensions: { size: 100, distance: 2, sceneWidth: 3000, sceneHeight: 4000 }, grid: { units: "m" } },
    prepare() {
      this.flags = copy(src.flags);
      this.light = { ...src.light, color: src.light.color === null ? null : { css: src.light.color } };
      this.sight = { ...src.sight, range: src.sight.range ?? Infinity };
      this.detectionModes = src.detectionModes.map((m) => ({ ...m, range: m.range ?? Infinity }));
      if (!this.detectionModes.some((m) => m.id === "lightPerception")) this.detectionModes.push({ id: "lightPerception", enabled: true, range: Infinity });
      if (!this.detectionModes.some((m) => m.id === "basicSight")) this.detectionModes.push({ id: "basicSight", enabled: true, range: this.sight.range });
    },
    async update(u) {
      const bad = (r) => r !== null && !Number.isFinite(r);
      if (this.refuse || (u.detectionModes ?? []).some((m) => bad(m.range)) || ("sight.range" in u && bad(u["sight.range"])) || (u.light && u.light.color !== null && typeof u.light.color !== "string")) {
        this.errors++;
        return undefined;
      }
      this.sent.push(u);
      const merge = (a, b) => {
        for (const [k, v] of Object.entries(b)) {
          if (v && typeof v === "object" && !Array.isArray(v) && a[k] && typeof a[k] === "object") merge(a[k], v);
          else a[k] = v;
        }
      };
      for (const [k, v] of Object.entries(u)) {
        const parts = k.split(".");
        const last = parts.pop();
        let at = src;
        for (const p of parts) at = at[p] ??= {};
        if (last.startsWith("-=")) delete at[last.slice(2)];
        else merge(at, { [last]: v === undefined ? v : copy(v) });
      }
      this.prepare();
      return this;
    }
  };
  doc.prepare();
  return doc;
}

test("scopes on a V13 token: what's saved is what's written, never Foundry's prepared Infinity; a refused change isn't announced", async () => {
  const { Scope } = await import("../scripts/arsenal/scope.js");
  const { Far } = await import("../scripts/senses/far.js");
  const { Senses } = await import("../scripts/senses/senses.js");
  const { Settings } = await import("../scripts/settings.js");
  const kept = Object.fromEntries(["scopeVision", "scopeAngle", "sightRange", "sightBase", "torchAction"].map((k) => [k, Settings.get(k)]));
  for (const [k, v] of Object.entries({ scopeVision: true, scopeAngle: 20, sightRange: true, sightBase: 50, torchAction: true })) await Settings.set(k, v);
  const actor = makeActor({ name: "Vee" }, [
    { _id: "tele", name: "TeleOptics", type: "cyberware", system: { isInstalled: true, description: { value: "See detail to 800m/yds." } } },
    { _id: "binos", name: "Binoculars", type: "gear", system: { equipped: "carried", description: { value: "2–3× magnification." } } },
    { _id: "gun", name: "Sniper Rifle", type: "weapon", system: { isRanged: true, equipped: "equipped", weaponType: "sniperRifle", description: { value: "<p><strong>Built-in:</strong> Long Scope</p>" } } },
    { _id: "lamp", name: "Flashlight", type: "gear", system: { equipped: "carried", description: { value: "100m/yd beam." } } }
  ]);
  const said = [];
  const info = ui.notifications.info;
  ui.notifications.info = (m) => said.push(m);
  const at = (d) => [d._source.sight.range, d._source.sight.angle, d._source.detectionModes];
  try {
    // Nothing saved but the defaults: the eyes, then the gun's own scope, then binoculars, then off.
    const doc = v13Token();
    assert.equal(await Scope.toggle(actor, "zoom:eyes", { token: doc }), true);
    assert.deepEqual(at(doc), [100, 20, []], "to the edge of the scene, down the scope's cone");
    assert.ok(!("detectionModes" in doc.sent[0]), "no senses of its own to change");
    assert.equal(Far.reachOf(doc).scope, 800);
    assert.equal(await Scope.toggle(actor, "zoom:gun", { token: doc }), true);
    assert.deepEqual([Scope.active(doc).key, Far.reachOf(doc).scope], ["zoom:gun", 100]);
    doc.parent.dimensions.sceneWidth = 30000;
    assert.equal(await Scope.toggle(actor, "zoom:binos", { token: doc }), true);
    assert.equal(doc._source.sight.range, 150, "three times the naked eye's 50");
    assert.equal(Far.reachOf(doc).scope, 150, "not the distance of the scope before it");
    assert.equal(await Scope.toggle(actor, "zoom:binos", { token: doc }), false);
    assert.deepEqual([...at(doc), Scope.active(doc)], [0, 360, [], null]);

    // Limited senses go up and come back; one with no limit stays null. Eyes with no limit are left alone.
    const modes = [{ id: "basicSight", enabled: true, range: 10 }, { id: "lightPerception", enabled: true, range: null }];
    const night = v13Token({ sight: { range: null }, modes });
    assert.equal(await Scope.toggle(actor, "zoom:gun", { token: night }), true);
    assert.deepEqual([night._source.sight.range, night._source.detectionModes.map((m) => m.range)], [null, [100, null]]);
    assert.equal(Scope.active(night).range, 100);
    assert.equal(await Scope.toggle(actor, "zoom:gun", { token: night }), false);
    assert.deepEqual(at(night), [null, 360, modes]);
    assert.equal(doc.errors + night.errors, 0);

    // Refused: nothing is up, and nothing says it is.
    said.length = 0;
    const no = v13Token();
    no.refuse = true;
    assert.equal(await Scope.toggle(actor, "zoom:eyes", { token: no }), null);
    assert.deepEqual([said, Scope.active(no)], [[], null]);

    // A torch gives back the light as saved, its colour included.
    const lit = v13Token({ light: { dim: 4, bright: 2, color: "#00ff00" } });
    await Senses.toggleTorch(actor, { token: lit });
    assert.equal(lit._source.light.dim, 100);
    await Senses.toggleTorch(actor, { token: lit });
    assert.deepEqual([lit._source.light.dim, lit._source.light.color, lit.errors], [4, "#00ff00", 0]);
  } finally {
    ui.notifications.info = info;
    for (const [k, v] of Object.entries(kept)) await Settings.set(k, v);
  }
});

test("ways of seeing and a torch: what gives them, switching one on, what heat shows, and the light a torch throws", async () => {
  const D = await import("../scripts/senses/senses-data.js");
  assert.deepEqual(D.modesOf({ name: "Low Light / Infrared / UV", description: "Paired. Darkness, smoke and fog penalties drop to 0." }), ["lowlight", "infrared", "uv"]);
  assert.deepEqual(D.modesOf({ name: "Infrared Nightvision Scope", description: "Cuts penalties for darkness, smoke and fog to 0. Shows warm bodies against cold metal." }), ["infrared"]);
  assert.deepEqual(D.modesOf({ name: "M-98A3 Enhanced Combat Helmet", description: "Smart Glasses with Anti-Dazzle, Low Light/Infrared/UV and Targeting Scope" }), ["lowlight", "infrared", "uv"], "built into what's worn");
  assert.deepEqual(D.modesOf({ name: "IR/UV Laser Sight", description: "A Laser Sight that only works if you see in infrared or nightvision." }), [], "a sight that needs such eyes isn't such eyes");
  assert.deepEqual(D.modesOf({ name: "TeleOptics", description: "See detail to 800m/yds." }), []);
  // What switches a cloak on: an FBC's Chameleon Coating (installed), a Ghostsuit (worn).
  const { switchesOf: sw } = await import("../scripts/neonfx/switches.js");
  const cloaks = sw([
    { id: "cc", name: "FBC Chameleon Coating", type: "cyberware", installed: true, effects: [] },
    { id: "gs", name: "Militech M97 Ghostsuit", type: "gear", worn: true, installed: false, effects: [] },
    { id: "g2", name: "Militech M97 Ghostsuit", type: "gear", worn: false, installed: false, effects: [] }
  ], []);
  assert.deepEqual(cloaks.map((c) => [c.kind, c.id]), [["condition", "chromeCloak"]], "one Cloaked switch, from either; a Ghostsuit in the bag gives none");
  // Heat.
  assert.equal(D.heatOf({ meat: true }), "warm");
  assert.equal(D.heatOf({ meat: true, borg: true }), "cold", "a Full Body Conversion reads cold");
  assert.equal(D.heatOf({ meat: true, borg: true, skinned: true }), "warm", "unless Realskinn covers it");
  assert.equal(D.heatOf({ meat: true, damped: true }), null, "Thermal Damping with the camo running: nothing");
  assert.equal(D.heatOf({ meat: false }), null, "a vehicle, a crate");
  assert.equal(D.heatOf({ meat: true, dead: true }), "cold");
  assert.equal(D.isBorgPart("FBC EMP Coating"), true);
  assert.equal(D.isBorgPart("Sycust Cyberspine"), false, "a Cyberspine alone isn't a Full Body Conversion");
  // Torches.
  assert.deepEqual(D.torchOf({ name: "Flashlight", description: "100m/yd beam, 10 hours a charge." }), { range: 100 });
  assert.deepEqual(D.torchOf({ name: "Flashlight Cyberfinger", description: "A flashlight in the fingertip." }), { range: 20 });
  assert.equal(D.torchOf({ name: "Centurion Essentials Thermo-Dirk", description: "A heated blade." }), null);
  assert.equal(D.torchOf({ name: "Binoculars", description: "2–3× magnification." }), null);
  assert.deepEqual(D.torchLight({ range: 100, angle: 60, max: 80 }), { dim: 80, bright: 20, angle: 60, color: "#fff1c9", alpha: 0.35, luminosity: 0.5, attenuation: 0.6 });

  const { Senses } = await import("../scripts/senses/senses.js");
  const { Settings } = await import("../scripts/settings.js");
  const { withVision } = await import("../scripts/neonfx/screen.js");
  const { Conditions } = await import("../scripts/conditions/engine.js");
  for (const k of ["visionModes", "visionHeat", "torchAction"]) await Settings.set(k, true);
  await Settings.set("torchAngle", 60);
  const M6 = "cpr-neon-combat-manager";
  const eyes = { _id: "eyes", name: "Low Light / Infrared / UV", type: "cyberware", system: { isInstalled: true, description: { value: "Darkness, smoke and fog penalties drop to 0." } } };
  const actor = makeActor({ name: "Scout" }, [eyes, { _id: "torch", name: "Flashlight", type: "gear", system: { equipped: "carried", description: { value: "100m/yd beam." } } }]);
  const plain = makeActor({ name: "Plain" }, [
    { _id: "rifle", name: "Rifle", type: "weapon", system: { isRanged: true, equipped: "equipped", installedItems: { list: ["ir"] } } },
    { _id: "ir", name: "Infrared Nightvision Scope", type: "itemUpgrade", system: { description: { value: "Shows warm bodies against cold metal." } } }
  ]);
  assert.deepEqual(Senses.modes(actor).map((m) => m.mode), ["lowlight", "infrared", "uv"]);
  assert.deepEqual(Senses.modes(plain).map((m) => [m.mode, m.by]), [["infrared", "Infrared Nightvision Scope"]], "through the scope on the gun in hand");
  assert.deepEqual(Senses.modes(makeActor({ name: "Nobody" })), []);
  assert.deepEqual(Senses.torch(actor), { range: 100, by: "Flashlight" });
  assert.equal(Senses.torch(plain), null);

  const mkDoc = (name) => ({
    id: name, name, flags: {}, light: { dim: 0, bright: 0, angle: 360, color: null, alpha: 0.5 }, parent: { dimensions: { size: 100, distance: 2, sceneWidth: 3000, sceneHeight: 4000 } },
    async update(u) {
      for (const [k, v] of Object.entries(u)) {
        if (k === "light") this.light = { ...this.light, ...v };
        else if (k.startsWith(`flags.${M6}.-=`)) delete this.flags[M6]?.[k.split("-=")[1]];
        else if (k.startsWith(`flags.${M6}.`)) (this.flags[M6] ??= {})[k.split(".").pop()] = v;
      }
    }
  });
  const doc = mkDoc("Scout");
  // One way of seeing at a time; the same again switches it off.
  assert.equal(await Senses.toggleVision(actor, "infrared", { token: doc }), "infrared");
  assert.equal(Senses.vision(doc), "infrared");
  assert.equal(await Senses.toggleVision(actor, "lowlight", { token: doc }), "lowlight");
  assert.equal(Senses.vision(doc), "lowlight");
  assert.equal(await Senses.toggleVision(plain, "uv", { token: mkDoc("Plain") }), null, "not theirs to switch on");
  // The HUD.
  const c = catalog(actor, { token: doc });
  assert.deepEqual(c.weapons.filter((w) => String(w.key).startsWith("sense:")).map((w) => [w.key, w.on]), [["sense:lowlight", true], ["sense:infrared", false], ["sense:uv", false], ["sense:torch", false]]);
  assert.equal(await Senses.toggleVision(actor, "lowlight", { token: doc }), null);
  assert.equal(Senses.vision(doc), null);

  // The torch: a cone as far as the beam, no further than the scene (100 m here); off, the light it had.
  doc.light = { dim: 4, bright: 2, angle: 360, color: "#00ff00", alpha: 0.5 };
  assert.equal(await Senses.toggleTorch(actor, { token: doc }), true);
  assert.deepEqual([doc.light.dim, doc.light.bright, doc.light.angle], [100, 25, 60]);
  assert.equal(Senses.torchOn(doc), true);
  assert.equal(await Senses.toggleTorch(actor, { token: doc }), false);
  assert.deepEqual([doc.light.dim, doc.light.bright, doc.light.angle, doc.light.color], [4, 2, 360, "#00ff00"]);
  assert.equal(await Senses.toggleTorch(plain, { token: mkDoc("Plain") }), null, "no flashlight");

  // What heat sight makes of people.
  const person = { actor: makeActor({ name: "Ganger" }) };
  const borg = { actor: makeActor({ name: "Borg" }, [{ _id: "fbc", name: "FBC Gemini Sculpt", type: "cyberware", system: { isInstalled: true } }]) };
  const skinned = { actor: makeActor({ name: "Skinned" }, [{ _id: "fbc", name: "FBC EMP Coating", type: "cyberware", system: { isInstalled: true } }, { _id: "rs", name: "Realskinn Plating", type: "cyberware", system: { isInstalled: true } }]) };
  const ghost = { actor: makeActor({ name: "Ghost" }, [{ _id: "td", name: "Thermal Damping", type: "itemUpgrade", system: {} }]) };
  assert.deepEqual([Senses.heat(person), Senses.heat(borg), Senses.heat(skinned)], ["warm", "cold", "warm"]);
  assert.equal(Senses.heat(ghost), "warm", "the damping does nothing until the camo runs");
  await Conditions.add("chromeOpticalCamo", ghost.actor);
  assert.equal(Senses.heat(ghost), null);
  assert.equal(Senses.heat({ actor: makeActor({ name: "Truck", type: "vehicle" }) }), null);
  // Neon Hub's Full Borg module says who is in a body: moved in with Go Metal, a body from its
  // compendium, or carrying a piece a body put in. No chrome with "FBC" in its name needed.
  const { CPR: Sys } = await import("../scripts/cpr.js");
  const FB = "cpr-neon-full-borg";
  const metal = makeActor({ name: "Gone Metal" });
  metal.flags[FB] = { fbc: { body: { id: "b1", name: "Gemini" }, since: 0 } };
  const body = makeActor({ name: "Dragoon" });
  body.flags[FB] = { fbcBody: { maker: "Militech" } };
  const piece = makeActor({ name: "Pieces" }, [{ _id: "p1", name: "Chassis", type: "cyberware", system: { isInstalled: true }, flags: { [FB]: { body: "b1" } } }]);
  const out = makeActor({ name: "Out Again" });
  out.flags[FB] = { fbc: { body: null, coreSlots: null } };
  assert.deepEqual([metal, body, piece, out, person.actor, borg.actor].map((x) => Sys.isBorg(x)), [true, true, true, false, false, true]);
  assert.deepEqual([Senses.heat({ actor: metal }), Senses.heat({ actor: body }), Senses.heat({ actor: piece }), Senses.heat({ actor: out })], ["cold", "cold", "cold", "warm"]);
  const { OS: Cards2 } = await import("../scripts/neonfx/os.js");
  assert.equal(Cards2.framed(metal), true, "and it carries an Apogee's load, for the chrome cards");
  assert.equal(Cards2.framed(person.actor), false);

  // The screen: the mode's look under running chrome, over a Kerenzikov.
  const v = { mode: "infrared", tint: "#ff7a1a" };
  assert.deepEqual(withVision(null, v), { kind: "infrared", tint: "#ff7a1a" });
  assert.deepEqual(withVision({ kind: "kerenzikov", tint: "#3d8bff" }, v), { kind: "infrared", tint: "#ff7a1a" });
  assert.deepEqual(withVision({ kind: "sandevistan", tint: "#39ff14" }, v), { kind: "sandevistan", tint: "#39ff14" });
  assert.equal(withVision(null, v, { enabled: false }), null);
  assert.equal(withVision(null, null), null);

  // Switched off in the settings: no actions.
  await Settings.set("visionModes", false);
  await Settings.set("torchAction", false);
  assert.ok(!catalog(actor, { token: doc }).weapons.some((w) => String(w.key).startsWith("sense:")));
  await Settings.set("visionModes", true);
  await Settings.set("torchAction", true);
});

test("sight range: people are made out to the naked eye's reach and the map stays in view; a scope reaches past it down a narrow cone; the haze follows; old tokens are put back", async () => {
  const D = await import("../scripts/senses/sight-data.js");
  // The token's own modes, with light perception held to a range, and back.
  let r = D.withRange([], 50);
  assert.deepEqual(r, { modes: [{ id: "lightPerception", enabled: true, range: 50 }], was: null, changed: true });
  assert.deepEqual(D.withoutRange(r.modes, r.was), [], "there was none: none again");
  r = D.withRange([{ id: "basicSight", enabled: true, range: 10 }, { id: "lightPerception", enabled: true, range: null }], 50);
  assert.deepEqual(r.modes, [{ id: "basicSight", enabled: true, range: 10 }, { id: "lightPerception", enabled: true, range: 50 }]);
  assert.deepEqual(r.was, { id: "lightPerception", enabled: true, range: null });
  assert.deepEqual(D.withoutRange(r.modes, r.was), [{ id: "basicSight", enabled: true, range: 10 }, { id: "lightPerception", enabled: true, range: null }]);
  assert.equal(D.withRange(r.modes, 50).changed, false, "already there");
  assert.equal(D.lightRange(r.modes), 50);
  assert.equal(D.lightRange([{ id: "lightPerception", enabled: true, range: null }]), Infinity);
  assert.equal(D.lightRange([]), Infinity);
  // The clear part of the map: all round, or a wedge the way the token faces with its feet.
  const circle = D.clearShape({ center: { x: 1000, y: 1000 }, range: 2500, angle: 360 });
  assert.equal(circle.kind, "circle");
  assert.equal(D.inClear(circle, { x: 3400, y: 1000 }), true);
  assert.equal(D.inClear(circle, { x: 3600, y: 1000 }), false);
  // Foundry's rotation 0 faces down the screen; 270 faces right.
  const cone = D.clearShape({ center: { x: 1000, y: 1000 }, range: 40000, angle: 20, rotation: 270, near: 90 });
  assert.equal(cone.kind, "cone");
  assert.equal(D.inClear(cone, { x: 30000, y: 1000 }), true, "far down the scope");
  assert.equal(D.inClear(cone, { x: 3000, y: 3000 }), false, "off to the side: nothing");
  assert.equal(D.inClear(cone, { x: 400, y: 1000 }), false, "behind");
  assert.equal(D.inClear(cone, { x: 1050, y: 1050 }), true, "their own feet");
  assert.equal(D.inClear(D.clearShape({ center: { x: 0, y: 0 }, range: 500, angle: 20, rotation: 0 }), { x: 0, y: 400 }), true, "rotation 0: down the screen");

  const { Sight, BASE_FLAG } = await import("../scripts/senses/sight.js");
  const { Scope } = await import("../scripts/arsenal/scope.js");
  const { Settings } = await import("../scripts/settings.js");
  const M8 = "cpr-neon-combat-manager";
  const { scopedRange: scopedRangeOf } = await import("../scripts/arsenal/scope-data.js");
  await Settings.set("sightBase", 50);
  await Settings.set("scopeVision", true);
  await Settings.set("scopeAngle", 20);
  const actor = makeActor({ name: "Sniper" }, [
    { _id: "sr", name: "Sniper Rifle", type: "weapon", system: { isRanged: true, equipped: "equipped", weaponType: "sniperRifle", installedItems: { list: ["sc"] } } },
    { _id: "sc", name: "Sniping Scope", type: "itemUpgrade", system: { description: { value: "See detail out to 800m/yds." } } }
  ]);
  const mkDoc = (name, a) => ({
    id: name, name, actor: a, rotation: 270, sight: { range: 0, angle: 160 }, flags: {}, detectionModes: [], _source: { detectionModes: [] },
    parent: { dimensions: { size: 100, distance: 2, sceneWidth: 30000, sceneHeight: 30000 }, grid: { units: "m" } },
    async update(u) {
      for (const [k, v] of Object.entries(u)) {
        if (k === "detectionModes") { this.detectionModes = v; this._source.detectionModes = v; }
        else if (k === "sight.range") this.sight.range = v;
        else if (k === "sight.angle") this.sight.angle = v;
        else if (k.startsWith(`flags.${M8}.-=`)) delete this.flags[M8]?.[k.split("-=")[1]];
        else if (k.startsWith(`flags.${M8}.`)) (this.flags[M8] ??= {})[k.split(".").pop()] = v;
      }
    }
  });
  const doc = mkDoc("Sniper", actor);
  const crate = mkDoc("Crate", makeActor({ name: "Crate", type: "container" }));
  const gm = game.user.isGM;
  game.user.isGM = true;
  await Settings.set("sightRange", true);
  // Nothing is written on a token: the range is asked of the setting.
  assert.equal(Sight.rangeOf(doc), 50);
  assert.deepEqual([doc.detectionModes, doc.flags[M8]], [[], undefined]);
  assert.equal(Sight.rangeOf(crate), Infinity, "a crate has no eyes");
  await Settings.set("sightBase", 80);
  assert.equal(Sight.rangeOf(doc), 80, "the setting moves: so does the range");
  await Settings.set("sightBase", 50);

  // Foundry's light perception is asked our question too, for tokens only.
  const asked = [];
  const mode = { _testRange(vs, m, target, test) { asked.push(target?.document?.name ?? "point"); return m.range === null || true; } };
  const savedConfig = globalThis.CONFIG;
  globalThis.CONFIG = { ...(savedConfig ?? {}), Canvas: { detectionModes: { lightPerception: mode } } };
  assert.equal(Sight.patchDetection(), true);
  assert.equal(Sight.patchDetection(), true, "once");
  const savedCanvas = globalThis.canvas;
  globalThis.canvas = { ready: true, dimensions: { size: 100, distance: 2, width: 30000, height: 30000 }, tokens: { controlled: [] } };
  const viewer = { document: doc, getLightRadius: (m) => (m / 2) * 100 + 50 };
  const source = { object: viewer, x: 1000, y: 1000 };
  const other = (name) => ({ document: { documentName: "Token", name } });
  const sees = (target, x, y) => mode._testRange(source, { range: null }, target, { point: { x, y } });
  assert.equal(sees(other("Near"), 3400, 1000), true, "48 m off: made out");
  assert.equal(sees(other("Far"), 4000, 1000), false, "60 m off: not made out");
  assert.equal(sees(undefined, 20000, 1000), true, "the map itself, however far");
  assert.equal(sees({ document: { documentName: "Note" } }, 20000, 1000), true, "a note");
  assert.equal(sees(viewer, 1000, 1000), true, "themself");
  assert.equal(mode._testRange({ object: { document: crate } , x: 0, y: 0 }, { range: null }, other("Far"), { point: { x: 9000, y: 0 } }), true, "a token this feature leaves alone sees as Foundry says");
  // Foundry's own answer still comes first.
  const real = mode._testRange;
  const strict = { _testRange: () => false };
  globalThis.CONFIG.Canvas.detectionModes.lightPerception = strict;
  Sight.patchDetection();
  assert.equal(strict._testRange(source, { range: 10 }, other("Near"), { point: { x: 1100, y: 1000 } }), false);
  globalThis.CONFIG.Canvas.detectionModes.lightPerception = mode;
  assert.equal(mode._testRange, real);

  // The scope up: past the naked eye, down a narrow cone, and the token's own senses aren't shortened.
  const info = ui.notifications.info;
  ui.notifications.info = () => {};
  assert.equal(await Scope.toggle(actor, "zoom:sr", { token: doc }), true);
  assert.equal(Sight.rangeOf(doc), 800, "they make people out as far as the scope sees");
  assert.equal(doc.sight.angle, 20, "down a narrow cone");
  assert.equal(sees(other("Far"), 4000, 1000), true, "60 m off, through the scope");
  const tok = { document: doc, center: { x: 1000, y: 1000 }, w: 100, h: 100, isOwner: true };
  const scoped = Sight.shapeFor(tok);
  assert.deepEqual([scoped.kind, scoped.r], ["cone", 40000], "800 m on 2 m squares");
  assert.equal(D.inClear(scoped, { x: 20000, y: 1000 }), true);
  assert.equal(D.inClear(scoped, { x: 1000, y: 5000 }), false);
  // Down again: the naked eye, the token's own cone.
  assert.equal(await Scope.toggle(actor, "zoom:sr", { token: doc }), false);
  assert.deepEqual([Sight.rangeOf(doc), doc.sight.angle, doc.detectionModes], [50, 160, []]);
  const plain = Sight.shapeFor(tok);
  assert.deepEqual([plain.kind, plain.r], ["cone", 2500], "50 m, in the token's own 160°");
  // Binoculars magnify the naked eye's range.
  assert.equal(scopedRangeOf({ base: 50, scope: { factor: 3 } }), 150);
  // A crate has no eyes: no haze to draw. Nor has anyone with the feature off.
  assert.equal(Sight.shapeFor({ document: crate, center: { x: 0, y: 0 } }), null);
  await Settings.set("sightRange", false);
  assert.equal(Sight.shapeFor(tok), null);
  assert.equal(sees(other("Far"), 4000, 1000), true, "off: everyone shows");
  await Settings.set("sightRange", true);
  // The status says what it found.
  const st = Sight.status();
  assert.deepEqual([st.on, st.nakedEye, typeof st.haze, st.drawn, st.detectionPatched], [true, 50, "boolean", false, true]);
  // The tidy-up the first scene asked for is asked for again once the world is up.
  let swept = 0;
  Sight._sweep = () => swept++;
  Sight.ready();
  assert.equal(swept, 1);

  // A token the old way changed (light perception held to 50, what it had kept in a flag) is put back, whatever the setting.
  const old = mkDoc("Old", actor);
  old.detectionModes = [{ id: "basicSight", enabled: true, range: 10 }, { id: "lightPerception", enabled: true, range: 50 }];
  old._source.detectionModes = old.detectionModes;
  old.flags[M8] = { [BASE_FLAG]: { range: 50, was: { id: "lightPerception", enabled: true, range: null } } };
  const none = mkDoc("OldNone", actor);
  none.detectionModes = [{ id: "lightPerception", enabled: true, range: 50 }];
  none._source.detectionModes = none.detectionModes;
  none.flags[M8] = { [BASE_FLAG]: { range: 50, was: null } };
  assert.equal(await Sight.sweep({ tokens: [old, none, doc] }), 2);
  assert.deepEqual(old.detectionModes, [{ id: "basicSight", enabled: true, range: 10 }, { id: "lightPerception", enabled: true, range: null }]);
  assert.deepEqual([none.detectionModes, none.flags[M8][BASE_FLAG], old.flags[M8][BASE_FLAG]], [[], undefined, undefined]);
  assert.equal(await Sight.sweep({ tokens: [old, none, doc] }), 0, "once");
  globalThis.canvas = savedCanvas;
  globalThis.CONFIG = savedConfig;
  ui.notifications.info = info;
  game.user.isGM = gm;
  await Settings.set("scopeAngle", 0);
});

test("the haze is drawn big enough to hold the clear part, so the hole always cuts", async () => {
  const { hazeBox } = await import("../scripts/senses/sight-data.js");
  // The Badlands range: 2304 px wide, a token in the middle of the road near the bottom, 50 m = 1600 px.
  const shape = { kind: "circle", x: 1152, y: 24000, r: 1600 };
  const box = hazeBox(shape, { width: 2304, height: 24576 });
  const inside = (px, py) => px > box.x && px < box.x + box.width && py > box.y && py < box.y + box.height;
  for (const [dx, dy] of [[-1600, 0], [1600, 0], [0, 1600], [0, -1600]]) assert.ok(inside(shape.x + dx, shape.y + dy), `the circle's edge at ${dx},${dy} is inside the haze`);
  assert.ok(box.x < 0 && box.x + box.width > 2304 && box.y + box.height > 24576, "grown past the map's sides and bottom");
  assert.equal(box.y, 0, "and not where there's room already");
  // A token in the middle of a big map: just the canvas.
  assert.deepEqual(hazeBox({ x: 5000, y: 5000, r: 1600 }, { width: 10000, height: 10000 }), { x: 0, y: 0, width: 10000, height: 10000 });
});

test("a token still carrying the old 50 m limit: every client reads past it until a GM's client takes it off", async () => {
  const { Sight, BASE_FLAG, staleLimit } = await import("../scripts/senses/sight.js");
  const M9 = "cpr-neon-combat-manager";
  const held = (was, range = 50, extra = {}) => ({ flags: { [M9]: { [BASE_FLAG]: { range: 50, was }, ...extra } }, detectionModes: [{ id: "lightPerception", enabled: true, range }] });
  assert.deepEqual(staleLimit(held(null)), { enabled: true, range: null }, "it had no limit before");
  assert.deepEqual(staleLimit(held({ id: "lightPerception", enabled: true, range: 120 })), { enabled: true, range: 120 }, "its own limit before");
  assert.deepEqual(staleLimit(held({ id: "lightPerception", enabled: false, range: null })), { enabled: false, range: null });
  assert.equal(staleLimit(held(null, null)), null, "already put back");
  assert.equal(staleLimit(held(null, 50, { scope: { range: 800 } })), null, "a scope up: left alone until it's down");
  assert.equal(staleLimit({ flags: {}, detectionModes: [{ id: "lightPerception", enabled: true, range: 50 }] }), null, "a limit someone set by hand is theirs");

  // Foundry's own reading of a token's light perception is wrapped.
  class FakeToken {
    constructor(document) { this.document = document; }
    getLightRadius(m) { return Number.isFinite(m) ? m * 32 : Infinity; }
    get lightPerceptionRange() { return this.getLightRadius(this.document.detectionModes[0].range ?? Infinity); }
  }
  const savedConfig = globalThis.CONFIG;
  globalThis.CONFIG = { ...(savedConfig ?? {}), Token: { objectClass: FakeToken } };
  assert.equal(new FakeToken(held(null)).lightPerceptionRange, 1600, "before: the map stops at 50 m");
  assert.equal(Sight.patchLightRange(), true);
  assert.equal(Sight.patchLightRange(), true, "once");
  assert.equal(new FakeToken(held(null)).lightPerceptionRange, Infinity, "after: the old limit is read past");
  assert.equal(new FakeToken(held({ id: "lightPerception", enabled: true, range: 120 })).lightPerceptionRange, 3840);
  assert.equal(new FakeToken(held({ id: "lightPerception", enabled: false, range: null })).lightPerceptionRange, 0);
  assert.equal(new FakeToken({ flags: {}, detectionModes: [{ id: "lightPerception", enabled: true, range: 50 }] }).lightPerceptionRange, 1600, "anyone else's limit stands");
  globalThis.CONFIG = savedConfig;

  // Any GM's client takes it off, not only the one Foundry calls active.
  const doc = { ...held(null), _source: { detectionModes: [{ id: "lightPerception", enabled: true, range: 50 }] }, async update(u) { this.detectionModes = u.detectionModes; delete this.flags[M9][BASE_FLAG]; } };
  const gm = game.user.isGM;
  game.user.isGM = false;
  assert.equal(await Sight.sweep({ tokens: [doc] }), 0, "a player can't");
  game.user.isGM = true;
  assert.equal(await Sight.sweep({ tokens: [doc] }), 1);
  assert.deepEqual(doc.detectionModes, []);
  game.user.isGM = gm;
});

test("the clear part is cut out as one outline: a ring, or a cone joined to the circle round the viewer's feet", async () => {
  const D = await import("../scripts/senses/sight-data.js");
  const pairs = (flat) => flat.reduce((out, v, i) => (i % 2 ? (out.at(-1).push(v), out) : (out.push([v]), out)), []);
  const ring = pairs(D.clearOutline({ kind: "circle", x: 100, y: 100, r: 50 }));
  assert.ok(ring.length >= 60 && ring.every(([x, y]) => Math.abs(Math.hypot(x - 100, y - 100) - 50) < 1e-6));
  // A scope's cone, 20 degrees wide, 800 m long, with the 90 px round their feet.
  const cone = D.clearShape({ center: { x: 1000, y: 1000 }, range: 25600, angle: 20, rotation: 180, near: 90 });
  const out = pairs(D.clearOutline(cone));
  const dist = out.map(([x, y]) => Math.hypot(x - 1000, y - 1000));
  assert.ok(dist.every((d) => Math.abs(d - 25600) < 1e-3 || Math.abs(d - 90) < 1e-6), "every point is on the far arc or the near circle");
  assert.ok(dist.filter((d) => d > 1000).length >= 3 && dist.filter((d) => d < 100).length >= 30);
  // No point is repeated back to back, and what's inside the outline is what inClear says is clear.
  const inside = (p) => { let c = false; for (let i = 0, j = out.length - 1; i < out.length; j = i++) { const [xi, yi] = out[i], [xj, yj] = out[j]; if ((yi > p.y) !== (yj > p.y) && p.x < ((xj - xi) * (p.y - yi)) / (yj - yi) + xi) c = !c; } return c; };
  for (const p of [{ x: 1000, y: 100 }, { x: 1000, y: -20000 }, { x: 1000, y: 1050 }, { x: 1060, y: 1000 }, { x: 3000, y: 1000 }, { x: 1000, y: 3000 }, { x: 2500, y: -3000 }]) {
    assert.equal(inside(p), D.inClear(cone, p), JSON.stringify(p));
  }
  // No feet circle: a plain wedge from where they stand.
  const wedge = pairs(D.clearOutline({ ...cone, near: 0 }));
  assert.deepEqual(wedge.at(-1), [1000, 1000]);
});

test("the HUD draws again when what's around the character changes: security devices, units, hacks, their ride", async () => {
  const M = "cpr-neon-combat-manager";
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const vee = solo();
  const other = makeActor({ name: "Runner" });
  const drone = makeActor({ name: "Drone" });
  const car = makeActor({ name: "Quadra" });
  car.flags["cpr-neon-vehicles"] = { vehicle: { v: 1, kind: "land", seats: [{ id: "wheel", name: "Wheel", kind: "driver", places: 1, drives: true, crew: [vee.uuid] }] } };
  const scene = { id: "lab", tokens: [], tiles: [] };
  const token = (id, actor, flags = {}) => {
    const doc = { id, parent: scene, actor, flags: { [M]: flags }, x: 0, y: 0 };
    scene.tokens.push(doc);
    return doc;
  };
  const mine = token("mine", vee);
  const unit = token("unit", drone, { securityNode: { node: 10, controllers: [] } });
  const guard = token("guard", other);
  const camera = { id: "cam", parent: scene, hidden: false, flags: { [M]: { security: { kind: "camera" } } } };
  const crate = { id: "crate", parent: scene, hidden: false, flags: {} };
  const keys = game.keybindings;
  const render = Hud.render;
  let drawn = 0;
  game.keybindings = { register() {} };
  Hud.render = () => { drawn += 1; };
  /** How many times it draws for what fn sets off. */
  const draws = async (fn) => {
    await wait(70);
    drawn = 0;
    fn();
    await wait(90);
    return drawn;
  };
  const fires = (...args) => draws(() => Hooks.callAll(...args));
  try {
    Hud.init();
    Hud.current = { actor: vee, token: { id: "mine", document: mine } };
    // Security devices: found, taken, no longer one, placed, gone. A burst draws once.
    assert.equal(await fires("updateTile", camera, { hidden: false }), 1, "a search finds it");
    assert.equal(await fires("updateTile", camera, { flags: { [M]: { security: { controllers: [vee.id] } } } }), 1, "its node is taken");
    assert.equal(await fires("updateTile", crate, { flags: { [M]: { "-=security": null } } }), 1, "no device any more");
    assert.equal(await fires("createTile", camera, {}), 1);
    assert.equal(await fires("deleteTile", camera, {}), 1);
    assert.equal(await draws(() => { for (let i = 0; i < 5; i++) Hooks.callAll("updateTile", camera, { hidden: false }); }), 1, "debounced");
    assert.equal(await fires("updateTile", camera, { rotation: 20 }), 0, "a camera turning");
    assert.equal(await fires("updateTile", crate, { hidden: false }), 0, "an ordinary tile");
    assert.equal(await fires("updateTile", { ...camera, parent: { id: "elsewhere" } }, { hidden: false }), 0, "another scene");
    // Units on a node, and who's moved.
    assert.equal(await fires("updateToken", unit, { flags: { [M]: { securityPilot: { actor: vee.id } } } }), 1);
    assert.equal(await fires("updateToken", unit, { x: 200 }), 1);
    assert.equal(await fires("updateToken", mine, { x: 200 }), 1);
    let arrive;
    mine.object = { movementAnimationPromise: new Promise((r) => { arrive = r; }) };
    assert.equal(await fires("updateToken", mine, { x: 400 }), 0, "still walking");
    assert.equal(await draws(() => arrive()), 1, "there");
    assert.equal(await fires("updateToken", guard, { x: 200 }), 0, "someone else's walk");
    assert.equal(await fires("deleteToken", unit, {}), 1);
    assert.equal(await fires("updateActor", drone, { system: { derivedStats: { hp: { value: 0 } } } }), 1, "a unit's HP");
    assert.equal(await fires("updateActor", other, { system: { derivedStats: { hp: { value: 9 } } } }), 0);
    // Someone in their Neuroport: the link is on the Netrunner.
    assert.equal(await fires("updateActor", other, { flags: { [M]: { hack: { links: { mine: { aware: true } } } } } }), 1);
    // The vehicle they're aboard.
    assert.equal(await fires("updateActor", car, { flags: { [M]: { nosUsed: 1 } } }), 1);
    assert.equal(await fires("createActiveEffect", { documentName: "ActiveEffect", parent: car }), 1);
    // Nobody shown, nothing to draw.
    Hud.current = null;
    assert.equal(await fires("updateTile", camera, { hidden: false }), 0);
  } finally {
    Hud.render = render;
    Hud.current = null;
    game.keybindings = keys;
  }
});
