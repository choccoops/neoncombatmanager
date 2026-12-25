/**
 * Tactical hover info, pure (tests import it): who may be told anything about a token, how much,
 * and in which words; the DV rows; where the panels go on screen; and how the settings of the
 * hover module some tables come from read as ours. Plain data in, plain data out: scripts/hover/hover.js
 * reads the table and draws.
 */
import { clamp } from "../util.js";

/** Skill bases the bands start at (Weaponstech for weapons, Basic Tech for armor). */
export const BANDS = { sharp: 14, trained: 10 };
/** Lines before "+n more". */
export const MAX_WEAPONS = 5;
export const MAX_DV = 8;
/** Full SP someone without the Skill still notices. */
export const ARMORED_FROM = 11;
/** Armor classes by full SP, heaviest first. */
export const ARMOR_CLASSES = [[18, "metalgear"], [14, "heavyArmor"], [12, "medium"], [7, "light"], [1, "padded"]];
/** DV steps: up to this DV, this word. */
export const DV_STEPS = [[13, "easy"], [15, "fair"], [17, "hard"], [Infinity, "veryHard"]];
/** The weapon types that aren't something held. */
const BARE = ["martialArts", "unarmed"];
const HEAVY = ["grenadeLauncher", "rocketLauncher"];

/* ---------------------------------------- */
/*  Who may be told                         */
/* ---------------------------------------- */

/**
 * May this user be told anything about a token?
 * @param {object} o - gm, owner: of the hovered token; hidden, secret, cloaked: how it is;
 *   visible: Foundry draws it for them; seen: the token they have selected has seen through the cloak
 * @returns {{ open: boolean, tags: string[], why: string|null }} tags are the GM's; why: what shut it
 */
export function gate({ gm = false, owner = false, hidden = false, secret = false, visible = true, cloaked = false, seen = false } = {}) {
  if (gm) return { open: true, tags: [hidden && "hidden", secret && "secret", cloaked && "cloaked"].filter(Boolean), why: null };
  const shut = (why) => ({ open: false, tags: [], why });
  if (hidden) return shut("hidden");
  if (secret && !owner) return shut("secret");
  if (!visible) return shut("unseen");
  if (cloaked && !owner && !seen) return shut("cloaked");
  return { open: true, tags: [], why: null };
}

/** The band a Skill base falls in; null: nobody to look with. */
export function bandOf(base, { gating = true } = {}) {
  if (!gating) return "sharp";
  const n = base === null || base === undefined ? NaN : Number(base);
  if (n >= BANDS.sharp) return "sharp";
  return n >= BANDS.trained ? "trained" : "untrained";
}

/** What a user gets: "full", "known", or by band, one for weapons and one for armor. */
export function tiers({ gm = false, owner = false, observer = false, weapons = null, armor = null, gating = true } = {}) {
  const all = gm || owner ? "full" : observer ? "known" : null;
  return all ? { weapons: all, armor: all } : { weapons: bandOf(weapons, { gating }), armor: bandOf(armor, { gating }) };
}

/** The one word for a user's tier: the better of the two bands. */
export function overall({ weapons, armor }) {
  const order = ["full", "known", "sharp", "trained", "untrained"];
  return order[Math.min(order.indexOf(weapons), order.indexOf(armor))] ?? "untrained";
}

/** Does an element show: "always", "combat" (a fight that has begun) or "off". */
export const modeOn = (mode, inCombat) => mode === "always" || (mode === "combat" && !!inCombat);

/* ---------------------------------------- */
/*  What they're told                       */
/* ---------------------------------------- */

const listOf = (text) => String(text ?? "").split(/[,;\n]/).map((s) => s.trim().toLowerCase()).filter(Boolean);

/** Is an item never to be mentioned to those it doesn't belong to: its own flag, a word in its name, or its whole name? */
export function unmentioned({ name = "", concealed = false } = {}, { words = "", exact = "" } = {}) {
  const n = String(name).trim().toLowerCase();
  return !!concealed || listOf(words).some((w) => n.includes(w)) || listOf(exact).includes(n);
}

/** What someone with no eye for weapons calls one. */
export function sizeWord({ ranged = false, hands = 1, heavy = false, weaponType = "" } = {}) {
  if (!ranged) return "melee";
  if (heavy || HEAVY.includes(weaponType)) return "heavy";
  return Number(hands) >= 2 ? "longGun" : "sidearm";
}

/**
 * The weapons a user is told of.
 * @param {object[]} weapons - { name, weaponType, ranged, hands, heavy, bladed (a melee weapon fitted to it), cyber, concealed, ammo: { value, max, type } | null }
 * @param {object} o - tier; never: { words, exact }; typeLabel, word: (key) => text
 * @returns {{ label, kind: "ranged"|"melee"|"both", count, ammo? }[]}
 */
export function weaponLines(weapons = [], { tier = "untrained", never = {}, typeLabel = (t) => t, word = (k) => k } = {}) {
  const full = tier === "full";
  const out = new Map();
  for (const w of weapons) {
    if (BARE.includes(w.weaponType)) continue;
    // Whether chrome is out where a stranger sees it isn't something the sheet says.
    if (w.cyber && !full && tier !== "known") continue;
    if (!full && unmentioned(w, never)) continue;
    const size = word(sizeWord(w));
    const label = tier === "untrained" ? size : tier === "trained" ? (w.weaponType ? typeLabel(w.weaponType) : size) : w.name;
    const kind = !w.ranged ? "melee" : w.bladed && tier !== "untrained" ? "both" : "ranged";
    const line = { label, kind, count: 1 };
    if (full && w.ammo) line.ammo = { ...w.ammo };
    const key = JSON.stringify(line);
    const same = out.get(key);
    if (!same) out.set(key, line);
    else if (tier !== "untrained") same.count++;
  }
  return [...out.values()];
}

export const armorClass = (full) => ARMOR_CLASSES.find(([from]) => Number(full) >= from)?.[1] ?? null;

/** How worn down armor is, by the share of its full SP that's gone. */
export function condition(full, now) {
  const all = Number(full) || 0;
  const gone = clamp(all - (Number(now) || 0), 0, all);
  if (!all || !gone) return "intact";
  if (gone >= all) return "gone";
  const share = gone / all;
  return share < 1 / 3 ? "marked" : share < 2 / 3 ? "damaged" : "failing";
}

/**
 * The armor a user is told of, one line when head and body read the same.
 * @param {object} armor - body, head: { name, concealed, sp, full (the worn piece alone), total: { sp, full } (chrome armor counted) };
 *   shield: { name, concealed, hp: { value, max } } | null
 * @param {object} o - tier, never, word
 * @returns {{ where: "body"|"head"|"both"|"shield", label, condition: string|null, sp?, spMax?, chrome?, hp?, hpMax? }[]}
 */
export function armorLines({ body = null, head = null, shield = null } = {}, { tier = "untrained", never = {}, word = (k) => k } = {}) {
  const full = tier === "full";
  const entitled = full || tier === "known";
  const read = (a, where) => {
    if (!a) return null;
    const worn = Number(a.full) || 0;
    if (worn && !full && unmentioned(a, never)) return null;
    if (entitled) {
      const { sp, full: max } = a.total ?? a;
      if (!(Number(max) > 0)) return null;
      const line = { where, label: (worn && a.name) || word(worn ? "worn" : "chrome"), condition: condition(max, sp), sp: Number(sp) || 0, spMax: Number(max) };
      if (Number(max) > worn) line.chrome = true;
      return line;
    }
    if (!worn) return null;
    if (tier === "untrained") return worn >= ARMORED_FROM ? { where, label: word("armored"), condition: null } : null;
    return { where, label: tier === "sharp" && a.name ? a.name : word(armorClass(worn)), condition: condition(worn, a.sp) };
  };
  const b = read(body, "body");
  const h = read(head, "head");
  const same = b && h && JSON.stringify({ ...b, where: "" }) === JSON.stringify({ ...h, where: "" });
  const out = same ? [{ ...b, where: "both" }] : [b, h].filter(Boolean);
  if (shield && (full || !unmentioned(shield, never))) {
    const named = entitled || tier === "sharp";
    out.push({ where: "shield", label: named && shield.name ? shield.name : word("shield"), condition: null, ...(full ? { hp: Number(shield.hp?.value) || 0, hpMax: Number(shield.hp?.max) || 0 } : {}) });
  }
  return out;
}

/**
 * The health a user is told of.
 * @param {object} o - tier; vitals: linked to them by a Biomon Link; npcHealth: the setting; friendly: a player's
 *   character; hp: { value, max }; wound: the Wound State; spoofed: under a Vitals Spoof; kind: "person", "vehicle", "machine" or "cover"
 * @returns {{ kind: "numbers"|"bar"|"wound", value?, max?, pct?, wound? }|null} wound: a Wound State, or its condition when it isn't a person
 */
export function healthFor({ tier = "untrained", vitals = false, npcHealth = "wound", friendly = false, hp = null, wound = null, spoofed = false, kind = "person" } = {}) {
  const max = Number(hp?.max) || 0;
  if (!max) return null;
  const full = tier === "full";
  // The quickhack fools whoever isn't running them: calm, normal vitals.
  const fooled = spoofed && !full;
  const value = fooled ? max : Number(hp.value) || 0;
  const pct = clamp(Math.round((value / max) * 100), 0, 100);
  const state = kind !== "person" ? condition(max, value) : fooled ? "notWounded" : wound;
  if (full || tier === "known" || vitals || kind === "cover") return { kind: "numbers", value, max, pct, wound: state };
  const mode = friendly ? "bar" : npcHealth;
  if (mode === "bar") return { kind: "bar", pct, wound: state };
  return mode === "wound" && state ? { kind: "wound", wound: state } : null;
}

/** The conditions a user is told of: everything for those who run them; for the rest what the token shows, less the hack that would give itself away. */
export function conditionsFor(all = [], shown = [], { tier = "untrained" } = {}) {
  const list = tier === "full" ? [...shown, ...all.filter((c) => !shown.some((s) => s.id === c.id))] : shown.filter((c) => c.id !== "qhVitalsSpoof");
  return list.map(({ id, label, img }) => ({ id, label, img }));
}

/* ---------------------------------------- */
/*  DVs                                     */
/* ---------------------------------------- */

export const dvStep = (dv) => (dv === null || dv === undefined ? null : DV_STEPS.find(([to]) => dv <= to)[1]);

/**
 * The rows of the DV panel from the DV service's report: each weapon, its Autofire, its
 * underbarrels and theirs, in the order they're carried; the same name and mode once. A DV of null
 * is out of the table's reach; a table nobody has gives no row.
 * @param {object} o - names: by name (else by type, as the DV display's setting has it); typeLabel
 */
export function dvRows(report, { names = true, typeLabel = (t) => t } = {}) {
  const out = [];
  const seen = new Set();
  const add = (w, at, mode, of = null) => {
    if (!at?.table || at.found === false) return;
    const label = names || !w.weaponType ? w.name : typeLabel(w.weaponType);
    const key = `${label}|${mode}`;
    if (seen.has(key)) return;
    seen.add(key);
    const dv = at.dv ?? null;
    out.push({ label, mode, dv, step: dvStep(dv), empty: !!w.empty, ...(of ? { attachmentOf: of } : {}) });
  };
  for (const w of report?.weapons ?? []) {
    add(w, w, "single");
    add(w, w.autofire, "autofire");
    for (const u of w.upgrades ?? []) {
      add(u, u, "single", w.name);
      add(u, u.autofire, "autofire", w.name);
    }
  }
  return out;
}

/** The first `max` of a list and how many more there are. */
export const capped = (list = [], max = Infinity) => ({ list: list.slice(0, max), more: Math.max(0, list.length - max) });

/**
 * The range chip: { value (whole), units, by, rise, cover }.
 * @param {object} m - the DV service's measure: { distance, up, by }
 */
export function rangeOf(m, units = "m") {
  if (!m) return null;
  // Between linked areas, and between vehicles in a chase, heights on the map say nothing.
  const flat = m.by === "link" || m.by === "band";
  return { value: Math.round(Number(m.distance) || 0), units: units || "m", by: m.by ?? "grid", rise: flat ? 0 : Math.round(Number(m.up) || 0), cover: null };
}

/* ---------------------------------------- */
/*  Where it goes                           */
/* ---------------------------------------- */

const hits = (a, b) => !!a && !!b && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/**
 * Where the parts go, in whole pixels of the page: the range over the token, what it is on its left,
 * the DVs on its right; each moved where there's room, off the token and each other, never past the
 * edge of the screen.
 * @param {object} o - rect: the token's box; sizes: { range, intel, dv: { w, h } | null }; screen: { w, h };
 *   occupants: the box of the portraits of who's aboard, or null; labels: the side the DV display's own text is on, or null
 * @returns {{ range, intel, dv }} { x, y } or null each
 */
export function place({ rect, sizes = {}, screen, occupants = null, labels = null, gap = 8, edge = 4 }) {
  const right = rect.x + rect.w;
  const bottom = rect.y + rect.h;
  const taken = [rect, occupants].filter(Boolean);
  const inside = (b) => b.x >= edge && b.y >= edge && b.x + b.w <= screen.w - edge && b.y + b.h <= screen.h - edge;
  const free = (b) => inside(b) && !taken.some((t) => hits(b, t));
  const heldX = (x, w) => Math.round(clamp(x, edge, Math.max(edge, screen.w - w - edge)));
  const heldY = (y, h) => Math.round(clamp(y, edge, Math.max(edge, screen.h - h - edge)));
  const put = (size, spots) => {
    const boxes = spots.map((s) => ({ ...s, w: size.w, h: size.h }));
    const held = boxes.map((b) => ({ ...b, x: heldX(b.x, b.w), y: heldY(b.y, b.h) }));
    // A token that fills the screen leaves no free spot: then off the other parts, at least.
    const at = boxes.find(free) ?? held.find((b) => !taken.slice(1).some((t) => hits(b, t))) ?? held[0];
    taken.push(at);
    return { x: at.x, y: at.y };
  };
  const over = (h) => Math.floor((occupants && occupants.y < rect.y ? Math.min(rect.y, occupants.y) : rect.y) - gap - h);
  const under = Math.ceil((occupants && occupants.y >= bottom ? occupants.y + occupants.h : bottom) + gap);
  const out = { range: null, intel: null, dv: null };
  if (sizes.range) {
    const x = heldX(rect.x + rect.w / 2 - sizes.range.w / 2, sizes.range.w);
    out.range = put(sizes.range, [{ x, y: over(sizes.range.h) }, { x, y: under }]);
  }
  const away = labels === "left" ? "right" : labels === "right" ? "left" : null;
  for (const [part, side] of [["intel", "left"], ["dv", "right"]]) {
    const s = sizes[part];
    if (!s) continue;
    const first = away ?? side;
    const spots = [];
    for (const to of [first, first === "left" ? "right" : "left"]) {
      const x = to === "left" ? Math.floor(rect.x - gap - s.w) : Math.ceil(right + gap);
      const others = taken.slice(1).filter((b) => b.x < x + s.w && x < b.x + b.w);
      spots.push({ x, y: heldY(rect.y, s.h) }, ...others.map((b) => ({ x, y: Math.ceil(b.y + b.h + gap) })), ...others.map((b) => ({ x, y: Math.floor(b.y - gap - s.h) })));
    }
    // No room beside it: under it, over it, then a corner.
    const mid = heldX(rect.x + rect.w / 2 - s.w / 2, s.w);
    for (const b of taken) spots.push({ x: mid, y: Math.ceil(b.y + b.h + gap) }, { x: mid, y: Math.floor(b.y - gap - s.h) });
    for (const x of [edge, screen.w - s.w - edge]) for (const y of [edge, screen.h - s.h - edge]) spots.push({ x: Math.round(x), y: Math.round(y) });
    out[part] = put(s, spots);
  }
  return out;
}

/* ---------------------------------------- */
/*  Settings from the other hover module    */
/* ---------------------------------------- */

/** The keys the other module kept its settings under, by scope. */
export const OLD_KEYS = {
  client: ["showHoverInfo", "hoverInfoOnlyInCombat", "showDVDisplay", "dvDisplayOnlyInCombat", "showDistanceDisplay", "distanceDisplayOnlyInCombat", "showTargetLine", "targetLineOnlyInCombat", "colorblindMode", "globalScale"],
  world: ["skillBasedInfo", "weaponWordExclusions", "armorWordExclusions", "weaponExactExclusions", "armorExactExclusions"]
};

/**
 * What its stored settings come to as ours: { <our key>: value }. A key that was never stored had
 * its default there, and gives nothing here.
 */
export function carryPlan(scope, old = {}) {
  const out = {};
  if (scope === "client") {
    const mode = (show, fight) => (old[show] === false ? "off" : old[fight] === true ? "combat" : null);
    const intel = mode("showHoverInfo", "hoverInfoOnlyInCombat");
    const range = mode("showDistanceDisplay", "distanceDisplayOnlyInCombat");
    if (intel) out.hoverIntel = intel;
    if (range) out.hoverRange = range;
    if (old.showTargetLine === true) out.hoverLine = old.targetLineOnlyInCombat === true ? "combat" : "always";
    if (old.showDVDisplay === false) out.dvShow = false;
    if (typeof old.dvDisplayOnlyInCombat === "boolean") out.dvOnlyInCombat = old.dvDisplayOnlyInCombat;
    if (old.colorblindMode === true) out.hoverPalette = "safe";
    const scale = Number(old.globalScale);
    if (scale > 0) out.hoverScale = Math.round(clamp(scale, 0.5, 2) * 10) / 10;
    return out;
  }
  if (typeof old.skillBasedInfo === "boolean") out.hoverSkill = old.skillBasedInfo;
  const join = (...keys) => {
    const words = new Map();
    for (const k of keys) for (const w of typeof old[k] === "string" ? old[k].split(/[,;\n]/).map((s) => s.trim()).filter(Boolean) : []) if (!words.has(w.toLowerCase())) words.set(w.toLowerCase(), w);
    return [...words.values()].join(", ");
  };
  const words = join("weaponWordExclusions", "armorWordExclusions");
  const exact = join("weaponExactExclusions", "armorExactExclusions");
  if (words) out.hoverNever = words;
  if (exact) out.hoverNeverExact = exact;
  return out;
}
