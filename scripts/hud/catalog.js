import { MODULE_ID, LANG } from "../constants.js";
import { ranThisTurn, RUN_FLAG } from "../ruler/ruler-core.js";
import { Scope } from "../arsenal/scope.js";
import { Senses } from "../senses/senses.js";
import { CPR } from "../cpr.js";
import { Registry } from "../conditions/registry.js";
import { Conditions } from "../conditions/engine.js";
import { Phone } from "../comms/phone.js";
import { Hub } from "../hub/hub.js";
import { Rebuilds, traitsOf } from "../arsenal/rebuilds.js";
import { flavorOf } from "../arsenal/kinds.js";
import { Xray } from "../arsenal/xray.js";
import { Cloak } from "../senses/cloak.js";
import { Far } from "../senses/far.js";
import { Hold } from "../combat/hold.js";
import { Stairs } from "../senses/stairs.js";
import { Climb } from "../senses/climb.js";
import { Security } from "../security/security.js";
import { singleShots } from "../arsenal/specials.js";
import { Iconics } from "../arsenal/iconics.js";
import { Attachments } from "../arsenal/attachments.js";
import { Switches } from "../neonfx/switches.js";
import { Gear } from "../neonfx/gear.js";
import { Hands } from "./hands.js";
import { EncounterMode } from "../combat/mode.js";
import { Hack } from "../hack/hack.js";
import { Chase } from "../chase/chase.js";
import { Rides } from "../chase/rides.js";
import { L, slug } from "../util.js";

const { getProperty } = foundry.utils;

export const STATS = ["ref", "dex", "body", "will", "cool", "int", "tech", "emp", "move", "luck"];
export const INTERFACE = ["scanner", "backdoor", "cloak", "control", "eyedee", "pathfinder", "slide", "virus", "zap"];
/** Condition categories a player toggles from the HUD. */
const STATUS_CATS = ["combat", "situation", "hazard", "visibility"];

/** CPR's own word for something, or ours when it has none (or isn't loaded). */
const cpr = (key, fallback) => {
  const s = game.i18n.localize(key);
  return s && s !== key ? s : fallback;
};

/** The combatant for an actor (its token's, when there's one) in the current combat. */
export function combatantOf(actor, token = null, combat = game.combat) {
  if (!combat || !actor) return null;
  const list = [...(combat.combatants ?? [])];
  return (token && list.find((c) => c.tokenId === token.id)) ?? list.find((c) => c.actorId === actor.id || c.actor?.id === actor.id) ?? null;
}

/** Macros the user can run, as HUD entries: keyed by name (layouts carry over), run by id. */
export function macrosFor(user = game.user) {
  const list = [...(game.macros ?? [])].filter((m) => m && (m.canExecute ?? m.testUserPermission?.(user, "LIMITED")));
  return list.sort((a, b) => a.name.localeCompare(b.name)).map((m) => ({ key: `macro:${slug(m.name)}`, run: `macro:${m.id}`, label: m.name, img: m.img }));
}

/** Neon Hub's popup weapon mounts (api.items.popupMounts), when it's there. */
const popupApi = () => {
  const mod = game.modules?.get?.("cpr-neon-hub");
  return mod?.active === false ? null : mod?.api?.items?.popupMounts ?? null;
};

/**
 * The popup mount a weapon is built into (Neon Hub links the two by flags: Cyberpunk RED installs no
 * weapon in chrome), or null: the mount has to be installed, and to hold this weapon.
 */
export function popupMountOf(weapon, actor = weapon?.actor ?? weapon?.parent) {
  if (weapon?.type !== "weapon") return null;
  const id = weapon.flags?.["cpr-neon-hub"]?.popupOf;
  if (!id) return null;
  const api = popupApi();
  if (typeof api?.of === "function") return api.of(weapon) ?? null;
  const mount = actor?.items?.get?.(id) ?? null;
  return mount?.type === "cyberware" && mount.system?.isInstalled !== false && mount.flags?.["cpr-neon-hub"]?.popup === weapon.id ? mount : null;
}

/**
 * Equipped weapons, cyberweapons that are installed, and weapon upgrades, as CPR's Fight tab lists them;
 * and a weapon stowed in a popup mount, which is on its bearer and free to draw.
 */
export function weaponsOf(actor) {
  const stowed = (list) => [...list, ...[...(actor.items ?? [])].filter((i) => i.type === "weapon" && i.system?.equipped === "carried" && !list.includes(i) && popupMountOf(i, actor))];
  try {
    const list = actor.system?.weapons?.getWeapons?.("equipped");
    if (Array.isArray(list)) return stowed(list);
  } catch {
    /* an older system: read the items */
  }
  const held = (i) => (i.type === "weapon" && i.system?.equipped === "equipped")
    || (i.type === "cyberware" && i.system?.isWeapon && (i.system?.isInstalled || i.system?.isInstalledInActor));
  // And an attachment set up as a second weapon (an underbarrel), on a weapon that's in hand.
  const under = (i) => i.type === "itemUpgrade" && i.system?.modifiers?.secondaryWeapon?.configured
    && (actor.items ?? []).some((h) => held(h) && (h.system?.installedItems?.list ?? []).includes(i.id));
  return stowed((actor.items ?? []).filter((i) => held(i) || under(i)));
}

/** Neon Hub's guns that come apart (api.items.modular), when it's there. */
const modularApi = () => game.modules?.get?.("cpr-neon-hub")?.api?.items?.modular ?? null;

/**
 * Every action an actor has, by source. An entry is { key, label, img?, icon?, sub?, on?, alert?,
 * off?, buttons? }; a weapon has buttons (Attack, Aimed, Autofire, Suppressive, Damage, Reload),
 * each with its own key, Change Ammo with Reload. The Weapons group ends with Bare Hands (until Unarmed is
 * equipped) and Equip / Change Weapon (scripts/hud/hands.js). Keys that run something carry the item's id ("atk:<id>"); the entry's
 * key, which a layout picks, carries its name ("weapon:<name>").
 * @param {Actor} actor
 * @param {object} [ctx] - { token, combat }
 */
export function catalog(actor, { token = null, combat = game.combat } = {}) {
  const out = Object.fromEntries(["turn", "weapons", "skills", "role", "net", "chrome", "status", "utility", "macros", "stats", "gear"].map((s) => [s, []]));
  if (!actor) return out;
  const items = [...(actor.items ?? [])];
  const scopes = Scope.on ? Scope.sources(actor) : [];

  // Turn: Initiative, End Turn, Death Save, Facedown.
  const cb = combatantOf(actor, token, combat);
  const myTurn = !!combat?.started && !!cb && combat.combatant?.id === cb.id;
  const mortal = CPR.woundState(actor) === "mortallyWounded";
  out.turn.push(
    { key: "turn:initiative", label: L(`${LANG}.Hud.Initiative`), icon: "fa-solid fa-bolt", sub: Number.isFinite(cb?.initiative) ? String(cb.initiative) : "", off: !combat },
    // A Run: the Action spent on a second Move Action (the movement ruler's yellow band opens).
    { key: "turn:run", label: L(`${LANG}.Hud.Run`), icon: "fa-solid fa-person-running", off: !myTurn, on: myTurn && ranThisTurn(cb?.flags?.[MODULE_ID]?.[RUN_FLAG], combat?.round) },
    { key: "turn:endTurn", label: L(`${LANG}.Hud.EndTurn`), icon: "fa-solid fa-forward-step", off: !myTurn, alert: myTurn },
    { key: "turn:deathSave", label: L(`${LANG}.Hud.DeathSave`), icon: "fa-solid fa-skull", sub: mortal ? `+${CPR.deathSave(actor).penalty}` : "", alert: mortal },
    { key: "turn:facedown", label: L(`${LANG}.Hud.Facedown`), icon: "fa-solid fa-face-angry" }
  );
  // In a stealth segment, the Stealth roll sits with the Turn (it's what each Turn is for).
  const stealth = combat?.started && EncounterMode.isStealth(combat) ? items.find((i) => i.type === "skill" && slug(i.name) === "stealth") : null;
  if (stealth) {
    const base = CPR.stat(actor, stealth.system?.stat) + (Number(stealth.system?.level) || 0);
    out.turn.splice(3, 0, { key: "turn:stealth", run: `sk:${stealth.id}`, label: stealth.name, sub: `+${base}`, icon: "fa-solid fa-user-ninja", alert: myTurn });
  }

  // Standing on stairs, a ladder or a door: take it. Climbing, and Death From Above from a height.
  out.turn.push(...Stairs.entries(actor, token));
  out.turn.push(...Climb.entries(actor, token));
  // In a chase: Positioning and Maneuvers at the wheel, a hand for the driver from the other seats.
  out.turn.push(...Chase.entries(actor));
  // Aboard a vehicle, chase or not: a gun on your seat, and at the wheel the NOS, ramming, spike strips and the locks.
  out.turn.push(...Rides.entries(actor));

  // A gun in pieces isn't in anyone's hands: putting it together is offered on its own.
  for (const w of items.filter((i) => i.type === "weapon" && i.system?.equipped !== "equipped")) {
    const st = modularApi()?.state?.(w);
    if (st) out.weapons.push({ key: `modular:${slug(w.name)}`, run: `modular:${w.id}`, label: w.name, img: w.img, sub: L(`${LANG}.Hud.Modular.${st.apart ? "Apart" : "Together"}`), icon: st.icon, alert: st.apart });
  }

  // Weapons.
  for (const w of weaponsOf(actor)) {
    const s = w.system ?? {};
    const ranged = !!s.isRanged;
    const mode = getProperty(actor, `flags.cyberpunk-red-core.firetype-${w.id}`) ?? "";
    // The weapon's own rules (its card): fire modes it doesn't have, a two-handed grip that changes it.
    // And what's fitted to it adds (an attachment that needs two hands brings the switch too).
    const own = Attachments.specials(w, actor);
    const single = singleShots(own, Rebuilds.isCharged(actor, w));
    const buttons = single ? [{ key: `atk:${w.id}`, label: L(`${LANG}.Hud.Attack`), icon: "fa-solid fa-crosshairs", on: !mode }] : [];
    if (single && !own?.noAimed) buttons.push({ key: `aim:${w.id}`, label: L(`${LANG}.Hud.Aimed`), icon: "fa-solid fa-bullseye", on: mode === "aimed" });
    if (Number(s.fireModes?.autoFire) > 0 && !own?.noAutofire) buttons.push({ key: `auto:${w.id}`, label: L(`${LANG}.Hud.Autofire`), icon: "fa-solid fa-burst", on: mode === "autofire" });
    if (s.fireModes?.suppressiveFire) buttons.push({ key: `supp:${w.id}`, label: L(`${LANG}.Hud.Suppressive`), icon: "fa-solid fa-wind", on: mode === "suppressive" });
    if (mode !== "suppressive") buttons.push({ key: `dmg:${w.id}`, label: L(`${LANG}.Hud.Damage`), icon: "fa-solid fa-droplet" });
    if (ranged) {
      buttons.push({ key: `rld:${w.id}`, label: L(`${LANG}.Hud.Reload`), icon: "fa-solid fa-rotate" });
      // the sheet's Change Ammo: unload, or load another kind
      buttons.push({ key: `ammo:${w.id}`, label: L(`${LANG}.Hud.ChangeAmmo`), icon: "fa-solid fa-arrow-right-arrow-left" });
    }
    // Neon Arsenal's switches: a Power gun's ricochet, a Tech gun's charge.
    const upgrades = Rebuilds.upgradesOf(w, actor);
    const traits = traitsOf(ranged ? flavorOf(w, upgrades) : null, upgrades);
    // A magazine of several kinds of ammo: the kind the next shot fires (each press, the next one carried).
    if (own?.mixed) buttons.push({ key: `rnd:${w.id}`, label: L(`${LANG}.Arsenal.Mixed.Button`), icon: "fa-solid fa-shuffle", sub: Iconics.chambered(actor, w)?.name ?? "", on: !!Rebuilds.state(actor, w).round });
    if (own?.twoHanded || own?.twoHandSwitch) buttons.push({ key: `2h:${w.id}`, label: L(`${LANG}.Arsenal.TwoHands`), icon: "fa-solid fa-hands", on: !!Rebuilds.state(actor, w).twoHands });
    buttons.push(...Rebuilds.buttons(actor, w, traits).filter((b) => !(own?.noRicochet && b.key.startsWith("rico:"))));
    // The switches its attachments bring: a Bipod deployed, a stock folded, a lever cocked.
    buttons.push(...Attachments.buttons(w, actor, own));
    // A Tech gun's scope: target whoever it shows behind thin cover (each press, the next one).
    if (traits.active.includes("charge") && Xray.on) {
      const seen = Xray.drawn.size;
      buttons.push({ key: `scope:${w.id}`, label: L(`${LANG}.Arsenal.ScopeTarget`), icon: "fa-solid fa-binoculars", sub: seen ? String(seen) : "", off: !seen });
    }
    // A scope on the gun: look through it (the token sees as far as the scope does).
    const zoom = Scope.on && ranged ? Scope.buttonFor(actor, w, token, scopes) : null;
    if (zoom) buttons.push(zoom);
    // A gun that comes apart (Neon Hub's Militech Stalker): break it down from here.
    const modular = modularApi()?.state?.(w);
    if (modular) buttons.push({ key: `modular:${w.id}`, label: modular.label, icon: modular.icon });
    const mag = s.magazine;
    const count = ranged && mag ? `${Number(mag.value) || 0}/${Number(mag.max) || 0}` : (s.damage ? String(s.damage) : "");
    // Built into a popup mount: tagged, drawn or stowed (drawing and stowing it are free).
    const popup = popupMountOf(w, actor);
    out.weapons.push({
      key: `weapon:${slug(w.name)}`, label: w.name, img: w.img,
      sub: popup ? [L(`${LANG}.Hud.Popup`), count].filter(Boolean).join(" · ") : count,
      ...(popup ? { tag: "popup", popup: { mount: popup.name, stowed: s.equipped !== "equipped" } } : {}),
      alert: ranged && mag && Number(mag.max) > 0 && !Number(mag.value), buttons
    });
  }

  // Bare Hands: a Brawling attack with Cyberpunk RED's Unarmed weapon, equipped (and made) on use.
  if (Hands.unarmedOf(actor)?.system?.equipped !== "equipped") {
    const brawl = items.find((i) => i.type === "skill" && slug(i.name) === "brawling");
    const base = brawl ? CPR.stat(actor, brawl.system?.stat || "dex") + (Number(brawl.system?.level) || 0) : null;
    out.weapons.push({ key: "hands:bare", run: "brawl:attack", label: L(`${LANG}.Hud.BareHands`), icon: "fa-solid fa-hand-back-fist", sub: base === null ? "" : `+${base}` });
  }

  // Eyes that magnify (TeleOptics, in the head or in what's worn) and binoculars.
  if (Scope.on) out.weapons.push(...Scope.entries(actor, token, scopes));
  // Ways of seeing (Low Light, Infrared, UV) and a torch.
  out.weapons.push(...Senses.entries(actor, token));
  // Linked areas: look across to the far one (a scope that reaches the linked distance).
  out.weapons.push(...Far.entries(actor, token));
  // Grab, Human Shield, let go.
  out.weapons.push(...Hold.entries(actor, token));
  // The GM, with a cloaked token in hand: a secret Perception for everyone looking its way.
  if (game.user?.isGM && Cloak.mode !== "off" && Cloak.cloaked(actor)) out.weapons.push({ key: "sense:cloak", label: L(`${LANG}.Cloak.Ask`), icon: "fa-solid fa-user-secret" });
  // Who that way of seeing shows out in the dark: target them one after another (or click an outline).
  if (Senses.vision(token?.document ?? token) && Xray.drawn.size) out.weapons.push({ key: "sense:target", label: L(`${LANG}.Senses.Target`), sub: String(Xray.drawn.size), icon: "fa-solid fa-crosshairs" });

  // Equip / Change Weapon: the hands, what's in them, and the Carried weapons to put in them.
  const hands = Hands.state(actor);
  out.weapons.push({ key: "hands:equip", run: "hands:open", label: L(`${LANG}.Hud.Equip`), icon: "fa-solid fa-hand-fist", sub: L(`${LANG}.Hud.HandsFree`, { free: hands.free, total: hands.total }), alert: !hands.held.length && !!hands.carried.length });

  // Skills: STAT + level, as the sheet shows them.
  for (const sk of items.filter((i) => i.type === "skill").sort((a, b) => a.name.localeCompare(b.name))) {
    const base = CPR.stat(actor, sk.system?.stat) + (Number(sk.system?.level) || 0);
    out.skills.push({ key: `skill:${slug(sk.name)}`, run: `sk:${sk.id}`, label: sk.name, sub: `+${base}`, icon: "fa-solid fa-dice" });
  }

  // Role abilities that roll.
  for (const role of items.filter((i) => i.type === "role")) {
    const s = role.system ?? {};
    if (s.hasRoll && s.mainRoleAbility) {
      out.role.push({ key: `role:${slug(s.mainRoleAbility)}`, run: `ra:${role.id}:main:${s.mainRoleAbility}`, label: s.mainRoleAbility, sub: role.name, icon: "fa-solid fa-diamond" });
    }
    for (const a of s.abilities ?? []) {
      if (a?.hasRoll && a.name) out.role.push({ key: `role:${slug(a.name)}`, run: `ra:${role.id}:sub:${a.name}`, label: a.name, sub: role.name, icon: "fa-regular fa-gem" });
    }
  }

  // An earned Role (Neon Hub's Street Cred): a Ganger calls Backup; both open their Role Perks.
  const earned = CPR.earnedRole(actor);
  if (earned?.role === "ganger") out.role.push({ key: "role:backup", run: "earned:backup", label: game.i18n.localize("NEONCOMBAT.Earned.Backup"), sub: game.i18n.format("NEONCOMBAT.Earned.Sub", { role: "Ganger", rank: earned.rank, faction: earned.faction?.name ?? "" }), icon: "fa-solid fa-people-group" });
  if (earned) out.role.push({ key: "role:perks", run: "earned:perks", label: game.i18n.localize("NEONCOMBAT.Earned.Perks"), sub: game.i18n.format("NEONCOMBAT.Earned.Sub", { role: earned.role === "exec" ? "Exec" : "Ganger", rank: earned.rank, faction: earned.faction?.name ?? "" }), icon: "fa-solid fa-id-badge" });

  // Netrunning: the Interface abilities, with a cyberdeck to run them on.
  const deck = items.find((i) => i.type === "cyberdeck" && (i.system?.equipped === "equipped" || i.system?.isInstalled));
  if (deck) {
    for (const ab of INTERFACE) {
      out.net.push({ key: `net:${ab}`, run: `net:${deck.id}:${ab}`, label: cpr(`CPR.global.role.netrunner.interfaceAbility.${ab}`, ab[0].toUpperCase() + ab.slice(1)), icon: "fa-solid fa-network-wired" });
    }
  }

  // Quickhacking (2070 ch.10): Jack In, Breach, the quickhacks slotted in the deck, Jack Out; Eject for whoever's being hacked.
  out.net.push(...Hack.entries(actor, token));

  // Status: this module's conditions, on or off.
  for (const c of Registry.all().filter((x) => STATUS_CATS.includes(x.category) && !/^(tarot|stakes)/.test(x.id))) {
    out.status.push({ key: `cond:${c.id}`, label: c.name, img: c.img, on: Conditions.has(c.id, actor) });
  }

  // Chrome that switches on and off (a Sandevistan, Berserk, their Operating Systems, Tactile Boost, Optical Camo...).
  for (const sw of Switches.of(actor)) {
    out.chrome.push({ key: sw.key, run: `chrome:${sw.key.slice(7)}`, label: sw.label, img: sw.img, icon: sw.img ? undefined : "fa-solid fa-microchip", on: sw.on, alert: sw.on });
  }

  // What their chrome and armor upgrades let them do: a flash, a detox, Rocket Boosters, a shield thrown.
  out.chrome.push(...Gear.entries(actor, token));

  // Utility: this module's windows for this character.
  // Security systems: search for the hidden ones; work on, take or look through the ones in reach.
  out.utility.push(...Security.entries(actor, token));
  out.utility.push({ key: "util:stakes", label: L(`${LANG}.Stakes.Title`), icon: "fa-solid fa-dice-six" });
  if (Phone.on) out.utility.push({ key: "util:phone", label: L(`${LANG}.Holocall.Title`), icon: "fa-solid fa-phone-volume" });
  out.utility.push({ key: "util:biomon", label: L(`${LANG}.Biomon.Title`), icon: "fa-solid fa-heart-pulse" });
  if (Hub.playersMayOpen()) out.utility.push({ key: "util:map", label: L(`${LANG}.Hub.Title`), icon: "fa-solid fa-map-location-dot" });
  out.utility.push({ key: "util:sheet", label: L(`${LANG}.Hud.Sheet`), icon: "fa-solid fa-id-card" });

  // Macros: every macro the user can run (Neon At Home's windows, a GM's handouts...), by name.
  out.macros.push(...macrosFor());

  // STATs.
  for (const s of STATS) {
    if (getProperty(actor, `system.stats.${s}`) === undefined) continue;
    out.stats.push({ key: `stat:${s}`, label: cpr(`CPR.global.stats.${s}`, s.toUpperCase()), sub: String(CPR.stat(actor, s)), icon: "fa-solid fa-dice" });
  }

  // Gear: drugs to take.
  for (const d of items.filter((i) => i.type === "drug")) {
    out.gear.push({ key: `drug:${slug(d.name)}`, run: `drug:${d.id}`, label: d.name, img: d.img, sub: `×${Number(d.system?.amount) || 0}`, off: !Number(d.system?.amount) });
  }
  return out;
}
