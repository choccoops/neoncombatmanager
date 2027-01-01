/**
 * Just enough of Foundry VTT v13 and Cyberpunk RED - CORE 0.93 to run Neon Combat
 * Manager's logic in Node: documents are plain objects with the methods the module calls, hooks
 * really run, settings really store. Import this before any module script.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import Handlebars from "handlebars";

export const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..", "..");
const MODULE_ID = "cpr-neon-combat-manager";
export const lang = JSON.parse(readFileSync(path.join(root, "lang", "en.json"), "utf8"));
const lookup = (key) => key.split(".").reduce((o, k) => (o && typeof o === "object" ? o[k] : undefined), lang);
export const missingKeys = new Set();
const localize = (key) => {
  const v = lookup(key);
  if (typeof v === "string") return v;
  if (key.startsWith("NEONCOMBAT.")) missingKeys.add(key);
  return key;
};
const format = (key, data = {}) => localize(key).replace(/{(\w+)}/g, (m, p) => (p in data ? String(data[p]) : m));

const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const getProperty = (obj, p) => String(p).split(".").reduce((o, k) => (o === null || o === undefined ? undefined : o[k]), obj);
const setProperty = (obj, p, v) => {
  const keys = String(p).split(".");
  let o = obj;
  for (const k of keys.slice(0, -1)) o = o[k] ??= {};
  const last = keys.at(-1);
  if (last.startsWith("-=")) delete o[last.slice(2)];
  else o[last] = v;
};
const hasProperty = (obj, p) => getProperty(obj, p) !== undefined;
const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
const flattenObject = (obj, prefix = "", out = {}) => {
  for (const [k, v] of Object.entries(obj ?? {})) {
    if (isObj(v) && Object.keys(v).length) flattenObject(v, `${prefix}${k}.`, out);
    else out[`${prefix}${k}`] = v;
  }
  return out;
};
const mergeObject = (a, b, { inplace = true } = {}) => {
  const target = inplace ? a : clone(a);
  for (const [k, v] of Object.entries(b ?? {})) {
    if (isObj(v) && isObj(target[k])) target[k] = mergeObject(target[k], v, { inplace: true });
    else target[k] = clone(v);
  }
  return target;
};
let idCounter = 0;
export const randomID = (n = 16) => `id${String(++idCounter).padStart(n - 2, "0")}`;

class Collection extends Map {
  get contents() {
    return [...this.values()];
  }
  filter(fn) {
    return this.contents.filter(fn);
  }
  find(fn) {
    return this.contents.find(fn);
  }
  map(fn) {
    return this.contents.map(fn);
  }
  some(fn) {
    return this.contents.some(fn);
  }
  [Symbol.iterator]() {
    return this.values();
  }
}

/* ---------------------------------------- */
/*  Hooks                                   */
/* ---------------------------------------- */

const hooks = new Map();
let hookId = 0;
globalThis.Hooks = {
  on(name, fn) {
    if (!hooks.has(name)) hooks.set(name, []);
    fn.hookId = ++hookId;
    hooks.get(name).push(fn);
    return fn.hookId;
  },
  once(name, fn) {
    return this.on(name, fn);
  },
  off(name, id) {
    const list = hooks.get(name) ?? [];
    const i = list.findIndex((fn) => fn === id || fn.hookId === id);
    if (i >= 0) list.splice(i, 1);
  },
  callAll(name, ...args) {
    for (const fn of [...(hooks.get(name) ?? [])]) fn(...args);
    return true;
  },
  call(name, ...args) {
    for (const fn of [...(hooks.get(name) ?? [])]) if (fn(...args) === false) return false;
    return true;
  }
};
export const callHook = (name, ...args) => Hooks.call(name, ...args);

/* ---------------------------------------- */
/*  Globals                                 */
/* ---------------------------------------- */

globalThis.Handlebars = Handlebars;
Handlebars.registerHelper("localize", (key, options) => (options?.hash && Object.keys(options.hash).length ? format(key, options.hash) : localize(key)));
Handlebars.registerHelper("eq", (a, b) => a === b);

globalThis.foundry = {
  utils: { getProperty, setProperty, hasProperty, deepClone: clone, mergeObject, flattenObject, randomID, saveDataToFile() {} },
  applications: {
    api: {
      ApplicationV2: class {
        constructor(options = {}) {
          this.options = options;
        }
        render() {
          return this;
        }
        close() {}
      },
      HandlebarsApplicationMixin: (Base) => class extends Base {},
      DialogV2: { wait: async () => null, confirm: async () => true }
    },
    handlebars: {
      renderTemplate: async (p, data) => Handlebars.compile(readFileSync(path.join(root, p.replace(`modules/${MODULE_ID}/`, "")), "utf8"))(data),
      loadTemplates: async () => true
    },
    apps: { FilePicker: { implementation: class {} } },
    ux: { TextEditor: { implementation: {
      getDragEventData: (event) => event?.data ?? {},
      enrichHTML: async (html) => html
    } } }
  },
  canvas: { containers: { PreciseText: class {} }, layers: {} }
};

globalThis.CONST = { ACTIVE_EFFECT_MODES: { CUSTOM: 0, MULTIPLY: 1, ADD: 2, DOWNGRADE: 3, UPGRADE: 4, OVERRIDE: 5 }, TOKEN_DISPLAY_MODES: { NONE: 0, CONTROL: 10, OWNER_HOVER: 20, HOVER: 30, OWNER: 40, ALWAYS: 50 }, CHAT_MESSAGE_STYLES: { OTHER: 0, OOC: 1, IC: 2, EMOTE: 3 }, DOCUMENT_OWNERSHIP_LEVELS: { NONE: 0, LIMITED: 1, OBSERVER: 2, OWNER: 3 } };
export const notes = [];
globalThis.ui = { notifications: { info: (m) => notes.push(["info", m]), warn: (m) => notes.push(["warn", m]), error: (m) => notes.push(["error", m]) } };
globalThis.CONFIG = {
  statusEffects: [
    { id: "dead", name: "EFFECT.StatusDead", img: "icons/svg/skull.svg" },
    { id: "unconscious", name: "EFFECT.StatusUnconscious", img: "icons/svg/unconscious.svg" },
    { id: "bless", name: "EFFECT.StatusBlessed", img: "icons/svg/angel.svg" },
    { id: "neonhomeEncumbered", name: "Encumbered", img: "modules/cpr-neon-at-home/assets/encumbered.svg" }
  ],
  specialStatusEffects: { DEFEATED: "dead", INVISIBLE: "invisible", BLIND: "blind" },
  time: { roundTime: 6, turnTime: 0 }
};

globalThis.canvas = null;

/** uuid -> document */
export const registry = new Map();
globalThis.fromUuidSync = (uuid) => registry.get(uuid) ?? null;
globalThis.fromUuid = async (uuid) => registry.get(uuid) ?? null;

export const chat = [];
globalThis.ChatMessage = {
  create: async (data) => {
    const msg = { ...data, id: randomID(), flags: data.flags ?? {}, timestamp: Date.now(), visible: true };
    msg.getFlag = (scope, key) => msg.flags?.[scope]?.[key];
    msg.isOwner = true;
    msg.setFlag = async (scope, key, value) => {
      msg.flags[scope] ??= {};
      msg.flags[scope][key] = value;
      return msg;
    };
    chat.push(msg);
    return msg;
  },
  getSpeaker: ({ actor } = {}) => ({ alias: actor?.name ?? "" })
};

/**
 * Rolls: dice come from a queue tests can fill (default: always the die's maximum, halved). As in
 * Foundry v13 the formula is read off the terms and can't be written; parse, resetFormula, the
 * dice's results and what reads them are there, with the modifiers this module's formulas use.
 */
export const dice = [];
const face = (sides) => (dice.length ? dice.shift() : Math.ceil(sides / 2));

export class Die {
  constructor({ number = 1, faces = 6, modifiers = [] } = {}) {
    Object.assign(this, { number, faces, modifiers, results: [], options: {} });
  }
  get expression() {
    return `${this.number}d${this.faces}${this.modifiers.join("")}`;
  }
  get total() {
    return this.results.filter((r) => r.active).reduce((n, r) => n + (r.count ?? r.result), 0);
  }
  roll() {
    const r = { result: face(this.faces), active: true };
    this.results.push(r);
    return r;
  }
  evaluate() {
    for (let i = 0; i < this.number; i++) this.roll();
    for (const m of this.modifiers) this[/^[a-z]+/i.exec(m)[0].toLowerCase()]?.(m);
  }
  /** Drop the lowest. */
  dl(m) {
    const n = Number(/\d+/.exec(m)?.[0]) || 1;
    for (const r of [...this.results].sort((a, b) => a.result - b.result).slice(0, n)) Object.assign(r, { active: false, discarded: true });
  }
  /** Reroll while it shows a 1. */
  rr() {
    for (let i = 0; i < this.results.length; i++) if (this.results[i].result === 1) {
      Object.assign(this.results[i], { active: false, rerolled: true });
      this.roll();
    }
  }
}

globalThis.Roll = class Roll {
  /** What a dice term is made of (Cyberpunk RED puts its own die here: tests/helpers/cpr-rolls.mjs). */
  static Die = Die;
  static parse(formula) {
    const bits = String(formula).replace(/\s+/g, "").match(/[+-]|\d*d\d+[^+\-\s]*|\d+/gi) ?? [];
    return bits.map((b) => {
      if (/^[+-]$/.test(b)) return { operator: b, expression: ` ${b} ` };
      const d = /^(\d*)d(\d+)(.*)$/i.exec(b);
      if (!d) return { number: Number(b), total: Number(b), expression: b };
      return new this.Die({ number: Number(d[1] || 1), faces: Number(d[2]), modifiers: d[3].match(/[a-z]+[^a-z]*/gi) ?? [] });
    });
  }
  static replaceFormulaData(formula, data, { missing = "0" } = {}) {
    return String(formula).replace(/@([a-z0-9._]+)/gi, (m, p) => String(getProperty(data, p) ?? missing));
  }
  constructor(formula, data = {}, options = {}) {
    this.data = data;
    this.options = options;
    this.terms = this.constructor.parse(formula);
    this._evaluated = false;
    this.resetFormula();
  }
  /** As Foundry keeps it: written down when the roll is made, and again by resetFormula(), not read off the terms. */
  get formula() {
    return this._formula;
  }
  resetFormula() {
    return (this._formula = this.terms.map((t) => t.expression).join(""));
  }
  get dice() {
    return this.terms.filter((t) => t instanceof Die);
  }
  get total() {
    return this._evaluated ? this._total : undefined;
  }
  _do() {
    let sign = 1;
    this._total = 0;
    for (const t of this.terms) {
      if (t.operator) {
        sign = t.operator === "-" ? -1 : 1;
        continue;
      }
      t.evaluate?.();
      this._total += sign * t.total;
      sign = 1;
    }
    this._evaluated = true;
    return this;
  }
  evaluateSync() {
    return this._do();
  }
  async evaluate() {
    return this._do();
  }
  async render() {
    return `<div class="dice-roll"><div class="dice-formula">${this.formula}</div><h4 class="dice-total">${this.total}</h4></div>`;
  }
  async toMessage(data) {
    return ChatMessage.create({ ...data, rolls: [this] });
  }
};

/* ---------------------------------------- */
/*  Settings, users, game                   */
/* ---------------------------------------- */

const store = new Map();
const defs = new Map();
const userDoc = (data) => ({
  ...data, flags: {}, targets: new Set(),
  async update(u) {
    for (const [k, v] of Object.entries(u)) applyPath(this, k, v);
    Hooks.callAll("updateUser", this, u, {}, this.id);
    return this;
  }
});
const gm = userDoc({ id: "gm1", name: "GM", isGM: true, active: true, role: 4 });
const player = userDoc({ id: "pl1", name: "Player", isGM: false, active: true, role: 1 });
const users = new Collection([[gm.id, gm], [player.id, player]]);
Object.defineProperty(users, "activeGM", { get: () => (gm.active ? gm : null) });

const modules = new Map([[MODULE_ID, { id: MODULE_ID, active: true, version: "test" }]]);

globalThis.game = {
  release: { generation: 13 },
  system: { id: "cyberpunk-red-core", version: "0.93.2" },
  world: { id: "test" },
  i18n: { localize, format, has: (k) => typeof lookup(k) === "string" },
  settings: {
    settings: defs,
    register(scope, key, data) {
      defs.set(`${scope}.${key}`, data);
      if (!store.has(`${scope}.${key}`)) store.set(`${scope}.${key}`, clone(data.default));
    },
    registerMenu() {},
    get(scope, key) {
      if (!defs.has(`${scope}.${key}`)) throw new Error(`setting ${scope}.${key} not registered`);
      return clone(store.get(`${scope}.${key}`));
    },
    async set(scope, key, value) {
      store.set(`${scope}.${key}`, clone(value));
      defs.get(`${scope}.${key}`)?.onChange?.(value);
      return value;
    },
    storage: { get: () => worldSettings }
  },
  user: gm,
  users,
  time: {
    worldTime: 0,
    async advance(s) {
      const before = this.worldTime;
      this.worldTime += s;
      Hooks.callAll("updateWorldTime", this.worldTime, this.worldTime - before);
    }
  },
  modules,
  combats: new Collection(),
  actors: new Collection(),
  scenes: new Collection(),
  messages: { get contents() {
    return chat;
  }, get: (id) => chat.find((m) => m.id === id) ?? null },
  packs: new Map(),
  socket: { on() {}, emit() {} },
  combat: null
};

/** World settings of modules that aren't running (Condition Lab & Triggler's saved map). */
export const worldSettings = new Collection();

export function asGM(on = true) {
  game.user = on ? gm : player;
}

/** The test users: the GM and one player. */
export const testUsers = { gm, player };

/* ---------------------------------------- */
/*  Documents                               */
/* ---------------------------------------- */

/** Apply one update path, as Foundry does: "a.b.-=c" deletes c. */
function applyPath(doc, path, value) {
  const parts = path.split(".");
  const last = parts.at(-1);
  if (last.startsWith("-=")) {
    const parent = getProperty(doc, parts.slice(0, -1).join("."));
    if (parent) delete parent[last.slice(2)];
  } else setProperty(doc, path, clone(value));
}

function flagApi(doc) {
  doc.getFlag = (scope, key) => getProperty(doc.flags?.[scope], key);
  doc.setFlag = async (scope, key, value) => doc.update({ [`flags.${scope}.${key}`]: value });
  doc.unsetFlag = async (scope, key) => doc.update({ [`flags.${scope}.-=${key}`]: null });
}

function makeEffect(actor, data) {
  const e = {
    documentName: "ActiveEffect",
    id: data._id ?? randomID(),
    name: data.name,
    img: data.img,
    description: data.description ?? "",
    changes: clone(data.changes ?? []),
    statuses: new Set(data.statuses ?? []),
    flags: clone(data.flags ?? {}),
    duration: clone(data.duration ?? {}),
    disabled: !!data.disabled,
    parent: actor,
    updateSource(u) {
      for (const [k, v] of Object.entries(u)) setProperty(this, k, clone(v));
    },
    async update(u, options = {}) {
      for (const [k, v] of Object.entries(u)) {
        if (k === "statuses") this.statuses = new Set(v);
        else setProperty(this, k, clone(v));
      }
      Hooks.callAll("updateActiveEffect", this, u, options, game.user.id);
      return this;
    },
    async delete(options = {}) {
      return actor.deleteEmbeddedDocuments("ActiveEffect", [this.id], options);
    }
  };
  e._id = e.id;
  e.uuid = `${actor?.uuid}.ActiveEffect.${e.id}`;
  flagApi(e);
  return e;
}

function makeItem(actor, data) {
  const item = { documentName: "Item", id: data._id ?? randomID(), name: data.name, type: data.type, system: clone(data.system ?? {}), flags: clone(data.flags ?? {}), parent: actor };
  item._id = item.id;
  flagApi(item);
  item.toObject = () => clone({ _id: item.id, name: item.name, type: item.type, system: item.system, flags: item.flags });
  item.update = async (u) => {
    for (const [k, v] of Object.entries(u)) setProperty(item, k, clone(v));
    return item;
  };
  return item;
}

/**
 * A Cyberpunk RED character (or other actor type).
 * @param {object} data - { name, type, system } merged over a default character
 * @param {object[]} items - item data
 */
export function makeActor(data = {}, items = []) {
  const id = data._id ?? randomID();
  const actor = {
    documentName: "Actor",
    id,
    uuid: `Actor.${id}`,
    name: data.name ?? "Choom",
    type: data.type ?? "character",
    img: data.img ?? "icons/svg/mystery-man.svg",
    isOwner: true,
    hasPlayerOwner: data.hasPlayerOwner ?? true,
    flags: {},
    system: mergeObject(
      {
        stats: { body: { value: 6 }, will: { value: 5 }, ref: { value: 7 }, dex: { value: 6 }, move: { value: 5 }, int: { value: 5 }, luck: { value: 5, max: 5 }, emp: { value: 5, max: 5 } },
        derivedStats: { hp: { value: 40, max: 40 }, seriouslyWounded: 20, deathSave: { value: 6, penalty: 0, basePenalty: 0 }, humanity: { value: 50, max: 50 }, currentWoundState: "notWounded" },
        externalData: { currentArmorHead: { value: 11 }, currentArmorBody: { value: 11 } }
      },
      data.system ?? {},
      { inplace: false }
    ),
    effects: new Collection(),
    items: new Collection(),
    get statuses() {
      return new Set(this.effects.contents.flatMap((e) => [...e.statuses]));
    },
    get temporaryEffects() {
      return this.effects.contents.filter((e) => e.statuses.size || e.duration?.seconds);
    },
    testUserPermission: (user) => user.isGM || !!data.owners?.includes?.(user.id),
    getActiveTokens: () => [],
    async update(u, options = {}) {
      for (const [k, v] of Object.entries(u)) applyPath(this, k, v);
      this._setWoundState();
      Hooks.callAll("updateActor", this, u, options, game.user.id);
      return this;
    },
    _setWoundState() {
      const ds = this.system.derivedStats;
      ds.currentWoundState = ds.hp.value < 1 ? "mortallyWounded" : ds.hp.value < ds.seriouslyWounded ? "seriouslyWounded" : ds.hp.value < ds.hp.max ? "lightlyWounded" : "notWounded";
    },
    async createEmbeddedDocuments(type, list, options = {}) {
      const made = [];
      for (const d of list) {
        if (type === "ActiveEffect") {
          const e = makeEffect(this, d);
          if (Hooks.call("preCreateActiveEffect", e, d, options, game.user.id) === false) continue;
          this.effects.set(e.id, e);
          made.push(e);
          Hooks.callAll("createActiveEffect", e, options, game.user.id);
        } else {
          const item = makeItem(this, d);
          this.items.set(item.id, item);
          made.push(item);
          Hooks.callAll("createItem", item, options, game.user.id);
        }
      }
      await settle();
      return made;
    },
    async deleteEmbeddedDocuments(type, ids, options = {}) {
      const col = type === "ActiveEffect" ? this.effects : this.items;
      const gone = [];
      for (const id of ids) {
        const doc = col.get(id);
        if (!doc) continue;
        col.delete(id);
        gone.push(doc);
        Hooks.callAll(type === "ActiveEffect" ? "deleteActiveEffect" : "deleteItem", doc, options, game.user.id);
      }
      await settle();
      return gone;
    },
    async updateEmbeddedDocuments(type, updates, options = {}) {
      const col = type === "ActiveEffect" ? this.effects : this.items;
      for (const u of updates) {
        const doc = col.get(u._id);
        const { _id, ...rest } = u;
        await doc?.update(rest, options);
      }
      return updates;
    }
  };
  actor._setWoundState();
  flagApi(actor);
  for (const i of items) actor.items.set(i._id ?? randomID(), makeItem(actor, i));
  registry.set(actor.uuid, actor);
  game.actors.set(actor.id, actor);
  return actor;
}

/** Let fire-and-forget hook work (side effects started from hooks) finish. */
export async function settle(rounds = 6) {
  for (let i = 0; i < rounds; i++) await new Promise((r) => setTimeout(r, 0));
}

/**
 * A started combat with these actors, in order; the first one's Turn.
 * @returns combat with combatants (each with .actor, .token = null)
 */
export function makeCombat(actors, { round = 1, turn = 0 } = {}) {
  const id = randomID();
  const combatants = new Collection();
  const turns = actors.map((actor, i) => {
    const cb = { id: `cb${i}${id}`, actor, actorId: actor.id, name: actor.name, img: actor.img, initiative: 20 - i, hidden: false, defeated: false, token: null, tokenId: null, isOwner: true, flags: {},
      async update(u) {
        Object.assign(cb, u);
        return cb;
      },
      async setFlag(s, k, v) {
        cb.flags[s] ??= {};
        cb.flags[s][k] = v;
        return cb;
      } };
    combatants.set(cb.id, cb);
    return cb;
  });
  const combat = {
    id, round, turn, flags: {}, combatants, turns, scene: null, active: true,
    get started() {
      return this.round > 0;
    },
    get combatant() {
      return this.turns[this.turn] ?? null;
    },
    getFlag(s, k) {
      return this.flags?.[s]?.[k];
    },
    async setFlag(s, k, v) {
      this.flags[s] ??= {};
      this.flags[s][k] = v;
    }
  };
  game.combats.set(id, combat);
  return combat;
}

/** Register the module's settings, as its init does. */
export async function registerSettings() {
  const { Settings } = await import("../../scripts/settings.js");
  Settings.register();
  return Settings;
}

/**
 * Night City Messenger 2.1+, as far as the Holocall buttons use it: api v2 (features, calls.place,
 * directory.list, open.inbox) and game.nightcity's number lookup and phone launchers.
 * @param {object} [o] - { numbers: { actorId: number }, contacts: [{ id, actorId, number }], calls: false, refuse: "words" }
 * @returns {{ placed: [number, as][], opened: [actorId, options][], off: () => void }}
 */
export function fakeMessenger({ numbers = {}, contacts = [], calls = true, refuse = "" } = {}) {
  const placed = [];
  const opened = [];
  const v2 = {
    features: { has: (name) => name === "calls" && calls },
    calls: { place: async (number, as) => (placed.push([number, as]), refuse ? { ok: false, code: "FAILED", error: refuse } : { ok: true, data: { callId: `c${placed.length}`, emergency: false } }) },
    directory: { list: async () => (game.user.isGM ? { ok: true, data: contacts.map(({ id, actorId }) => ({ id, actorId })) } : { ok: false, code: "NOT_GM" }) },
    open: { inbox: async (actorId) => (opened.push([actorId, {}]), { ok: true, data: true }) }
  };
  modules.set("night-city-messenger", { id: "night-city-messenger", active: true, api: { v2 } });
  globalThis.game.nightcity = {
    messenger: { getNumber: (id) => numbers[id] ?? "" },
    callService: { numberOf: (id) => numbers[id] ?? "", numberOfContact: (id) => contacts.find((c) => c.id === id)?.number ?? "" },
    openInbox: (actorId, messageId, options) => opened.push([actorId, options]),
    openPhone: async () => opened.push([null, { filter: "calls" }])
  };
  return {
    placed,
    opened,
    off() {
      modules.delete("night-city-messenger");
      delete globalThis.game.nightcity;
    }
  };
}
