/**
 * Chat formatting the way Discord writes it, pure (tests import it):
 *   **bold**  *italic* _italic_  ***both***  __underline__  ~~strike~~  ||spoiler||
 *   `code`  ```code block```  > quote  >>> quote to the end  # ## ### headings  -# small text
 *   - lists  1. numbered lists (indent to nest)  [masked](https://links)  \*escaped\*
 * It reads what was typed, line breaks and all; typedOf() gets that back from what Foundry made of
 * it. HTML a player types, Foundry's enrichers (@UUID[...]{...}), inline rolls ([[...]] and the links
 * Foundry makes of them) and web addresses pass through untouched.
 */

const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
const escape = (s) => String(s).replace(/[&<>"]/g, (c) => ESC[c]);
/** Text that may hold entities already: only what could start a tag is escaped. */
const literal = (s) => s.replace(/</g, "&lt;");
/** Nothing in the element: it parts two characters Foundry would read together when it enriches the message. */
const PART = "<span></span>";
/** Code is shown, not run: Foundry would roll, link or look up what it finds in any text. */
const inert = (html) => html.replace(/\[(?=\[)/g, `[${PART}`).replace(/@(?=\w+\[)/g, `@${PART}`).replace(/:\/\//g, `:${PART}//`);

/** Around the number of a piece set aside (inline; a code block), which neither text nor a tag can hold. */
const MARK = "\u0000";
const BLOCK = "\u0001";

/** Set a piece aside (the placeholder survives formatting), to put back at the end. */
function stash(store, html, mark = MARK) {
  store.push(html);
  return `${mark}${store.length - 1}${mark}`;
}

/* -------------------------------------------- */
/*  What is set aside                           */
/* -------------------------------------------- */

const RE = {
  shrug: /¯\\_\(ツ\)_\/¯/y,
  escape: /\\([!-%'-/:-@[-`{-~])/y,
  code: /(`+)([\s\S]*?[^`])\1(?!`)/y,
  ticks: /`+/y,
  autolink: /<(https?:\/\/[^\s<>\u0000\u0001]+)>/iy,
  tag: /<(?:!--[^\u0000\u0001]*?--|\/?[a-z](?:"[^"\u0000\u0001]*"|'[^'\u0000\u0001]*'|[^'">\u0000\u0001])*)>/iy,
  roll: /\[\[.*?\]{2,3}(?:\{[^}]+\})?/y,
  enricher: /@\w+\[[^\]]*\](?:\{[^}]*\})?/y,
  link: /\[((?:\\[^\n]|[^[\]\n\\\u0000\u0001])+)\]\(\s*<?(https?:\/\/(?:[^\s()<>\u0000\u0001]|\([^\s()<>\u0000\u0001]*\))+)>?(?:\s+"([^"\n\u0000\u0001]*)")?\s*\)/iy,
  url: /https?:\/\/[^\s<\u0000\u0001]+/iy
};
/** Where one of those could start. */
const NEXT = /[\\`<[@¯]|https?:\/\//gi;

const at = (re, s, i) => {
  re.lastIndex = i;
  return re.exec(s);
};

/**
 * A tag that runs something: Foundry's server strips these from every message, but this HTML also
 * goes to modules (api.chat.format). Shown as text.
 */
function runs(tag) {
  const plain = tag.replace(/&#x([0-9a-f]+);?/gi, (m, n) => point(parseInt(n, 16))).replace(/&#(\d+);?/g, (m, n) => point(Number(n)))
    .replace(/&(?:tab|newline);/gi, "").replace(/&colon;/gi, ":");
  return /^<\/?(?:script|style|object|embed|base|meta|link|svg|math)\b/i.test(plain) || /[\s"'/]on\w+\s*=/i.test(plain) || /\ssrcdoc\s*=/i.test(plain)
    || /(?:javascript|vbscript|data:text\/html)[:;,]/i.test(plain.replace(/[\u0000-\u0020]+/g, ""));
}
const point = (n) => (n > 0 && n < 0x110000 ? String.fromCodePoint(n) : "");

const anchor = (url, label, title) => `<a href="${escape(url)}" target="_blank" rel="noopener nofollow"${title ? ` title="${escape(title)}"` : ""}>${label}</a>`;

/**
 * Where an address ends. Nothing in it is formatting, unless it closes what was opened before it:
 * **https://a.b/c** is a bold link, https://a.b/**c** is a link.
 */
function addressEnd(url, before) {
  let end = url.length;
  const open = (re) => (before.match(re)?.length ?? 0) % 2 === 1;
  const cut = (i) => {
    if (i > 8 && i < end) end = i;
  };
  if (open(/\|\|/g)) cut(url.indexOf("||"));
  if (open(/~~/g)) cut(url.indexOf("~~"));
  if (open(/\*\*/g)) cut(url.indexOf("**"));
  if (open(/(?<!\*)(?:\*\*)*\*(?![*\s])/g)) cut(url.indexOf("*"));
  if (open(/__/g)) cut(url.search(/__(?![\p{L}\p{N}_])/u));
  if (open(/(?<![\p{L}\p{N}_])(?:__)*_(?![_\s])/gu)) cut(url.search(/_(?![\p{L}\p{N}_])/u));
  return end;
}

/** Inline formatting: set aside what isn't formatted, left to right, then format the rest. */
function inline(text, ctx, links = true) {
  const { store } = ctx;
  let out = "";
  let i = 0;
  while (i < text.length) {
    NEXT.lastIndex = i;
    const next = NEXT.exec(text);
    if (!next) break;
    out += text.slice(i, next.index);
    i = next.index;
    let m;
    const keep = (html) => {
      out += stash(store, html);
      i += m[0].length;
    };
    switch (text[i]) {
      case "¯":
        if ((m = at(RE.shrug, text, i))) keep(m[0]);
        break;
      case "\\":
        // An escaped mark is literal.
        if ((m = at(RE.escape, text, i))) keep(escape(m[1]) + (/[@[]/.test(m[1]) ? PART : ""));
        break;
      case "`":
        if ((m = at(RE.code, text, i))) keep(`<code>${inert(escape(m[1].length > 1 ? m[2].replace(/^ (?=`)|(?<=`) $/g, "") : m[2])).replace(/\n/g, "<br>")}</code>`);
        else if ((m = at(RE.ticks, text, i))) keep(m[0]);
        break;
      case "<":
        if (links && (m = at(RE.autolink, text, i))) keep(anchor(m[1], escape(m[1])));
        else if ((m = at(RE.tag, text, i))) {
          // Foundry's link for an inline roll is one piece, its words included.
          const end = /^<a\s[^]*\binline-roll\b/i.test(m[0]) ? text.indexOf("</a>", i) : -1;
          if (end > 0) m = [text.slice(i, end + 4)];
          keep(runs(m[0]) ? escape(m[0]) : m[0]);
        }
        break;
      case "[":
        if ((m = at(RE.roll, text, i))) keep(ctx.roll(m[0]) ?? literal(m[0]));
        // An address as the label of a link somewhere else isn't masked (as in Discord).
        else if (links && (m = at(RE.link, text, i)) && m[1].trim() && !/https?:\/\//i.test(m[1])) keep(anchor(m[2], inline(m[1], ctx, false), m[3]));
        break;
      case "@":
        if ((m = at(RE.enricher, text, i))) keep(literal(m[0]));
        break;
      default:
        if (links && (m = at(RE.url, text, i))) {
          m = [m[0].slice(0, addressEnd(m[0], out))];
          keep(escape(m[0]));
        }
    }
    if (i === next.index) out += text[i++]; // nothing after all
  }
  return emphasis(out + text.slice(i));
}

/* -------------------------------------------- */
/*  Emphasis                                    */
/* -------------------------------------------- */

const EM = {
  spoiler: /\|\|([\s\S]+?)\|\|/y,
  strike: /~~([\s\S]+?)~~(?!_)/y,
  strong: /\*\*([\s\S]+?)\*\*(?!\*)/y,
  star: /\*(?=\S)((?:\*\*|\s+(?:[^\s*]|\*\*)|[^\s*])+?)\*(?!\*)/y,
  under: /__([\s\S]+?)__(?!_)/y,
  // Inside a word an underscore is an underscore.
  bar: /(?<![\p{L}\p{N}_])_(?!\s)((?:__|[^_])+?)(?<!\s)_(?![\p{L}\p{N}_])/uy
};
const EM_RULES = {
  "|": [[EM.spoiler, '<span class="ncm-spoiler" tabindex="0">', "</span>"]],
  "~": [[EM.strike, "<s>", "</s>"]],
  "*": [[EM.strong, "<strong>", "</strong>"], [EM.star, "<em>", "</em>"]],
  _: [[EM.under, "<u>", "</u>"], [EM.bar, "<em>", "</em>"]]
};

function emphasis(s) {
  let out = "";
  let i = 0;
  while (i < s.length) {
    const c = s[i];
    let best = null;
    for (const [re, open, close] of EM_RULES[c] ?? []) {
      const m = at(re, s, i);
      // Marks around nothing ("****", "____" to fill in) are just marks.
      if (!m || /^[\s*_~|]*$/.test(m[1])) continue;
      // 2*3*4 is maths.
      if (c === "*" && /\d/.test(s[i - 1] ?? "") && /\d/.test(s[i + m[0].length] ?? "")) continue;
      // The longer of two readings, as Discord has it; the double mark outside when they tie.
      if (!best || m[0].length > best.m[0].length) best = { m, open, close };
    }
    if (best) {
      out += best.open + emphasis(best.m[1]) + best.close;
      i += best.m[0].length;
    } else {
      out += c === "<" ? "&lt;" : c; // every real tag is set aside by now
      i++;
    }
  }
  return out;
}

/* -------------------------------------------- */
/*  Blocks                                      */
/* -------------------------------------------- */

const FENCE = /(?<!\\)```(?:([\w+.#-]+)\n)?\n*([^\n][\s\S]*?)\n*```/g;
const LINE = {
  rest: /^ *>>>(?: |$)/,
  quote: /^ *> /,
  more: /^ *>(?: |$)/,
  heading: /^(#{1,3}) +(\S.*)$/,
  small: /^-# +(\S.*)$/,
  item: /^(\s*)([-*]|\d{1,9}\.) +(\S.*)$/
};

/** Code blocks are set aside first: nothing in them is formatting. One in a quote waits for the quote. */
function fences(s, { store }) {
  const re = new RegExp(FENCE);
  let out = "";
  let from = 0;
  let m;
  while ((m = re.exec(s))) {
    if (LINE.more.test(s.slice(s.lastIndexOf("\n", m.index) + 1, m.index)) || LINE.rest.test(s.slice(s.lastIndexOf("\n", m.index) + 1, m.index))) {
      const eol = s.indexOf("\n", m.index);
      if (eol < 0) break;
      re.lastIndex = eol;
      continue;
    }
    const code = `<pre class="ncm-code"><code${m[1] ? ` data-lang="${escape(m[1])}"` : ""}>${inert(escape(m[2]))}</code></pre>`;
    out += s.slice(from, m.index) + stash(store, code, BLOCK);
    from = re.lastIndex;
  }
  return out + s.slice(from);
}

/** A list from its items: { indent, tag, start, text }. Two spaces deeper is a list in the item above. */
function list(items, ctx) {
  let html = "";
  let open = null;
  for (let i = 0; i < items.length;) {
    const item = items[i++];
    if (open !== item.tag) {
      if (open) html += `</${open}>`;
      html += item.tag === "ol" && item.start !== 1 ? `<ol start="${item.start}">` : `<${item.tag}>`;
      open = item.tag;
    }
    const inner = [];
    while (i < items.length && items[i].indent >= item.indent + 2) inner.push(items[i++]);
    html += `<li>${lines(item.text, ctx)}${inner.length ? list(inner, ctx) : ""}</li>`;
  }
  return html + (open ? `</${open}>` : "");
}

/** Lines of text, as HTML. A code block brings its own line breaks. */
const lines = (text, ctx) => inline(text.replace(/\n?(\u0001\d+\u0001)\n?/g, "$1"), ctx).replace(/\n/g, "<br>");

function blocks(text, ctx, quotes = true) {
  const all = fences(text, ctx).split("\n");
  let html = "";
  let para = [];
  const flush = (more = true) => {
    if (!para.length) return;
    // An empty line before a block shows; the line break the block makes anyway isn't doubled.
    html += lines(para.join("\n"), ctx) + (more && !para.at(-1).trim() ? "<br>" : "");
    para = [];
  };
  for (let i = 0; i < all.length; i++) {
    const line = all[i];
    let m;
    if (quotes && LINE.rest.test(line)) {
      flush();
      const rest = [line.replace(LINE.rest, ""), ...all.slice(i + 1)];
      if (!rest[0]) rest.shift();
      return `${html}<blockquote class="ncm-quote">${blocks(rest.join("\n"), ctx, false)}</blockquote>`;
    }
    if (quotes && LINE.quote.test(line)) {
      flush();
      // Consecutive quoted lines make one quote; the first line without the mark is out of it.
      const quoted = [line.replace(LINE.quote, "")];
      while (i + 1 < all.length && LINE.more.test(all[i + 1])) quoted.push(all[++i].replace(LINE.more, ""));
      html += `<blockquote class="ncm-quote">${blocks(quoted.join("\n"), ctx, false)}</blockquote>`;
    } else if ((m = line.match(LINE.heading))) {
      flush();
      const h = `h${m[1].length + 2}`;
      html += `<${h} class="ncm-h">${lines(m[2], ctx)}</${h}>`;
    } else if ((m = line.match(LINE.small))) {
      flush();
      html += `<small class="ncm-sub">${lines(m[1], ctx)}</small>`;
    } else if (LINE.item.test(line)) {
      flush();
      const items = [];
      for (; i < all.length; i++) {
        if ((m = all[i].match(LINE.item))) items.push({ indent: m[1].replace(/\t/g, "    ").length, tag: /\d/.test(m[2]) ? "ol" : "ul", start: parseInt(m[2], 10), text: m[3] });
        else if (/^(?: {2,}|\t)\s*\S/.test(all[i])) items.at(-1).text += `\n${all[i].trim()}`; // the item goes on
        else break;
      }
      i--;
      html += list(items, ctx);
    } else {
      para.push(line);
    }
  }
  flush(false);
  return html;
}

/* -------------------------------------------- */
/*  In and out                                  */
/* -------------------------------------------- */

/** Foundry's results for the rolls in a text, each given out once: [{ typed, html }]. */
function roller(rolls) {
  const left = [...(rolls ?? [])];
  return (typed) => {
    const i = left.findIndex((r) => r.typed === typed);
    return i < 0 ? null : left.splice(i, 1)[0].html;
  };
}

/**
 * Format a chat message.
 * @param {string} text - what the player typed (may hold HTML)
 * @param {object} [options]
 * @param {{ typed: string, html: string }[]} [options.rolls] - what Foundry made of its inline rolls
 * @returns {string} HTML
 */
export function format(text, { rolls } = {}) {
  const ctx = { store: [], roll: roller(rolls) };
  const html = blocks(String(text ?? "").replace(/[\u0000\u0001]/g, "").replace(/\r\n?/g, "\n"), ctx);
  // Put the pieces back (one may hold others: a link its label's).
  const back = (s) => s.replace(/([\u0000\u0001])(\d+)\1/g, (x, mark, k) => back(ctx.store[Number(k)]));
  return back(html);
}

/** A message with no formatting, as Foundry would post it. */
export function unformatted(text, { rolls } = {}) {
  const roll = roller(rolls);
  return String(text ?? "").replace(/\r\n?/g, "\n").replace(ROLLS, (m) => roll(m) ?? m).replace(/\n/g, "<br>");
}

/** Does this text use any of the formatting (so a plain message is left exactly as typed)? */
export function hasFormatting(text) {
  const s = String(text ?? "");
  return /\*|__|~~|\|\||`|\\[!-/:-@[-`{-~]|^ *>|^#{1,3} |^-# |^\s*- |^\s*\d+\. |\]\(\s*<?https?:|<https?:|https?:\/\/\S*&/im.test(s) || /(^|[^\p{L}\p{N}])_\S/u.test(s);
}

/** The inline rolls Foundry turns into links as a message is made. */
export const ROLLS = /\[\[.*?\]{2,3}(?:\{[^}]+\})?/g;
/** Foundry's talking commands: what comes before the words. */
const TALKING = /^\/(?:(?:ic|ooc|em(?:ote)?|me|reply|gm|players) |w(?:hisper)?\s(?:\[[^\]]+\]|\S+)\s*)/i;

/**
 * What was typed, from a message about to be made. By then Foundry has made the line breaks <br>, the
 * inline rolls links with their results, and put an emote's speaker in front.
 * @param {string} content - the message's content
 * @param {string} [typed] - what was in the chat box
 * @returns {{ raw: string, rolls: { typed: string, html: string }[] }} the words (an emote's with its
 *   speaker), and what each roll in them came to
 */
export function typedOf(content, typed) {
  const html = String(content ?? "");
  const body = String(typed ?? "").trim().replace(/\r\n?/g, "\n").replace(TALKING, "");
  if (body) {
    const exprs = body.match(ROLLS) ?? [];
    const parts = body.split(ROLLS).map((p) => p.replace(/\n/g, "<br>").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    const m = html.match(new RegExp(`^([\\s\\S]*?)${parts.join("([\\s\\S]*?)")}$`));
    if (m) return { raw: m[1] + body, rolls: exprs.map((t, i) => ({ typed: t, html: m[i + 2] })).filter((r) => r.html !== r.typed) };
  }
  // Something else changed it on the way.
  return { raw: html.replace(/<br\s*\/?>/gi, "\n"), rolls: [] };
}
