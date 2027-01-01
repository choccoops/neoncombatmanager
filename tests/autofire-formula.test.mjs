/**
 * Autofire's damage under Cyberpunk RED 0.93.2 and 0.93.3. The system rolls 2d6 for it; 0.93.2 left the roll's
 * formula at the weapon's own damage (5d6), 0.93.3 writes 2d6 there too. What we make of it is the same on both.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { registerSettings, makeActor } from "./helpers/foundry.mjs";
import { asOf, damageRoll, showing } from "./helpers/cpr-rolls.mjs";

await registerSettings();
const { Arsenal } = await import("../scripts/arsenal/arsenal.js");
const { Rebuilds } = await import("../scripts/arsenal/rebuilds.js");

const SYS = "cyberpunk-red-core";
const AUTO = { isAutofire: true, autofireMultiplier: 3, autofireMultiplierMax: 4 };

/** A 5d6 assault rifle set to Autofire, with these fitted and this on its card. */
function rifle(fitted = [], description = "") {
  const upgrades = fitted.map((name, i) => ({ _id: `u${i}`, name, type: "itemUpgrade", system: {} }));
  const system = { isRanged: true, weaponType: "assaultRifle", weaponSkill: "Shoulder Arms", damage: "5d6", equipped: "equipped", dvTable: "DV Assault Rifle", fireModes: { autoFire: 4 }, magazine: { value: 25, max: 25 }, description: { value: description }, installedItems: { list: upgrades.map((u) => u._id) } };
  const actor = makeActor({ name: "V" }, [{ _id: "w1", name: "Ajax", type: "weapon", system }, ...upgrades]);
  actor.flags[SYS] = { "firetype-w1": "autofire" };
  const gun = actor.items.get("w1");
  for (const i of actor.items) i.actor ??= actor;
  return { actor, gun };
}

for (const version of ["0.93.2", "0.93.3"]) {
  test(`${version}: plain Autofire is 2d6 times the multiplier, and its formula says so`, () => asOf(version, async () => {
    const { gun } = rifle();
    const dmg = damageRoll("5d6", AUTO);
    assert.equal(dmg.formula, version === "0.93.2" ? "5d6dmg" : "2d6dmg", "as the system hands it over");
    await Arsenal.preRoll(gun, dmg);
    assert.equal(dmg.formula, "2d6dmg");
    await showing(dmg, [4, 3]);
    assert.equal(dmg.resultTotal, 21);
  }));

  test(`${version}: a Heavy Barrel makes one of Autofire's two d6 a d10, whatever the weapon's damage`, () => asOf(version, async () => {
    const { actor, gun } = rifle(["Heavy Barrel"]);
    await Arsenal.toggle(actor, gun, "switch", { id: "heavy" });
    const dmg = damageRoll("5d6", AUTO);
    await Arsenal.preRoll(gun, dmg);
    assert.equal(dmg.formula, "1d6dmg + 1d10");
    assert.equal(Arsenal.pending.tag.heavyBarrel, "1d6 + 1d10");
    await showing(dmg, [4, 9]);
    assert.equal(dmg.resultTotal, 39, "(4 + 9) x 3");
  }));

  test(`${version}: a Linked Attack's bonus goes on Autofire's 2d6`, () => asOf(version, async () => {
    const { actor, gun } = rifle();
    await Rebuilds.setState(actor, gun, { twin: { bonus: 2, names: ["Slaught"] } });
    const dmg = damageRoll("5d6", AUTO);
    await Arsenal.preRoll(gun, dmg);
    assert.equal(dmg.formula, "2d6dmg + 2");
    await showing(dmg, [4, 3]);
    assert.equal(dmg.resultTotal, 27, "(4 + 3 + 2) x 3");
  }));

  test(`${version}: a weapon whose 5s count as 6s changes the marker on Autofire's 2d6, not the dice`, () => asOf(version, async () => {
    const { gun } = rifle([], "<p>5s count as 6s for Critical Injuries.</p><p><strong>Class:</strong> x</p>");
    const dmg = damageRoll("5d6", AUTO);
    await Arsenal.preRoll(gun, dmg);
    assert.equal(dmg.formula, "2d6dmg2>=5");
    await showing(dmg, [5, 5]);
    assert.deepEqual([dmg.resultTotal, dmg.wasCritSuccess()], [30, true]);
  }));

  test(`${version}: the weapon's own damage still rolls on a Single Shot`, () => asOf(version, async () => {
    const { actor, gun } = rifle();
    actor.flags[SYS] = {};
    const dmg = damageRoll("5d6");
    await Arsenal.preRoll(gun, dmg);
    assert.equal(dmg.formula, "5d6dmg");
  }));
}
