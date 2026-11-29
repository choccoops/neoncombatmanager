/** Damage a trap, a turret or a fall rolls is applied for you, and its card shows every die. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { registerSettings, dice, makeActor } from "./helpers/foundry.mjs";

await registerSettings();
const { Conditions } = await import("../scripts/conditions/engine.js");

test("a rolled amount is said with its dice; a flat one as it is", async () => {
  dice.push(4, 2, 5);
  const rolled = await Conditions.roll("3d6", makeActor({ name: "Guard" }));
  assert.equal(rolled.total, 11);
  assert.equal(Conditions.shown("3d6", rolled), "3d6 (4, 2, 5)");
  assert.equal(Conditions.shown("4", { total: 4 }), "4");
  assert.equal(Conditions.shown("2d6", { roll: { dice: [{ results: [{ result: 6, active: true }, { result: 1, active: false }, { result: 3 }] }] } }), "2d6 (6, 3)", "a dropped die isn't counted");
});
