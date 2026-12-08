/**
 * Piloted units, pure: a token (a drone, an android, any NPC) hung off a Control Node of a NET
 * Architecture, the same way a security device's Tile is (2070 Core Rules ch.10, Hacking Things;
 * Part 2, Running the Architecture: Control). Whoever holds the node pilots it. No Foundry in here.
 *
 * On the TokenDocument:
 *   NODE_FLAG  { arch, archFloor, node, controllers: [actor ids], barred: [actor ids] } (the GM's link,
 *              in a device's shape; controllers took the node in the field, barred were made to let go)
 *   PILOT_FLAG { actor, users: [user ids], route, prior, linked, stamp } (the GM's client: who has it now,
 *              and what to put back when they lose it)
 */

import { floorKey, runBy, heldFloors } from "./security-data.js";

export const NODE_FLAG = "securityNode";
export const PILOT_FLAG = "securityPilot";
/** On a linked actor whose ownership a pilot was given: what to put back. */
export const GRANT_FLAG = "securityPilotGrant";
/** The Control Node DV a token's node has when the GM gives none (an Emplaced Defense's). */
export const UNIT_NODE_DV = 10;
/** Foundry's ownership levels, as numbers. */
export const OWNER = 3;

const ids = (list) => [...new Set((Array.isArray(list) ? list : []).map(String).filter(Boolean))];

/** A token's link to a Control Node as stored, or null when it has none. */
export function cleanLink(raw) {
  const arch = String(raw?.arch ?? "").trim().slice(0, 120);
  if (!arch) return null;
  const node = Number(raw.node);
  return {
    arch,
    archFloor: floorKey(raw.archFloor),
    node: Number.isFinite(node) && node > 0 ? Math.round(node) : UNIT_NODE_DV,
    controllers: ids(raw.controllers),
    barred: ids(raw.barred)
  };
}

/** Who pilots a token now, as stored, or null. */
export function cleanPilot(raw) {
  if (!raw?.actor) return null;
  return {
    actor: String(raw.actor),
    users: ids(raw.users),
    route: raw.route === "dive" ? "dive" : "field",
    // Unlinked: the token's own ownership override before (null: it had none). Linked: { user: level | null }.
    prior: raw.prior === undefined ? null : raw.prior,
    linked: !!raw.linked,
    stamp: String(raw.stamp ?? "")
  };
}

/**
 * Do a token's link and a device (or another link) answer to the same Control Node? Same
 * architecture, and the same floor where both name one; "any Control Node" on either side meets.
 */
export function sameNode(a, b) {
  if (!a?.arch || a.arch !== b?.arch) return false;
  if (!a.archFloor || !b.archFloor) return true;
  return runBy(a, b.arch, b.archFloor) || runBy(b, a.arch, a.archFloor);
}

/** Does a Deep Dive hold a Control Node this link answers to? */
export const diveHolds = (link, dive) => !!link && !!dive?.arch && heldFloors(dive).some((key) => runBy(link, dive.arch, key));

/**
 * Everyone who holds a token's node, first come first: the ones who took it in the field (from the
 * token, from another token on the same node, then from a device on it), then the ones holding it
 * from a Deep Dive, then the ones who still hold it after their dive (Neon At Home's record: no
 * longer in a dive, so their NET Actions are counted as in the field). The barred are left out.
 * @param {object} link - cleanLink
 * @param {{ devices: object[], dives: { actor: string, dive: object }[], links: object[], held: { actor, arch, floor }[] }} world - clean devices; each runner's dive; every token's link; the record
 * @returns {{ actor: string, route: "field"|"dive" }[]}
 */
export function holders(link, { devices = [], dives = [], links = [], held = [] } = {}) {
  if (!link) return [];
  const out = new Map();
  for (const id of link.controllers) out.set(id, "field");
  for (const l of links) if (l && sameNode(link, l)) for (const id of l.controllers ?? []) if (!out.has(id)) out.set(id, "field");
  for (const d of devices) if (sameNode(link, d)) for (const id of d.controllers ?? []) if (!(d.divers ?? []).includes(id) && !out.has(id)) out.set(id, "field");
  for (const { actor, dive } of dives) if (diveHolds(link, dive)) out.set(String(actor), out.get(String(actor)) === "field" ? "field" : "dive");
  for (const h of held) if (runBy(link, h.arch, h.floor) && !out.has(h.actor)) out.set(h.actor, "field");
  return [...out].filter(([id]) => !link.barred.includes(id)).map(([actor, route]) => ({ actor, route }));
}

/**
 * Who should pilot a token: nobody when it's off (setting, scene, destroyed), else whoever has it
 * now if they still hold the node (a second runner doesn't take it from them), else the first holder.
 */
export function choosePilot(current, list, { enabled = true, alive = true } = {}) {
  if (!enabled || !alive || !list.length) return null;
  return list.find((h) => h.actor === current?.actor) ?? list[0];
}

/** The barred who no longer hold the node by any route: free to take it again. */
export const stillBarred = (link, held) => (link?.barred ?? []).filter((id) => held.includes(id));

/** An ownership map with these users raised to Owner. */
export function granted(base, users) {
  const out = { ...(base && typeof base === "object" ? base : {}) };
  if (out.default === undefined) out.default = 0;
  for (const u of users) out[u] = Math.max(Number(out[u]) || 0, OWNER);
  return out;
}

/** What each user had over a document before: { user: level | null (none recorded) }. */
export function priorLevels(ownership, users) {
  return Object.fromEntries(users.map((u) => [u, ownership && Number.isFinite(Number(ownership[u])) && u in ownership ? Number(ownership[u]) : null]));
}

/**
 * The update that puts an ownership map back as it was: each user's old level, or their entry
 * removed. `path` is where the map lives ("ownership", "delta.ownership").
 */
export function restoreUpdate(path, prior) {
  const out = {};
  for (const [u, level] of Object.entries(prior ?? {})) {
    if (level === null) out[`${path}.-=${u}`] = null;
    else out[`${path}.${u}`] = level;
  }
  return out;
}

/**
 * When a piloted token's next move or roll costs a NET Action: once a Turn for its moves. In the
 * field, the encounter's Turn (no encounter: no count); from a Deep Dive, the dive's own Turn.
 */
export function stampOf({ route, combat = null, dive = null }) {
  if (route === "dive") return dive ? `dive:${Number(dive.round) || 1}` : "";
  return combat ? `${combat.id}:${combat.round}:${combat.turn}` : "";
}

/** A dive's NET Actions this Turn: { used, total, left }. */
export function netActions(dive) {
  const used = Number(dive?.turn?.used) || 0;
  const total = Number(dive?.turn?.total) || 0;
  return { used, total, left: Math.max(0, total - used) };
}

/** On the runner: the NET Actions they've spent working units in the field this Round ({ key, used }). */
export const FIELD_NET_FLAG = "securityPilotNet";

/** The Round a field NET Action is counted in ("" outside an encounter: nothing to count against). */
export const fieldKey = (combat) => (combat ? `${combat.id}:${combat.round}` : "");

/** NET Actions in the field this Round: { used, total, left }. What was spent in another Round doesn't count. */
export function fieldNet(flag, key, total) {
  const used = key && flag?.key === key ? Number(flag.used) || 0 : 0;
  const all = Math.max(0, Number(total) || 0);
  return { used, total: all, left: Math.max(0, all - used) };
}
