/** Neon Chat: formatting, commands, merging, the Adventure Log's parsing, portraits and the stage. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeActor, registerSettings, asGM, testUsers, twoClients, chat, notes, missingKeys } from "./helpers/foundry.mjs";

const Settings = await registerSettings();
const { format, hasFormatting } = await import("../scripts/chat/format.js");
const { Commands, parse, matching } = await import("../scripts/chat/commands.js");
const { Chat, merges } = await import("../scripts/chat/chat.js");
const { parseLog, entryHtml } = await import("../scripts/chat/log.js");
const { portraitOf } = await import("../scripts/chat/portraits.js");
const { Stage, castChange, readTime, lineOf, figureClass, textOf, MOODS } = await import("../scripts/chat/stage.js");
const { Socket } = await import("../scripts/socket.js");
Chat.registerSocket();

const { player } = testUsers;

/* ---------------------------------------- */
/*  Formatting                              */
/* ---------------------------------------- */

test("Discord formatting: bold, italic, underline, strike, spoilers, code, quotes, headings, lists, links", () => {
  assert.equal(format("**bold** *it* _it_ ***both***"), "<strong>bold</strong> <em>it</em> <em>it</em> <strong><em>both</em></strong>");
  assert.equal(format("__u__ ~~s~~ ||secret||"), '<u>u</u> <s>s</s> <span class="ncm-spoiler" tabindex="0">secret</span>');
  assert.equal(format("`**raw**`"), "<code>**raw**</code>", "nothing formats inside code");
  assert.equal(format("```js\nif (a < b) {}\n```"), '<pre class="ncm-code"><code data-lang="js">if (a &lt; b) {}</code></pre>');
  assert.equal(format("> one\n> two\nthree"), '<blockquote class="ncm-quote">one<br>two</blockquote>three');
  assert.equal(format(">>> all\nof it"), '<blockquote class="ncm-quote">all<br>of it</blockquote>');
  assert.equal(format("# Big\n-# small"), '<h3 class="ncm-h">Big</h3><small class="ncm-sub">small</small>');
  assert.equal(format("- a\n- b\n1. c"), "<ul><li>a</li><li>b</li></ul><ol><li>c</li></ol>");
  assert.equal(format("[The Afterlife](https://example.com/x_y)"), '<a href="https://example.com/x_y" target="_blank" rel="noopener nofollow">The Afterlife</a>');
  assert.equal(format("line one\nline two"), "line one<br>line two");
});

test("formatting leaves alone what isn't formatting: words with underscores, maths, HTML, enrichers, inline rolls, escapes", () => {
  assert.equal(format("snake_case_name 2*3*4"), "snake_case_name 2*3*4");
  assert.equal(format('<span class="x_y">*hi*</span>'), '<span class="x_y"><em>hi</em></span>');
  assert.equal(format("@UUID[Actor.a_b]{Rogue_x} [[/r 2d6*2]]"), "@UUID[Actor.a_b]{Rogue_x} [[/r 2d6*2]]");
  assert.equal(format('<a class="inline-roll roll" data-tooltip="2d6*2">*7*</a>'), '<a class="inline-roll roll" data-tooltip="2d6*2">*7*</a>');
  assert.equal(format("\\*not italic\\*"), "*not italic*");
  assert.equal(hasFormatting("just talking"), false);
  assert.equal(hasFormatting("so **loud**"), true);
});

/* ---------------------------------------- */
/*  Commands                                */
/* ---------------------------------------- */

test("commands: parsing, matching, roles, and what a callback sends", async () => {
  Commands.list.clear();
  Commands.registerCore();
  const seen = [];
  Commands.register({ name: "/Shout", aliases: ["/sh", "!"], description: "Shout it", callback: (c, p) => (seen.push(p), { content: p.toUpperCase() }) });
  Commands.register({ name: "/boss", requiredRole: "GAMEMASTER", callback: () => ({}) });
  Commands.register({ name: "/pass", callback: () => null });
  const cmds = [...Commands.list.values()];
  assert.equal(parse("/sh  hello there", cmds).parameters, "hello there");
  assert.equal(parse("!now", cmds).command.name, "/shout", "a one-character alias needs no space");
  assert.deepEqual(matching("/r", cmds).map((c) => c.name).slice(0, 2), ["/roll", "/reply"]);
  const before = chat.length;
  assert.equal(Commands.handle(null, "/shout run", { speaker: { alias: "Vee" } }), false);
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(chat.at(-1).content, "RUN");
  assert.equal(chat.at(-1).speaker.alias, "Vee", "merged over the message data");
  assert.equal(chat.length, before + 1);
  assert.equal(Commands.handle(null, "/pass x", {}), true, "null: Foundry handles it");
  assert.equal(Commands.handle(null, "/roll 1d10", {}), true, "Foundry's own commands are Foundry's");
  asGM(false);
  assert.equal(Commands.handle(null, "/boss", {}), false);
  assert.match(notes.at(-1)[1], /can't use \/boss/);
  assert.equal(Commands.available().some((c) => c.name === "/boss"), false, "not in a player's menu");
  asGM(true);
});

test("Chat Commander's game.chatCommands is there without it; this module's commands are registered", async () => {
  delete game.chatCommands;
  Commands.list.clear();
  await Chat.ready();
  assert.equal(typeof game.chatCommands.register, "function");
  for (const n of ["/log", "/archive", "/plot", "/cond", "/stage", "/as", "/mood", "/narrate", "/curtain", "/director"]) assert.ok(Commands.list.has(n), n);
  assert.ok(Commands.list.get("/roll").core);
});

/* ---------------------------------------- */
/*  Sending and the log                     */
/* ---------------------------------------- */

test("a typed message is marked and formatted on its way out; rolls and cards aren't", () => {
  const make = (data) => ({ ...data, flags: data.flags ?? {}, rolls: data.rolls ?? [], updateSource(u) {
    for (const [k, v] of Object.entries(u)) {
      if (k.startsWith("flags.")) {
        const [, scope, key] = k.split(".");
        (this.flags[scope] ??= {})[key] = v;
      } else this[k] = v;
    }
  } });
  Chat.onChatMessage(null, "**on my way**", {});
  const m = make({ content: "**on my way**" });
  Chat.onPreCreate(m, {}, {}, game.user.id);
  assert.equal(m.content, "<strong>on my way</strong>");
  assert.deepEqual(m.flags["cpr-neon-combat-manager"], { chat: true, raw: "**on my way**" });
  // Foundry's /ooc still counts as typed.
  Chat.onChatMessage(null, "/ooc *brb*", {});
  const ooc = make({ content: "*brb*" });
  Chat.onPreCreate(ooc, {}, {}, game.user.id);
  assert.equal(ooc.content, "<em>brb</em>");
  // Not typed here: left alone.
  const card = make({ content: "**x**" });
  Chat.onPreCreate(card, {}, {}, game.user.id);
  assert.equal(card.content, "**x**");
});

test("merging: the same speaker, typed, the same audience, a few minutes apart", () => {
  const msg = (o) => ({ flags: { "cpr-neon-combat-manager": { chat: true } }, rolls: [], author: { id: "u1" }, speaker: { alias: "Vee" }, whisper: [], timestamp: 0, ...o });
  assert.equal(merges(msg({}), msg({ timestamp: 60000 })), true);
  assert.equal(merges(msg({}), msg({ timestamp: 600000 })), false, "too far apart");
  assert.equal(merges(msg({}), msg({ speaker: { alias: "Hazel" } })), false);
  assert.equal(merges(msg({}), msg({ whisper: ["gm1"] })), false);
  assert.equal(merges(msg({ flags: {} }), msg({})), false, "a card or roll doesn't merge");
});

test("the Adventure Log reads events and quotes", () => {
  assert.deepEqual(parseLog("The van blew up"), { quote: false, source: "", text: "The van blew up" });
  assert.deepEqual(parseLog("e Rogue paid up"), { quote: false, source: "", text: "Rogue paid up" });
  assert.deepEqual(parseLog('q "Johnny Silverhand" Wake up, Samurai'), { quote: true, source: "Johnny Silverhand", text: "Wake up, Samurai" });
  assert.deepEqual(parseLog("quote Rogue Pay me"), { quote: true, source: "Rogue", text: "Pay me" });
  assert.equal(entryHtml(parseLog("q Rogue <b>Pay</b>"), "Vee", "2070-01-01 21:00"),
    '<p class="ncm-log-entry"><span class="ncm-log-time">[2070-01-01 21:00]</span> <span class="ncm-log-who">(Vee)</span> Rogue said: “&lt;b&gt;Pay&lt;/b&gt;”</p>');
});

test("portraits: the token's art or the actor's; a player out of character gets their avatar", () => {
  const vee = makeActor({ name: "Vee", img: "vee.png" });
  vee.prototypeToken = { texture: { src: "vee-token.png" } };
  assert.equal(portraitOf({ speaker: { actor: vee.id } }, "token"), "vee-token.png");
  assert.equal(portraitOf({ speaker: { actor: vee.id } }, "actor"), "vee.png");
  assert.equal(portraitOf({ speaker: {}, author: { avatar: "me.png" } }), "me.png");
});

/* ---------------------------------------- */
/*  The stage                               */
/* ---------------------------------------- */

test("the cast: characters alternate sides, change expression, turn, and leave", () => {
  let cast = castChange([], { op: "add", actorId: "a", name: "Vee" });
  cast = castChange(cast, { op: "add", actorId: "b", name: "Rogue" });
  cast = castChange(cast, { op: "add", actorId: "c", name: "Hazel" });
  assert.deepEqual(cast.map((c) => c.side), ["left", "right", "left"]);
  assert.equal(castChange(cast, { op: "add", actorId: "a" }).length, 3, "once");
  cast = castChange(cast, { op: "mood", actorId: "b", mood: "angry" });
  assert.equal(cast[1].mood, "angry");
  assert.equal(castChange(cast, { op: "mood", actorId: "b", mood: "bored" })[1].mood, "angry", "only known expressions");
  assert.equal(castChange(cast, { op: "flip", actorId: "a" })[0].flip, true);
  assert.equal(castChange(cast, { op: "side", actorId: "a" })[0].side, "right");
  assert.deepEqual(castChange(cast, { op: "remove", actorId: "b" }).map((c) => c.id), ["a", "c"]);
  assert.deepEqual(castChange(cast, { op: "clear" }), []);
  assert.ok(readTime("hi") >= 5000 && readTime("x".repeat(1000)) <= 20000);
  assert.ok("thinking" in MOODS);
});

test("staging: players put their own characters on; speaking as one makes what you type theirs", async () => {
  const vee = makeActor({ name: "Vee", owners: [player.id] });
  const rogue = makeActor({ name: "Rogue", hasPlayerOwner: false });
  await Settings.set("stageCast", { cast: [] });
  await Socket.handlers.get("stageSet")({ op: "add", actorId: vee.id }, player.id);
  await assert.rejects(Socket.handlers.get("stageSet")({ op: "add", actorId: rogue.id }, player.id), /isn't yours/);
  await assert.rejects(Socket.handlers.get("stageSet")({ op: "clear" }, player.id), /isn't yours/, "only the GM clears the stage");
  assert.deepEqual(Stage.cast.map((c) => [c.name, c.side]), [["Vee", "left"]]);
  Stage.speakAs(vee.id);
  assert.deepEqual(Stage.speakerFor({}), { speaker: { scene: null, token: null, actor: vee.id, alias: "Vee" } });
  const data = { speaker: { alias: "Player" } };
  Chat.onChatMessage(null, "Let's go", data);
  assert.equal(data.speaker.actor, vee.id, "the chat box speaks as Vee");
  // Their line goes up on stage; out of character doesn't.
  Stage.onMessage({ visible: true, speaker: { actor: vee.id }, content: "<em>Let's go</em>", style: 2, flags: {} });
  assert.equal(Stage.lines.get(vee.id).text, "Let's go");
  Stage.lines.clear();
  Stage.onMessage({ visible: true, speaker: { actor: vee.id }, content: "brb", style: 1, flags: {} });
  assert.equal(Stage.lines.size, 0);
  Stage.speakAs(null);
  for (const l of Stage.lines.values()) clearTimeout(l.timer);
  await Settings.set("stageCast", { cast: [] });
  assert.equal(missingKeys.size, 0, [...missingKeys].join(", "));
});

test("speak as: yourself, or a character of yours in this scene (by their token) or on stage", async () => {
  const vee = makeActor({ name: "Vee" });
  const mook = makeActor({ name: "Ganger", type: "mook" });
  const ice = makeActor({ name: "Hellhound", type: "blackIce" });
  const tokens = [
    { id: "t1", actorId: vee.id, name: "Vee (masked)" },
    { id: "t2", actorId: mook.id, name: "Ganger" },
    { id: "t3", actorId: mook.id, name: "Ganger" },
    { id: "t4", actorId: ice.id, name: "Hellhound" }
  ];
  game.scenes.viewed = { id: "s1", tokens };
  try {
    assert.deepEqual(Stage.speakOptions().map((o) => o.name), ["Ganger", "Vee (masked)"], "characters and mooks, once each, by their token's name");
    Stage.speakAs("me");
    assert.deepEqual(Stage.speakerFor(), { speaker: { scene: null, token: null, actor: null, alias: game.user.name } });
    Stage.speakAs(vee.id);
    assert.deepEqual(Stage.speakerFor(), { speaker: { scene: "s1", token: "t1", actor: vee.id, alias: "Vee (masked)" } });
    const data = { speaker: {} };
    Chat.onChatMessage(null, "On my way", data);
    assert.equal(data.speaker.token, "t1");
    Stage.speakAs(null);
    assert.equal(Stage.speakerFor(), null, "nothing picked: Foundry decides");
  } finally {
    delete game.scenes.viewed;
    Stage.speakAs(null);
  }
});

test("stage mode: the GM's switch, kept as the cast changes, back on after the curtain", async () => {
  const vee = makeActor({ name: "Vee", owners: [player.id] });
  const set = Socket.handlers.get("stageSet");
  await Settings.set("stageCast", { cast: [] });
  assert.equal(Stage.focus, true, "on by default");
  await assert.rejects(set({ op: "focus", value: false }, player.id), /isn't yours/, "the GM's call");
  await set({ op: "focus", value: false }, game.user.id);
  await set({ op: "add", actorId: vee.id }, player.id);
  assert.equal(Stage.focus, false, "adding someone keeps it");
  assert.equal(Stage.active, true);
  await set({ op: "clear" }, game.user.id);
  assert.equal(Stage.focus, true);
  assert.equal(Stage.active, false);
});

/* ---------------------------------------- */
/*  From the chat box to the log            */
/* ---------------------------------------- */

const ID = "cpr-neon-combat-manager";
const ROLL = (n) => `<a class="inline-roll inline-result"><i class="fa-solid fa-dice-d20"></i>${n}</a>`;
let rolled = 0;

/** What Foundry 13's ChatLog#processMessage does with talk, as far as it matters here; `speaker`: whoever its getSpeaker finds. */
async function type(text, speaker = { alias: game.user.name }) {
  const data = { speaker, user: game.user.id };
  text = text.trim();
  if (Chat.onChatMessage(null, text, data) === false) {
    await new Promise((r) => setTimeout(r, 0));
    return null;
  }
  const m = text.match(/^\/(ic|ooc|em(?:ote)?|me) ([^]*)/i);
  const cmd = m ? m[1].toLowerCase().replace(/^(em|me)$/, "emote") : data.speaker.token ? "ic" : "ooc";
  if (cmd !== "ooc" && !(data.speaker.actor || data.speaker.token)) throw new Error("You cannot chat in-character without an identified speaker");
  data.content = (m ? m[2] : text).replace(/\n/g, "<br>");
  data.style = { ooc: 1, ic: 2, emote: 3 }[cmd];
  if (cmd === "emote") data.content = `${data.speaker.alias} ${data.content}`;
  if (cmd === "ooc") delete data.speaker;
  data.content = data.content.replace(/\[\[.*?\]\]/g, () => ROLL(++rolled));
  const message = await ChatMessage.create({ ...data, flags: {} });
  message.updateSource = (u) => {
    for (const [k, v] of Object.entries(u)) foundry.utils.setProperty(message, k, v);
  };
  message.isAuthor = true;
  Chat.onPreCreate(message, data, {}, game.user.id);
  Stage.onMessage(message);
  return message;
}

/** Someone edits a message: what the box shows, and what they make of it. */
async function editTo(message, change) {
  let shown;
  const { DialogV2 } = foundry.applications.api;
  const prompt = DialogV2.prompt;
  DialogV2.prompt = async ({ content }) => {
    shown = content.match(/<textarea[^>]*>([^]*)<\/textarea>/)[1].replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
    return change(shown);
  };
  try {
    await Chat.edit(message);
  } finally {
    DialogV2.prompt = prompt;
  }
  return shown;
}

const curtain = async () => {
  Stage.speakAs(null);
  await Settings.set("stageCast", { cast: [] });
  Stage.render();
  for (const l of Stage.lines.values()) clearTimeout(l.timer);
  Stage.lines.clear();
};

test("blocks typed over several lines are formatted as they were typed", async () => {
  assert.equal((await type("- item one\n- item two")).content, "<ul><li>item one</li><li>item two</li></ul>");
  assert.equal((await type("> q1\n> q2\nafter")).content, '<blockquote class="ncm-quote">q1<br>q2</blockquote>after');
  assert.equal((await type("```\ncode **x**\n  more\n```")).content, '<pre class="ncm-code"><code>code **x**\n  more</code></pre>');
  assert.equal((await type("plain\nlines")).content, "plain<br>lines", "no formatting: as Foundry made it");
});

test("editing shows what was typed, and formats it once", async () => {
  const typed = "**a** <b>&amp;</b>\n- b\n- `c < d`\n\nend";
  const m = await type(typed);
  const before = m.content;
  assert.equal(await editTo(m, (t) => t), typed);
  assert.equal(m.flags[ID].edited, undefined, "nothing changed");
  await editTo(m, (t) => `${t}!`);
  assert.equal(m.content, `${before}!`);
  assert.equal(m.flags[ID].edited, true);
  assert.equal(await editTo(m, (t) => t), `${typed}!`, "and again");
  await editTo(m, () => "two\nlines");
  assert.equal(m.content, "two<br>lines", "without formatting too");
  await editTo(m, () => " ");
  assert.equal(m.content, "two<br>lines", "emptied: left as it was");
});

test("editing keeps the inline rolls a message had, and rolls new ones once", async () => {
  const m = await type("*got* [[1d10]] and [[1d10]]");
  const [a, b] = [ROLL(rolled - 1), ROLL(rolled)];
  assert.equal(m.content, `<em>got</em> ${a} and ${b}`);
  const { TextEditor } = foundry.applications.ux;
  const enrich = TextEditor.implementation.enrichHTML;
  TextEditor.implementation.enrichHTML = async () => ROLL("new");
  try {
    assert.equal(await editTo(m, (t) => `${t}, [[1d6]]`), "*got* [[1d10]] and [[1d10]]");
    assert.equal(m.content, `<em>got</em> ${a} and ${b}, ${ROLL("new")}`);
    await editTo(m, () => "nothing");
    await editTo(m, () => "*got* [[1d10]]");
    assert.equal(m.content, `<em>got</em> ${a}`, "taken out and put back: the same roll");
  } finally {
    TextEditor.implementation.enrichHTML = enrich;
  }
});

test("a line that starts with a document link is talk like any other", async () => {
  const m = await type("@UUID[Actor.x]{Rogue} *pays*");
  assert.equal(m.content, "@UUID[Actor.x]{Rogue} <em>pays</em>");
  assert.equal(m.flags[ID].chat, true);
});

test("/as: lines and emotes come from who you speak as, with a token on the scene or without", async () => {
  await curtain();
  const claw = makeActor({ name: "Tyger Claw Tyger" });
  const van = makeActor({ name: "Old Van", type: "vehicle" });
  await Stage.add([claw, van], { speak: false });
  game.scenes.viewed = { id: "s1", tokens: [{ id: "t1", actorId: claw.id, name: "Tyger" }] };
  try {
    await assert.rejects(type("/em waves"), /identified speaker/, "no one picked, nothing selected: Foundry's own answer");
    Stage.speakAs(claw.id);
    for (const c of ["/em", "/me", "/emote"]) {
      const m = await type(`${c} *draws*`);
      assert.deepEqual([m.style, m.speaker.actor, m.speaker.token, m.content], [3, claw.id, "t1", "Tyger <em>draws</em>"], c);
      assert.equal(Stage.lines.get(claw.id).emote, true, "in italics on stage");
    }
    assert.equal((await type("/ic hey")).speaker.actor, claw.id);
    assert.equal((await type("/ooc brb")).speaker, undefined, "out of character stays so");
    Stage.speakAs(van.id);
    const line = await type("Vroom");
    assert.deepEqual([line.style, line.speaker], [2, { scene: null, token: null, actor: van.id, alias: "Old Van" }]);
    assert.equal(Stage.lines.get(van.id).text, "Vroom");
    const emote = await type("/em honks");
    assert.deepEqual([emote.style, emote.content], [3, "Old Van honks"]);
    // Off stage, and with no token here: no longer who you speak as.
    await Stage.remove(van.id);
    assert.equal(Stage.speakerFor(), null);
    Stage.speakAs("me");
    assert.equal((await type("hi")).style, 1);
  } finally {
    delete game.scenes.viewed;
    await curtain();
  }
});

/* ---------------------------------------- */
/*  Several on stage                        */
/* ---------------------------------------- */

test("four on stage, the GM's and a player's: every line under its own portrait, the light on the last to speak", async () => {
  await curtain();
  const vee = makeActor({ name: "Vee", owners: [player.id] });
  const [rogue, claw, hazel] = ["Rogue", "Claw", "Hazel"].map((name) => makeActor({ name, hasPlayerOwner: false }));
  const clients = await twoClients();
  const lit = () => Stage.cast.filter((c) => /is-latest/.test(figureClass(c, { line: Stage.lines.get(c.id), latest: Stage.latest }))).map((c) => c.name);
  try {
    // All at once, from both clients: no one is lost.
    await Promise.all([rogue, vee, claw, hazel].map((a) => Stage.set({ op: "add", actorId: a.id })));
    await Stage.set({ op: "add", actorId: vee.id });
    assert.deepEqual(Stage.cast.map((c) => [c.name, c.side]), [["Rogue", "left"], ["Vee", "right"], ["Claw", "left"], ["Hazel", "right"]]);

    Stage.speakAs(rogue.id);
    await type("You're late.");
    asGM(false);
    Stage.speakAs(vee.id);
    await type("/em shrugs");
    asGM(true);
    Stage.speakAs(claw.id);
    await type("Enough!");
    assert.deepEqual([...Stage.lines].map(([id, l]) => [game.actors.get(id).name, l.text, l.emote]), [["Rogue", "You're late.", false], ["Vee", "Vee shrugs", true], ["Claw", "Enough!", false]]);
    assert.deepEqual(lit(), ["Claw"]);
    Stage.speakAs(rogue.id);
    await type("Sit.");
    assert.deepEqual(lit(), ["Rogue"]);
    assert.equal(Stage.lines.size, 3, "a new line replaces their last");

    // An expression is the one you speak as's.
    await Commands.list.get("/mood").callback(null, "angry");
    await new Promise((r) => setTimeout(r, 0));
    assert.deepEqual(Stage.cast.map((c) => c.mood), ["angry", "neutral", "neutral", "neutral"]);

    // Someone leaves: their line goes, the others stay where they are; the next one fills the gap.
    await Stage.remove(rogue.id);
    Stage.render();
    assert.equal(Stage.lines.has(rogue.id), false);
    assert.deepEqual(Stage.cast.map((c) => [c.name, c.side]), [["Vee", "right"], ["Claw", "left"], ["Hazel", "right"]]);
    await Stage.set({ op: "add", actorId: rogue.id });
    assert.equal(Stage.cast.at(-1).side, "left");
  } finally {
    clients.off();
    asGM(true);
    await curtain();
  }
});

test("leaving the stage: a player their own, the GM anyone and everyone", async () => {
  await curtain();
  const vee = makeActor({ name: "Vee", owners: [player.id] });
  const rogue = makeActor({ name: "Rogue", hasPlayerOwner: false });
  await Stage.add([vee, rogue], { speak: false });
  const clients = await twoClients();
  const run = async (name, p = "") => {
    const n = notes.length;
    Commands.list.get(name).callback(null, p);
    await new Promise((r) => setTimeout(r, 5));
    return notes[n]?.[1] ?? null;
  };
  const names = () => Stage.cast.map((c) => c.name);
  try {
    asGM(false);
    Stage.speakAs(vee.id);
    assert.match(await run("/unstage", "Rogue"), /isn't yours/);
    assert.ok(await run("/unstage", "all"), "told it's the GM's");
    assert.equal(Stage.speaker, vee.id, "and still speaking as Vee");
    assert.deepEqual(names(), ["Vee", "Rogue"]);
    assert.equal(await run("/unstage"), null, "no name: who you speak as");
    assert.deepEqual(names(), ["Rogue"]);
    assert.match(await run("/mood", "happy"), /aren't speaking as anyone/, "not on stage any more");
    asGM(true);
    assert.equal(await run("/unstage", "rog"), null);
    assert.deepEqual(names(), []);
    for (const [cmd, p] of [["/unstage", "all"], ["/curtain", ""]]) {
      await Stage.add([vee, rogue], { speak: false });
      await run(cmd, p);
      assert.deepEqual(names(), [], cmd);
    }
  } finally {
    clients.off();
    asGM(true);
    await curtain();
  }
});

test("only what someone says goes on stage: not rolls, nor the system's cards", () => {
  const cast = [{ id: "a", mood: "neutral" }];
  const say = (o) => lineOf({ speaker: { actor: "a" }, style: 2, ...o }, cast);
  assert.deepEqual(say({}), { actorId: "a", emote: false });
  assert.deepEqual(say({ style: 3 }), { actorId: "a", emote: true });
  assert.equal(say({ style: 0 }), null, "a damage or item card");
  assert.equal(say({ style: 1 }), null);
  assert.equal(say({ rolls: [{}] }), null);
  assert.equal(say({ speaker: { actor: "b" } }), null, "not on stage");
  assert.equal(textOf("a<br />b<ul><li>c</li><li>d</li></ul>"), "a\nb\nc\nd", "typed out line by line");
});

test("the stage director's face buttons set the expression clicked, picture or not", async () => {
  const { StageDirector } = await import("../scripts/chat/director.js");
  const calls = [];
  const { mood } = Stage;
  Stage.mood = async (...args) => calls.push(args);
  try {
    const target = { dataset: { action: "mood", mood: "angry" }, closest: () => ({ dataset: { actorId: "a1" } }) };
    await StageDirector.DEFAULT_OPTIONS.actions.mood.call({}, {}, target);
  } finally {
    Stage.mood = mood;
  }
  assert.deepEqual(calls, [["angry", "a1"]]);
});
