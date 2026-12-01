/**
 * Who's aboard, pure (tests import it): the small portraits a vehicle's token shows for the people
 * in its seats, who gets to see them and how much, the key a Netrunner's link to someone with no
 * token of their own is kept under, who "the target" is when one of them is picked, and where the
 * row of portraits sits on screen. scripts/chase/occupants.js draws it and keeps each user's pick.
 */

/** The world's default for a vehicle's occupants: shown, silhouettes for those not aboard and not its owners, or the GM's alone. */
export const SHOWN = ["shown", "silhouettes", "gm"];

/** Portraits in a row before the rest fold into a "+N" chip. */
export const MAX_PORTRAITS = 6;

/** A portrait's side on screen, in pixels: it grows and shrinks with the token, between these. */
export const SIZE = { min: 22, max: 44, ofToken: 0.36, gap: 4, off: 6 };

/** Between a vehicle's token id and an occupant's actor id in a link key (neither id holds one, and it's safe in a flag path and a HUD key). */
export const KEY_SEP = "~";

/** Foundry's token name modes that show a name to anyone who hovers (HOVER, ALWAYS). */
const NAME_FOR_ALL = [30, 50];
/** Foundry's token dispositions, by number. */
const DISPOSITIONS = { "-2": "secret", "-1": "hostile", 0: "neutral", 1: "friendly" };

/* ---------------------------------------- */
/*  Link keys                               */
/* ---------------------------------------- */

/**
 * The key a Netrunner's link is kept under: the target's token id, or for someone aboard a vehicle
 * with no token of their own, "<vehicle token id>~<actor id>".
 */
export function linkKey(tokenId, actorId = null) {
  if (!tokenId) return null;
  return actorId ? `${tokenId}${KEY_SEP}${actorId}` : String(tokenId);
}

/** A link key read back: { tokenId, actorId (null for a token's own), occupant }. */
export function parseLinkKey(key) {
  const [tokenId, actorId = null] = String(key ?? "").split(KEY_SEP);
  return { tokenId: tokenId || null, actorId: actorId || null, occupant: !!actorId };
}

/* ---------------------------------------- */
/*  Seats                                   */
/* ---------------------------------------- */

/**
 * Everyone seated on MMuton's vehicle sheet, the first seat first: [{ uuid, seat (its name),
 * seatId, index (among the occupants), driver (the first of them) }]. Someone listed twice counts once.
 */
export function seated(positions = []) {
  const seats = [...(Array.isArray(positions) ? positions : [])].sort((a, b) => (Number(a?.order) || 0) - (Number(b?.order) || 0));
  const out = [];
  for (const p of seats) {
    for (const uuid of p?.occupants ?? []) {
      if (!uuid || out.some((o) => o.uuid === uuid)) continue;
      out.push({ uuid, seat: String(p.name ?? ""), seatId: p.id ?? null, index: out.length, driver: out.length === 0 });
    }
  }
  return out;
}

/* ---------------------------------------- */
/*  Who sees what                           */
/* ---------------------------------------- */

/**
 * How much of a vehicle's occupants a user sees: "full" (portraits), "silhouette" (how many, and
 * which seats) or "none".
 * @param {object} o
 * @param {boolean} o.gm - the user is a GM
 * @param {boolean} o.hidden - the vehicle's token is hidden
 * @param {boolean} o.knows - the user owns the vehicle, or one of theirs is aboard it
 * @param {boolean|null} o.concealed - the GM's word on this vehicle (true: concealed, false: shown, null: the world's default)
 * @param {string} o.mode - the world's default, one of SHOWN
 */
export function rowView({ gm = false, hidden = false, knows = false, concealed = null, mode = "shown" } = {}) {
  if (gm) return "full";
  if (hidden) return "none";
  if (knows) return "full";
  const rule = concealed === false ? "shown" : concealed === true ? (mode === "gm" ? "gm" : "silhouettes") : SHOWN.includes(mode) ? mode : "shown";
  return rule === "gm" ? "none" : rule === "silhouettes" ? "silhouette" : "full";
}

/** Would Foundry show this user the name on that actor's token? Its owners and the GM, and anyone when the token's name shows on hover or always. */
export function nameShown({ gm = false, owner = false, displayName = 0 } = {}) {
  return !!gm || !!owner || NAME_FOR_ALL.includes(Number(displayName));
}

/** A token disposition as a word ("hostile", "neutral", "friendly"), or null when it's not this user's to know (a secret one is the GM's). */
export function dispositionShown(disposition, { gm = false } = {}) {
  const word = DISPOSITIONS[String(Number(disposition))] ?? null;
  if (!word) return null;
  return word === "secret" && !gm ? null : word;
}

/**
 * The portraits a user gets for a vehicle, in seat order (the driver first).
 * @param {object[]} people - { uuid, name, img, seat, driver, linked (drives by Personal Link),
 *   owner (the user owns them), displayName, disposition, token (they have one on the scene) }
 * @param {object} o - view: rowView's answer; gm, knows: as rowView; max: portraits before "+N";
 *   picked: the uuid of the user's own occupant target here; pips: { <uuid>: [colors of the other users aiming at them] }
 * @returns {{ list: object[], more: number }} list: { uuid, index, seat, driver, linked, anon,
 *   name (null when it isn't theirs to know), img (null for a silhouette), disposition, owner,
 *   token, picked, pips }
 */
export function portraits(people = [], { view = "full", gm = false, knows = false, max = MAX_PORTRAITS, picked = null, pips = {} } = {}) {
  if (view === "none" || !people.length) return { list: [], more: 0 };
  const cap = Math.max(1, Number(max) || MAX_PORTRAITS);
  // More than fit: the last place goes to the count.
  const shown = people.length > cap ? people.slice(0, cap - 1) : people;
  const list = shown.map((p, index) => {
    // One of the user's own is never a stranger to them.
    const anon = view === "silhouette" && !p.owner;
    const named = !anon && (knows || nameShown({ gm, owner: p.owner, displayName: p.displayName }));
    return {
      uuid: p.uuid,
      index,
      seat: p.seat ?? "",
      driver: !!p.driver,
      linked: !anon && !!p.linked,
      anon,
      name: named ? p.name ?? "" : null,
      img: anon ? null : p.img ?? null,
      disposition: anon ? null : dispositionShown(p.disposition, { gm }),
      owner: !!p.owner,
      token: !!p.token,
      picked: !!picked && picked === p.uuid,
      pips: [...(pips?.[p.uuid] ?? [])]
    };
  });
  return { list, more: people.length - shown.length };
}

/** What a user calls an occupant: their name when it's theirs to know, else the vehicle and the seat ("Thorton Galena · Passenger Seat"). */
export function label({ name = null, ride = "", seat = "" } = {}) {
  if (name) return name;
  return [ride, seat].filter(Boolean).join(" · ");
}

/**
 * Is someone aboard a stranger to a user: they'd get a silhouette for them, or no row at all? Never
 * to the GM or to their own players.
 * @param {object} o - gm, hidden, knows, concealed, mode: as rowView; owner: the user owns that occupant
 */
export function concealedFrom({ gm = false, owner = false, hidden = false, knows = false, concealed = null, mode = "shown" } = {}) {
  if (gm || owner) return false;
  return rowView({ gm, hidden, knows, concealed, mode }) !== "full";
}

/**
 * A card's HTML with someone's name taken out of what's read (the text between its tags), their
 * vehicle and seat in its place. Whole words only; markup is left as it is.
 */
export function unnamed(content, name, alias) {
  const n = String(name ?? "").trim();
  if (!content || !n) return content;
  const forms = [...new Set([n, htmlEsc(n)])].map(reEsc).join("|");
  const re = new RegExp(`(?<![\\p{L}\\p{N}])(?:${forms})(?![\\p{L}\\p{N}])`, "gu");
  return String(content).replace(/(<[^>]*>)|([^<]+)/g, (m, tag, text) => (tag ? tag : text.replace(re, () => htmlEsc(alias))));
}

/* ---------------------------------------- */
/*  The target                              */
/* ---------------------------------------- */

/**
 * Which of a user's picks is "the target": a token they target that isn't the picked occupant's
 * vehicle comes first ("token"), else the occupant they picked ("occupant": its vehicle's token is
 * targeted too, or nothing is), else nothing here (null: the caller's own fallback). Several
 * tokens targeted at once name no one target: null.
 * @param {object} o - targets: the ids of the tokens the user targets; occupant: the vehicle token id of their occupant target, or null
 * @returns {{ kind: "token"|"occupant", id: string }|null} id: the token's (for an occupant, the vehicle's)
 */
export function precedence({ targets = [], occupant = null } = {}) {
  const ids = [...new Set([...targets].filter(Boolean))];
  if (ids.length > 1) return null;
  if (ids.length === 1 && ids[0] !== occupant) return { kind: "token", id: ids[0] };
  return occupant ? { kind: "occupant", id: occupant } : null;
}

/** Is a stored occupant target still good: on this scene, its vehicle's token still here, the actor still aboard? */
export function targetHolds(target, { scene = null, tokens = [], aboard = [] } = {}) {
  if (!target?.vehicleTokenId || !target?.actorUuid) return false;
  if (target.scene && scene && target.scene !== scene) return false;
  return tokens.includes(target.vehicleTokenId) && aboard.includes(target.actorUuid);
}

/* ---------------------------------------- */
/*  On screen                               */
/* ---------------------------------------- */

/**
 * Where a row of portraits sits: centred over the token's top edge, under it when there's no room
 * above, kept on the screen. Everything in screen pixels.
 * @param {object} o - count: chips in the row; rect: the token's box { x, y, w, h }; screen: { w, h }
 * @returns {{ size: number, left: number, top: number, width: number, below: boolean }}
 */
export function layout({ count = 0, rect = { x: 0, y: 0, w: 0, h: 0 }, screen = { w: Infinity, h: Infinity } } = {}) {
  const n = Math.max(0, Math.floor(Number(count) || 0));
  const size = Math.round(Math.max(SIZE.min, Math.min(SIZE.max, Math.min(rect.w, rect.h) * SIZE.ofToken)));
  const width = n ? n * size + (n - 1) * SIZE.gap : 0;
  const above = rect.y - size - SIZE.off;
  const below = above < SIZE.off;
  const top = below ? rect.y + rect.h + SIZE.off : above;
  const maxLeft = Number.isFinite(screen.w) ? Math.max(SIZE.off, screen.w - width - SIZE.off) : Infinity;
  const left = Math.max(SIZE.off, Math.min(maxLeft, rect.x + rect.w / 2 - width / 2));
  return { size, left: Math.round(left), top: Math.round(top), width, below };
}

/* ---------------------------------------- */
/*  Cyberpunk RED's damage card             */
/* ---------------------------------------- */

const reEsc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const htmlEsc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/**
 * Cyberpunk RED's damage card lists the tokens targeted, each with its own Apply button (by actor
 * and token id). For a vehicle's token that stands for someone aboard, the entry is theirs: their
 * name, their actor, no token. The card's HTML, changed; unchanged when the entry isn't there.
 * @param {string} content - the card's HTML
 * @param {string} tokenId - the vehicle's token
 * @param {object} who - { actorId: the occupant's (a world actor), name: what to call them }
 */
export function retargetCard(content, tokenId, { actorId, name } = {}) {
  if (!content || !tokenId || !actorId) return content;
  const re = new RegExp(`(\\d+\\.\\s+)([^<]*?)(\\s*<a\\b[^>]*?data-actor-id=")[^"]*("\\s+data-token-id=")${reEsc(tokenId)}(")`, "g");
  return String(content).replace(re, (m, n, old, a, b, c) => `${n}${name ? htmlEsc(name) : old}${a}${htmlEsc(actorId)}${b}${c}`);
}
