import { MODULE_ID, LANG } from "../constants.js";
import { Compat } from "../compat.js";
import { Settings } from "../settings.js";
import { L } from "../util.js";

export const DIWAKO_ID = "diwako-cpred-additions";
export const DFAL_ID = "df-active-lights";

/**
 * Diwako's Cyberpunk Red - Core Additions, whose features this module has as its own: while it's
 * still switched on, each one runs once (its or ours), the GM is told it can go, and the settings
 * the table had in it are carried over.
 */

/** Its settings that carry over: [its key, ours, how its value reads as ours]. */
const CARRY = {
  client: [
    ["showDVDisplay", "dvShow", Boolean],
    ["dvDisplayOnlyInCombat", "dvOnlyInCombat", Boolean],
    ["dvDisplayPosition", "dvPosition", (v) => (v === "left" ? "left" : "right")],
    ["showWeaponNamesInDvDisplay", "dvWeaponNames", Boolean]
  ],
  world: [
    ["poorWeaponCheck", "arsenalPoorCheck", Boolean],
    ["hit-animations", "arsenalMissMark", Boolean],
    ["hit-sounds", "arsenalHitSoundsOn", Boolean],
    ["configured-sounds", "arsenalHitSounds", (v) => (Array.isArray(v) ? v.map(String).filter(Boolean) : null)],
    ["hideCoverTokenOnPlace", "coverPlaceHidden", Boolean]
  ]
};

/** A stored setting's value: Foundry keeps JSON text, and hands some of it over parsed. */
export function storedValue(raw) {
  if (raw === null || raw === undefined) return undefined;
  if (typeof raw !== "string") return raw;
  try {
    return JSON.parse(raw);
  } catch {
    return raw;
  }
}

/** What another module's setting was last saved as, whether or not that module is running; undefined if it never was. Only ever read. */
export function storedSetting(moduleId, scope, key) {
  const id = `${moduleId}.${key}`;
  try {
    const store = game.settings.storage.get(scope);
    if (scope === "client") return storedValue(store?.getItem?.(id));
    return storedValue([...(store ?? [])].find((s) => s.key === id)?.value);
  } catch {
    return undefined;
  }
}

export const Diwako = {
  get active() {
    return !!game.modules.get(DIWAKO_ID)?.active;
  },

  /** One of its settings while it runs; `fallback` when it doesn't, or has no such setting. */
  setting(key, fallback) {
    try {
      return game.settings.get(DIWAKO_ID, key) ?? fallback;
    } catch {
      return fallback;
    }
  },

  /**
   * Does its version of a feature run here, so ours stands back? Its flashes need DF Active Lights
   * too; its DV display runs with our numbers in it (dv.js).
   */
  owns(feature) {
    if (!this.active) return false;
    switch (feature) {
      case "dv":
        return true;
      case "flashes":
        return !!game.modules.get(DFAL_ID)?.active && !!this.setting("dfAmbientLights-enable", true);
      case "poorCheck":
        return !!this.setting("poorWeaponCheck", true);
      case "hitSounds":
        return !!this.setting("hit-sounds", false);
      case "missMark":
        return !!this.setting("hit-animations", false);
      default:
        return false;
    }
  },

  /** What a setting of its was last saved as, whether or not it's running; undefined if it never was. */
  stored(scope, key) {
    return storedSetting(DIWAKO_ID, scope, key);
  },

  /** Carry its settings over, once a client and once a world (the GM). Reads its settings, writes only ours. Returns what changed. */
  async carryOver() {
    const done = [];
    for (const scope of ["client", "world"]) {
      const mark = scope === "client" ? "diwakoCarriedClient" : "diwakoCarried";
      if ((scope === "world" && !Compat.isActiveGM) || Settings.get(mark)) continue;
      for (const [theirs, ours, read] of CARRY[scope]) {
        const raw = this.stored(scope, theirs);
        const value = raw === undefined ? null : read(raw);
        if (value === null || JSON.stringify(value) === JSON.stringify(Settings.get(ours))) continue;
        await Settings.set(ours, value);
        done.push(ours);
      }
      await Settings.set(mark, true);
    }
    return done;
  },

  async ready() {
    let carried = [];
    try {
      carried = await this.carryOver();
    } catch (err) {
      console.error(`${MODULE_ID} | Diwako's settings`, err);
    }
    if (!Compat.isActiveGM) return carried;
    if (carried.length) ui.notifications.info(L(`${LANG}.Diwako.Carried`, { count: carried.length }));
    const extra = game.modules.get(DFAL_ID)?.active;
    if (this.active) ui.notifications.warn(L(`${LANG}.Diwako.TurnOff${extra ? "Both" : ""}`), { permanent: true });
    else if (extra) ui.notifications.info(L(`${LANG}.Diwako.TurnOffLights`));
    return carried;
  }
};
