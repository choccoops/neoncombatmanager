import { MODULE_ID, LANG } from "./constants.js";
import { L } from "./util.js";

/**
 * Who may ask the GM's client to do what. A player's request runs there with the GM's permissions,
 * where `isOwner` is true of everything: so the asker is always looked up by the id Foundry's server
 * gives, and held to their own ownership.
 *
 * A request about something the asker owns goes through. One that reaches someone else's character
 * names why (`by`: the attack card, the quickhack's Netrunner...), and the feature it belongs to has
 * registered the rule that checks it here. Anything else is refused, and the GM's console says so.
 *
 * What the rules read from a player's own character or card is as good as that player's word: Foundry
 * lets an owner write both. They keep a request to what that character could do, not to honest dice.
 */
export const Rights = {
  rules: new Map(),

  user: (id) => game.users?.get?.(id) ?? null,

  /** Is this user a GM, or an owner of a document (a token or combatant: of its actor)? An unknown user is neither. */
  may(userId, doc) {
    const user = this.user(userId);
    if (!user || !doc) return false;
    if (user.isGM) return true;
    const d = doc.document ?? doc;
    const held = d.actor?.testUserPermission ? d.actor : d;
    return !!held.testUserPermission?.(user, "OWNER");
  },

  /** What a feature allows: fn(userId, by, target, ask) => boolean, on the GM's client. */
  rule(why, fn) {
    this.rules.set(why, fn);
  },

  /** May this user have this done to `target`: theirs, or as the rule of `by.why` has it. */
  async allows(userId, target, by = null, ask = {}) {
    if (this.may(userId, target)) return true;
    const fn = by?.why && this.user(userId) ? this.rules.get(by.why) : null;
    try {
      return !!fn && !!(await fn(userId, by, target, ask));
    } catch (err) {
      console.warn(`${MODULE_ID} | rights: ${by.why}`, err);
      return false;
    }
  },

  /** Refuse a request: the GM's console has who and what, the asker a plain message. */
  deny(userId, action, detail = "") {
    console.warn(`${MODULE_ID} | refused ${action} from ${this.user(userId)?.name ?? userId ?? "?"}${detail ? `: ${detail}` : ""}`);
    throw new Error(L(`${LANG}.Error.NotAllowed`));
  },

  /** A chat card this user could be acting from: theirs or a GM's, and not whispered past them. */
  card(userId, id) {
    const message = id ? game.messages?.get?.(id) : null;
    if (!message) return null;
    const author = message.author?.id ?? message.author ?? null;
    if (this.user(userId)?.isGM || author === userId) return message;
    return !message.whisper?.length || message.whisper.includes(userId) ? message : null;
  },

  /** An attack or damage card of Neon Arsenal's whose attacker is this user's: its flags, or null. */
  attack(userId, id) {
    const message = this.card(userId, id);
    const a = message?.flags?.[MODULE_ID]?.arsenal;
    return a && (this.user(userId)?.isGM || this.may(userId, this.attacker(a, message))) ? a : null;
  },

  /** The attacker of an arsenal card: their token's own actor (an unlinked one has its own), else the world's. */
  attacker(a, message = null) {
    const scene = game.scenes?.get?.(message?.speaker?.scene) ?? globalThis.canvas?.scene;
    const token = a?.tokenId ? scene?.tokens?.get?.(a.tokenId) ?? null : null;
    return token?.actor && (token.actor.id === a.actorId || token.actorId === a.actorId) ? token.actor : game.actors?.get?.(a?.actorId) ?? null;
  },

  /**
   * The buttons a card of this module's carries: [{ action, ...data }], read from its own HTML. A card a
   * GM posted says what was really asked (the DV, the attack it answers), whatever the click claims.
   */
  buttons(message) {
    if (!message?.flags?.[MODULE_ID]?.card) return [];
    const plain = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#x?0*(?:39|27);/g, "'").replace(/&#x3D;/gi, "=").replace(/&amp;/g, "&");
    return [...String(message.content ?? "").matchAll(/<button\b[^>]*>/gi)].map(([tag]) => {
      const data = {};
      for (const [, k, v] of tag.matchAll(/\bdata-([\w-]+)="([^"]*)"/g)) data[k.replace(/-(\w)/g, (m, c) => c.toUpperCase())] = plain(v);
      return { ...data, action: data.ncmAction ?? "" };
    }).filter((b) => b.action);
  },

  /** The button a GM's card offers for this action (and these data), or null. */
  offered(userId, id, action, match = {}) {
    const message = this.card(userId, id);
    const author = message?.author?.id ?? message?.author;
    if (!message || !this.user(author)?.isGM) return null;
    return this.buttons(message).find((b) => b.action === action && Object.entries(match).every(([k, v]) => String(b[k] ?? "") === String(v ?? ""))) ?? null;
  }
};
