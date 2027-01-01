// Foundry's stoppable hooks (`Hooks.call`): the first handler that returns `false` ends the hook for
// everyone after it and cancels what was about to happen. An arrow without braces returns whatever
// its expression comes to, so `() => on && draw()` stops canvasReady for other modules the day the
// setting is off. `npm run check` flags those; one that means to cancel says so in a comment holding
// "may cancel" on its line or the line above.

/** The hooks Foundry 13.351, Cyberpunk RED and the modules we listen to run with Hooks.call. */
export const STOPPABLE = new RegExp(`^(?:${[
  "pre[A-Z]\\w*", "canvasReady", "configureCanvasEnvironment", "dropCanvasData", "dropActorSheetData", "dropRollTableSheetData",
  "hotbarDrop", "hotReload", "chatInput", "chatMessage", "chatBubble", "chatBubbleHTML", "applyActiveEffect", "dealCards", "passCards",
  "returnCards", "paste[A-Z]\\w*", "activateNote", "modifyTokenAttribute", "triggerTile", "setupTile\\w*", "item-piles-pre\\w+", ".*\\.preSeat"
].join("|")})$`);

/** Where the bracket opened just before `i` closes, and the top-level commas in it: strings, templates and comments skipped. */
function args(text, i) {
  const out = [];
  let depth = 0;
  let start = i;
  for (; i < text.length; i++) {
    const c = text[i];
    if (c === '"' || c === "'" || c === "`") {
      for (i++; i < text.length && text[i] !== c; i++) if (text[i] === "\\") i++;
    } else if (c === "/" && text[i + 1] === "/") {
      i = text.indexOf("\n", i);
      if (i < 0) break;
    } else if (c === "/" && text[i + 1] === "*") i = text.indexOf("*/", i) + 1;
    else if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) {
      if (!depth--) {
        out.push(text.slice(start, i));
        return out;
      }
    } else if (c === "," && !depth) {
      out.push(text.slice(start, i));
      start = i + 1;
    }
  }
  return out;
}

const strings = (s) => [...s.matchAll(/(["'`])((?:\\.|(?!\1).)*)\1/g)].map((m) => m[2].replace(/\$\{[^}]*\}/g, "x"));

/** The hook names a listener's first argument stands for: written out, or a loop's list. */
function names(text, at, first) {
  if (/^["'`]/.test(first)) return strings(first);
  if (/\bCompat\.chatRenderHook$/.test(first)) return [];
  const loop = [...text.slice(0, at).matchAll(new RegExp(`\\bfor \\(const ${first.replace(/\W/g, "\\$&")} of `, "g"))].at(-1);
  if (!loop) return [];
  const list = args(text, loop.index + loop[0].length).join(",").trim();
  if (!/^\w+$/.test(list)) return strings(list);
  const def = text.match(new RegExp(`\\bconst ${list} = \\[`));
  return def ? strings(args(text, def.index + def[0].length).join(",")) : [];
}

/** Does this handler return the value of an expression (an arrow without braces), or can't it be told from here? */
function leaks(fn) {
  const f = fn.trim();
  if (/^(?:async\b|function\b)/.test(f)) return false;
  let rest = null;
  if (f.startsWith("(")) rest = f.slice(args(f, 1).join(",").length + 2);
  else rest = f.match(/^\w+(\s*=>[\s\S]*)$/)?.[1] ?? null;
  const body = rest?.match(/^\s*=>\s*([\s\S]*)$/)?.[1];
  return body === undefined ? true : !body.startsWith("{");
}

/** The listeners in a script that may stop a hook without meaning to: [{ line, hooks }]. */
export function stoppers(text) {
  const out = [];
  const lines = text.split("\n");
  for (const m of text.matchAll(/\b(?:Hooks\.(?:on|once)|Compat\.onPreMove)\(/g)) {
    const a = args(text, m.index + m[0].length);
    const pre = m[0].startsWith("Compat");
    const hooks = pre ? ["preMoveToken"] : names(text, m.index, (a[0] ?? "").trim()).filter((n) => STOPPABLE.test(n));
    const fn = a[pre ? 0 : 1];
    if (!hooks.length || !fn || !leaks(fn)) continue;
    const line = text.slice(0, m.index).split("\n").length;
    if (/^\s*(?:\*|\/\/)/.test(lines[line - 1])) continue;
    if (/\/\/.*may cancel/.test(`${lines[line - 2] ?? ""}\n${lines[line - 1]}`)) continue;
    out.push({ line, hooks });
  }
  return out;
}
