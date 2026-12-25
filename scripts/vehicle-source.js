import { LANG, MODULE_ID, NEON_HUB_ID } from "./constants.js";

/**
 * Where vehicles come from: the only file that knows. Everything else asks here, in the shapes of
 * the Neon Vehicles API (its docs/API.md), whichever of these a vehicle has:
 *
 *  - Neon Vehicles on: its public API, for reading and changing. It reads the older vehicle sheet's
 *    data too; while that module is still on, vehicles it hasn't converted are changed the old way.
 *  - Neon Vehicles off: the older sheet's flags, or a record Neon Vehicles left behind, read as plain
 *    properties (getFlag throws for a module that isn't on). Only a GM's client changes those.
 *  - Neither: no seats, no crew, no driver. Nothing here throws or warns for that.
 *
 * Who drives, everywhere: the first person in the first occupied seat that drives. With seats that
 * drive and no one in them, nobody does.
 */
export const VEHICLES_ID = "cpr-neon-vehicles";
const OLD_ID = "mmutons-cyberpunk-red-vas";
const RECORD = `flags.${VEHICLES_ID}.vehicle.seats`;
const POSITIONS = `flags.${OLD_ID}.positions`;
/** The Neon Vehicles hooks that say a vehicle isn't what it was. */
const HOOKS = ["crewChanged", "seatsChanged", "gunsChanged", "fittedChanged", "glassChanged", "converted"];

const CONTROL = { "pilot air vehicle": "air", "pilot sea vehicle": "sea", "drive land vehicle": "land" };
const DRIVES = /driver|pilot|cockpit|helm|rider/i;
const GUNS = /gunner|turret/i;

const list = (v) => (Array.isArray(v) ? v : v && typeof v === "object" ? Object.values(v) : []);
const active = (id) => globalThis.game?.modules?.get?.(id)?.active === true;
/** The Neon Vehicles API, or null when it isn't there to ask. */
const api = () => {
  const a = active(VEHICLES_ID) ? game.modules.get(VEHICLES_ID).api : null;
  return typeof a?.seats === "function" ? a : null;
};

const record = (actor) => actor?.flags?.[VEHICLES_ID]?.vehicle ?? null;
const positions = (actor) => actor?.flags?.[OLD_ID]?.positions;
const hasOld = (actor) => Array.isArray(positions(actor)) || String(actor?.flags?.core?.sheetClass ?? "").startsWith(`${OLD_ID}.`);
const hub = (actor) => actor?.flags?.[NEON_HUB_ID] ?? {};

/** What a change to this vehicle is written through: "api", "old" (the older sheet's flags), "record" (ours, with the module off), or null. */
function where(actor) {
  if (!actor) return null;
  const a = api();
  if (a) return a.isManaged(actor) ? "api" : hasOld(actor) ? "old" : null;
  if (hasOld(actor) && (active(OLD_ID) || !record(actor))) return "old";
  return record(actor) ? "record" : null;
}
/** Do this vehicle's items go by the older sheet's flags? */
const oldItems = (actor) => !record(actor) || where(actor) === "old";

const resolve = (uuid) => {
  try {
    const doc = fromUuidSync(uuid);
    return doc?.actor ?? doc ?? null;
  } catch {
    return null;
  }
};
/** Is this uuid, as a seat lists it, that person (an actor, or a uuid)? */
const isWho = (uuid, person) => uuid === person || (!!person?.uuid && uuid === person.uuid) || (typeof person !== "string" && !!person && resolve(uuid) === person);

/* ---------------------------------------- */
/*  Reading flags, with Neon Vehicles off   */
/* ---------------------------------------- */

const names = (skills) => (Array.isArray(skills) ? skills : String(skills ?? "").split(",")).map((s) => String(s).trim()).filter(Boolean);
const inOrder = (seats) => seats.map((p, i) => ({ p, i })).sort((a, b) => (Number(a.p.order) || 0) - (Number(b.p.order) || 0) || a.i - b.i).map((x) => x.p);

/** What's worked out about each seat, and nobody in two of them. */
function views(actor, seats) {
  const seen = new Set();
  return seats.map((s, index) => {
    const crew = s.crew.filter((u) => typeof u === "string" && u && !seen.has(u) && seen.add(u));
    const guns = [...(actor.items ?? [])].filter((i) => i.type === "weapon" && s.id && mountedSeat(i, actor) === s.id).map((i) => i.id);
    return { ...s, index, crew, free: Math.max(0, s.places - crew.length), over: crew.length > s.places, guns };
  });
}

function oldSeats(actor) {
  const raw = inOrder(list(positions(actor)).filter((p) => p && typeof p === "object"));
  const skills = raw.map((p) => names(p.skills));
  const hubRide = !!hub(actor).vehicle2070;
  const drives = raw.map((p, i) => !(hubRide && GUNS.test(p.name ?? "")) && (skills[i].some((s) => s.toLowerCase() in CONTROL) || DRIVES.test(p.name ?? "")));
  if (drives.length && !drives.includes(true)) drives[0] = true;
  return views(actor, raw.map((p, i) => {
    const max = Number(p.glassHpMax) || 0;
    return {
      id: p.id ?? null, name: String(p.name ?? ""), kind: "custom", places: Math.max(1, Math.trunc(Number(p.maxOccupants)) || 1),
      drives: drives[i], fires: !!p.canControlWeapons, movesToken: !!p.grantsTokenControl, skills: skills[i],
      glass: { fitted: !!p.bulletproofGlass, hp: Math.max(0, Number(p.glassHp ?? max) || 0), max }, crew: list(p.occupants)
    };
  }));
}

function recordSeats(actor) {
  // An unlinked token shows its world actor's record until it has one of its own; that crew isn't in it.
  const borrowed = actor.isToken === true && !actor.token?.delta?._source?.flags?.[VEHICLES_ID]?.vehicle;
  return views(actor, list(record(actor)?.seats).filter((s) => s && typeof s === "object").map((s) => ({
    id: s.id ?? null, name: String(s.name ?? ""), kind: s.kind ?? "custom", places: Math.max(1, Math.trunc(Number(s.places)) || 1),
    drives: !!s.drives, fires: !!s.fires, movesToken: !!s.movesToken, skills: names(s.skills),
    glass: { fitted: !!s.glass?.fitted, hp: Math.max(0, Number(s.glass?.hp) || 0), max: Number(s.glass?.max) || 0 }, crew: borrowed ? [] : list(s.crew)
  })));
}

/** What an older vehicle is, by what it says of itself; null when nothing does. */
function saidKind(actor) {
  if (hub(actor).acpa2070) return "suit";
  if (["land", "sea", "air"].includes(hub(actor).vehicle2070?.kind)) return hub(actor).vehicle2070.kind;
  if (actor.flags?.[MODULE_ID]?.suit === true) return "suit";
  const all = Vehicles.seats(actor).flatMap((s) => s.skills).join(" ").toLowerCase();
  if (/air vehicle/.test(all)) return "air";
  if (/sea vehicle/.test(all)) return "sea";
  if (/land vehicle/.test(all)) return "land";
  return /athletics/.test(all) ? "bike" : null;
}

const mountedSeat = (item, vehicle) => (oldItems(vehicle) ? item.flags?.[OLD_ID]?.mountedPosition : item.flags?.[VEHICLES_ID]?.seat) || null;

/* ---------------------------------------- */
/*  Changing flags                          */
/* ---------------------------------------- */

const no = (reason) => ({ ok: false, reason, message: game.i18n.localize(`${LANG}.VehicleSource.${reason}`) });

/** Rewrite the stored seats (GM): fn gets a copy of them and the name of their crew list. */
async function rewrite(actor, fn) {
  if (!game.user?.isGM) return no("gmOnly");
  const old = where(actor) === "old";
  const seats = foundry.utils.deepClone(list(old ? positions(actor) : record(actor)?.seats));
  fn(seats, old ? "occupants" : "crew", old);
  await actor.update({ [old ? POSITIONS : RECORD]: seats });
  return { ok: true };
}
const without = (person) => (seats, key) => {
  for (const s of seats) s[key] = list(s[key]).filter((u) => !isWho(u, person));
};

export const Vehicles = {
  /** Is Neon Vehicles on? */
  active: () => !!api(),

  /** A vehicle: seats on either sheet, or one of Neon Hub's 2070s vehicles and suits. Cyberpets and people aren't. */
  isVehicle(actor) {
    if (!actor) return false;
    return api()?.isVehicle(actor) || !!record(actor) || hasOld(actor) || !!hub(actor).vehicle2070 || !!hub(actor).acpa2070;
  },

  /** Its seats, in order (SeatView). */
  seats(actor) {
    if (!actor) return [];
    const a = api();
    if (a) return a.seats(actor) ?? [];
    const w = where(actor);
    return w === "old" ? oldSeats(actor) : w === "record" ? recordSeats(actor) : [];
  },

  /** Everyone aboard who can be found, by seat: [{ uuid, actor, name, seat, seatName, driver }]. */
  crew(actor) {
    const driver = this.driver(actor);
    const out = [];
    for (const s of this.seats(actor)) {
      for (const uuid of s.crew) {
        const who = resolve(uuid);
        if (who?.items && !out.some((p) => p.actor === who)) out.push({ uuid, actor: who, name: who.name ?? "", seat: s.id, seatName: s.name, driver: who === driver });
      }
    }
    return out;
  },

  /** Who's at the wheel: an actor, or null when it's empty (whoever else is aboard). */
  driver(actor) {
    if (!actor) return null;
    const a = api();
    if (a) return a.driver(actor) ?? null;
    const seats = this.seats(actor);
    const wheel = seats.some((s) => s.drives) ? seats.filter((s) => s.drives) : seats;
    const who = resolve(wheel.find((s) => s.crew.length)?.crew[0]);
    return who?.items ? who : null;
  },

  /** The seat someone (an actor, or their uuid) has in a vehicle, or null. */
  seatOf(actor, person) {
    return person ? this.seats(actor).find((s) => s.crew.some((u) => isWho(u, person))) ?? null : null;
  },

  /** The seats with room for someone, their own left out. */
  freeSeats(actor, person = null) {
    const own = this.seatOf(actor, person);
    return this.seats(actor).filter((s) => s.free > 0 && s.id !== own?.id);
  },

  /** What it is: "land", "sea", "air", "bike", "suit", "mount", "other"; null when nothing says. */
  kind(actor) {
    if (!actor) return null;
    if (!record(actor) || where(actor) === "old") return saidKind(actor);
    return api()?.kind(actor) ?? record(actor).kind ?? null;
  },

  /** The guns mounted on a seat (items). A suit's built-in weapons aren't among them. */
  guns(actor, seatId) {
    if (!actor || !seatId) return [];
    const a = api();
    if (a) return a.guns(actor, { seat: seatId }).filter((g) => !g.builtIn).map((g) => g.item);
    return [...(actor.items ?? [])].filter((i) => i.type === "weapon" && mountedSeat(i, actor) === seatId);
  },

  /**
   * Is an upgrade mounted, or a suit's chrome installed? `missing` is the answer when nothing says:
   * here a vehicle's upgrades count until someone takes them off. (The API's own list takes them as
   * off, so this is read from the item.)
   */
  isFitted(item, vehicle = item?.parent, missing = true) {
    const theirs = item?.flags?.[OLD_ID]?.[item.type === "cyberware" ? "installed" : "mounted"];
    const ours = item?.flags?.[VEHICLES_ID]?.fitted;
    return !!((oldItems(vehicle) ? theirs ?? ours : ours ?? theirs) ?? missing);
  },

  /** The upgrades mounted on a vehicle (items). */
  upgrades(actor) {
    return [...(actor?.items ?? [])].filter((i) => i.type === "itemUpgrade" && this.isFitted(i, actor));
  },

  /** The weapons built into a suit's installed cyberware (items). */
  builtIn(actor) {
    return [...(actor?.items ?? [])].filter((i) => i.type === "cyberware" && i.system?.isWeapon && (i.system.isInstalled || this.isFitted(i, actor, false)));
  },

  /** SDP ({ value, max }) and MOVE as Neon Vehicles gives them; null when it has nothing to say. */
  facts(actor) {
    const v = actor ? api()?.get(actor) : null;
    return v ? { sdp: v.sdp, move: v.move } : null;
  },

  /** Does an update to an actor touch vehicle data, in either place? */
  changed(changes) {
    return Object.keys(changes?.flags ?? {}).some((k) => [VEHICLES_ID, OLD_ID].includes(k.replace(/^-=/, "")));
  },

  /** Call fn(vehicle) once after its seats, crew, guns, fittings or glass changed, on every client. */
  onChange(fn) {
    const due = new Set();
    const note = (vehicle) => {
      if (!vehicle) return;
      // One change can be told twice: by Foundry, and by Neon Vehicles.
      if (!due.size) {
        queueMicrotask(() => {
          const all = [...due];
          due.clear();
          for (const v of all) fn(v);
        });
      }
      due.add(vehicle);
    };
    Hooks.on("updateActor", (actor, changes) => this.changed(changes) && note(actor));
    Hooks.on("updateItem", (item, changes) => this.changed(changes) && item.parent?.documentName === "Actor" && note(item.parent));
    // An unlinked token's own data.
    Hooks.on("updateToken", (doc, changes) => {
      if ([changes?.delta, ...list(changes?.delta?.items)].some((c) => this.changed(c))) note(doc.actor);
    });
    for (const h of HOOKS) Hooks.on(`${VEHICLES_ID}.${h}`, (vehicle) => note(vehicle));
  },

  /* ---------------------------------------- */
  /*  Changing                                */
  /*  Each gives { ok: true } or { ok: false, reason, message }. */
  /* ---------------------------------------- */

  /** May a user move someone they name from one vehicle to another (or within one)? The GM's client asks this of a player's request. */
  mayMove(user, person, from, to = from) {
    if (user?.isGM) return { ok: true };
    if (!user || person?.testUserPermission?.(user, "OWNER") === false) return no("notYours");
    const a = api();
    if (!a) return { ok: true };
    if (a.isManaged(from)) {
      const may = a.can(user, from === to ? "move" : "leave", from, { person });
      if (!may.ok) return may;
    }
    return from !== to && a.get(to)?.crewLocked ? no("locked") : { ok: true };
  },

  /**
   * Put someone in a vehicle's seat: with none named, the first with room that doesn't drive, else
   * any with room. `from`: the vehicle they leave for it.
   */
  async move(person, to, seatId = null, { from = null } = {}) {
    const open = this.freeSeats(to, person);
    const seat = seatId ? open.find((s) => s.id === seatId) : open.find((s) => !s.drives) ?? open[0];
    if (!seat) return no(seatId && !this.seats(to).some((s) => s.id === seatId) ? "noSeat" : "full");
    const leaving = from && from !== to ? this.seatOf(from, person) : null;
    const way = where(to);
    if (way === "api") {
      // One step, unless the vehicle they're leaving isn't Neon Vehicles' to write.
      const apart = leaving && where(from) !== "api";
      if (apart) {
        const out = await this.leave(person, from);
        if (!out.ok) return out;
      }
      const done = await api().seat(person, to, seat.id);
      if (!done.ok && apart) await this.move(person, from, leaving.id);
      // An unlinked actor stands for many people, and is left in the other vehicle too.
      if (done.ok && leaving && this.seatOf(from, person)) await this.leave(person, from);
      return done;
    }
    if (!way) return no("noSeat");
    if (!game.user?.isGM) return no("gmOnly");
    if (leaving) {
      const out = await this.leave(person, from);
      if (!out.ok) return out;
    }
    return rewrite(to, (seats, key) => {
      without(person)(seats, key);
      const at = seats.find((s) => s.id === seat.id);
      at[key] = [...at[key], person.uuid];
    });
  },

  /** Take someone out of a vehicle. */
  async leave(person, actor) {
    const way = where(actor);
    if (way === "api") return api().leave(person, { vehicle: actor });
    return way ? rewrite(actor, without(person)) : no("noSeat");
  },

  /** Set a seat's glass to so many HP. */
  async setGlass(actor, seatId, hp) {
    const seat = this.seats(actor).find((s) => s.id === seatId);
    if (!seat) return no("noSeat");
    if (where(actor) === "api") return seat.glass.hp === hp ? { ok: true } : api().damageGlass(actor, seatId, seat.glass.hp - hp);
    return rewrite(actor, (seats, key, old) => {
      const at = seats.find((s) => s.id === seatId);
      if (old) at.glassHp = hp;
      else at.glass = { ...at.glass, hp };
    });
  },

  /**
   * Fire a gun through Neon Vehicles, so that its card's damage button finds the gun.
   * @returns {Promise<object|null>} its Result ({ ok, roll, message }), or null when the gun isn't one it knows: the caller rolls
   */
  async fire(person, item, { vehicle, mode = "attack", event = null } = {}) {
    const a = api();
    if (!a || !a.guns(vehicle).some((g) => g.id === item.id)) return null;
    return a.fire(person, item, { vehicle, mode, event });
  },

  /** Say why something was refused; a closed dialog says nothing. Always null. */
  tell(result) {
    if (result && !result.ok && result.reason !== "cancelled") ui.notifications?.warn(result.message);
    return null;
  }
};
