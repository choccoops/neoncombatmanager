/**
 * The NewDash (2070 Core Rules ch.11, a house rule): the dash computer every 2070 vehicle has
 * unless its entry says it has none. The rules here are pure; scripts/chase/rides.js puts them on
 * the Action HUD and scripts/hack/hack.js in a Netrunner's way.
 *
 *   - Neural Control: a driver with a Neuroport drives through their Personal Link, hands free.
 *   - NetLink: the vehicle's own architecture, which is what a Netrunner jacks in to. While the
 *     driver is on the link, a Netrunner who isn't plugged into the vehicle goes through the
 *     driver's Neuroport first.
 *   - No NewDash: nothing to jack in to, no driving by Personal Link, and -2 to Drive Land Vehicle.
 */
import { MODULE_ID } from "../constants.js";
import { Vehicles } from "../vehicle-source.js";

const HUB = "cpr-neon-hub";

/** The driver's condition while they drive through their Personal Link. */
export const LINK_DRIVE = "personalLinkDrive";
/** The driver's condition at the wheel of a vehicle with no NewDash. */
export const NO_DASH = "noNewDash";
/** What driving without one costs, to Drive Land Vehicle. */
export const NO_DASH_PENALTY = -2;

const NO_DASH_TEXT = /\bno\s+new\s?dash\b/i;
/** Chrome that gives someone a Personal Link to drive through. */
const PORT = /\bneuroport\b|\bneural link\b|\binterface plugs?\b/i;

const strip = (html) => String(html ?? "").replace(/<[^>]+>/g, " ");

/**
 * Does a vehicle (its actor, or a vehicle item) have a NewDash? It does unless something says not:
 * a flag (this module's `newDash`, the GM's word either way; Neon Hub's `vehicle2070.newDash:
 * false` or `noNewDash: true`), else its entry's text ("No NewDash").
 */
export function hasNewDash(vehicle) {
  if (!vehicle) return false;
  const f = vehicle.flags ?? {};
  const mine = f[MODULE_ID]?.newDash;
  if (typeof mine === "boolean") return mine;
  const hub = f[HUB] ?? {};
  for (const src of [hub.vehicle2070, hub]) {
    if (typeof src?.newDash === "boolean") return src.newDash;
    if (src?.noNewDash === true) return false;
  }
  const sys = vehicle.system ?? {};
  const text = [sys.information?.description, sys.information?.notes, sys.description?.value, typeof sys.description === "string" ? sys.description : null].map(strip).join(" ");
  return !NO_DASH_TEXT.test(text);
}

/** Does someone have the chrome to drive by Personal Link: a Neuroport (or a Neural Link, or Interface Plugs), installed? */
/** Words a hand-made suit's name or notes use. */
const SUIT_TEXT = /\bacpa\b|\bpower(?:ed)?[ -]?armou?r\b|\bpowered suit\b|\bexo-?(?:suit|skeleton|frame)\b|\bbattle ?suit\b|\bbigsuit\b|\bmecha?\b/i;

/**
 * Is this ride a powered suit (an ACPA on the vehicle sheet)? In order:
 *  1. the GM's own word: flags.cpr-neon-combat-manager.suit (true or false);
 *  2. Neon Hub's marks: its suits carry `acpa2070`, its vehicles `vehicle2070` (never a suit);
 *  3. what Neon Vehicles has it down as: a suit;
 *  4. a hand-made one: a single seat with chrome the sheet has installed, or with a name or
 *     description that calls it a suit (ACPA, power armor, exo-suit, mech...); with more seats
 *     it takes both, the name and the chrome.
 * @param {object} vehicle - the actor
 */
export function isSuit(vehicle) {
  if (!vehicle) return false;
  const own = vehicle.flags?.[MODULE_ID]?.suit;
  if (typeof own === "boolean") return own;
  const hub = vehicle.flags?.[HUB] ?? {};
  if (hub.acpa2070) return true;
  if (hub.vehicle2070) return false;
  if (Vehicles.kind(vehicle) === "suit") return true;
  const seats = Vehicles.seats(vehicle).length;
  const chromed = [...(vehicle.items ?? [])].some((i) => i.type === "cyberware" && (i.system?.isInstalled || Vehicles.isFitted(i, vehicle, false)));
  const called = SUIT_TEXT.test(`${vehicle.name ?? ""} ${strip(vehicle.system?.information?.description)} ${strip(vehicle.system?.information?.notes)}`);
  return seats === 1 ? chromed || called : called && chromed;
}

export function hasNeuroport(items = []) {
  return [...(items ?? [])].some((i) => i?.type === "cyberware" && (i.installed ?? i.system?.isInstalled) !== false && PORT.test(i.name ?? ""));
}

/** Why a driver can't drive this vehicle by Personal Link: "noDash", "noPort", or null when they can. */
export function linkBlock({ dash = true, port = false } = {}) {
  if (!dash) return "noDash";
  return port ? null : "noPort";
}

/**
 * A Jack In to a vehicle, as its NewDash meets it: "noDash" (nothing to jack in to), "driver" (its
 * driver is on the Personal Link and the Netrunner isn't plugged into the vehicle: through the
 * driver's Neuroport first), or null when it goes ahead.
 * @param {object} o - dash: the vehicle has one; linked: its driver drives by Personal Link;
 *   plugged: the Netrunner is plugged into the vehicle; driverLink: the Netrunner's link to the
 *   driver's Neuroport ({ walls }), if they have one
 */
export function jackInBlock({ dash = true, linked = false, plugged = false, driverLink = null } = {}) {
  if (!dash) return "noDash";
  if (!linked || plugged) return null;
  return driverLink && !driverLink.vehicle && !(Number(driverLink.walls) > 0) ? null : "driver";
}

/** Rounds in an onboard weapon, as its magazine counts them: { value, max }, or null when it has none to count. */
export function rounds(weapon) {
  const mag = weapon?.system?.magazine;
  const max = Number(mag?.max);
  return Number.isFinite(max) && max > 0 ? { value: Math.max(0, Number(mag.value) || 0), max } : null;
}
