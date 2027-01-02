/** Neon Chat's formatter against what Discord does, what Foundry hands it, and what must not get through it. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { format, unformatted, hasFormatting, typedOf } from "../scripts/chat/format.js";

const A = (url, label = url) => `<a href="${url}" target="_blank" rel="noopener nofollow">${label}</a>`;
const Q = (html) => `<blockquote class="ncm-quote">${html}</blockquote>`;
const SP = (html) => `<span class="ncm-spoiler" tabindex="0">${html}</span>`;
const PRE = (html, lang) => `<pre class="ncm-code"><code${lang ? ` data-lang="${lang}"` : ""}>${html}</code></pre>`;
const H = (n, html) => `<h${n + 2} class="ncm-h">${html}</h${n + 2}>`;
const SUB = (html) => `<small class="ncm-sub">${html}</small>`;

/** [what it shows, typed, HTML] (no HTML: exactly as typed) */
const TABLE = {
  emphasis: [
    ["bold italic", "***a***", "<strong><em>a</em></strong>"],
    ["italic in bold", "**a *b* c**", "<strong>a <em>b</em> c</strong>"],
    ["bold in italic", "*a **b** c*", "<em>a <strong>b</strong> c</em>"],
    ["bold ending an italic", "***a** b*", "<em><strong>a</strong> b</em>"],
    ["italic ending a bold", "**a *b***", "<strong>a <em>b</em></strong>"],
    ["italic underline", "__*a*__", "<u><em>a</em></u>"],
    ["underscores for both", "___a___", "<u><em>a</em></u>"],
    ["everything", "~~__***a***__~~", "<s><u><strong><em>a</em></strong></u></s>"],
    ["over a line break", "**a\nb**", "<strong>a<br>b</strong>"],
    ["two in a line", "*a* and *b*", "<em>a</em> and <em>b</em>"],
    ["by punctuation", "(*a*), \"_b_\"!", "(<em>a</em>), \"<em>b</em>\"!"],
    ["stars inside a word", "un*frigging*real", "un<em>frigging</em>real"],
    ["underscores inside a word", "snake_case_name and a_b"],
    ["accented words too", "é_a_é"],
    ["a word with underscores at its ends", "__init__.py", "<u>init</u>.py"],
    ["stars with spaces", "5 * 3 * 2"],
    ["stars with a space inside", "x * a* b"],
    ["maths", "2*3*4 and 2**3**4"],
    ["unclosed bold", "**a"],
    ["unclosed italic", "*a and _b"],
    ["unclosed strike and spoiler", "~~a ||b"],
    ["nothing but marks", "**** ____ |||| ~~~~"],
    ["a blank to fill in", "I am ________, hi"],
    ["the shrug", "¯\\_(ツ)_/¯ *ok*", "¯\\_(ツ)_/¯ <em>ok</em>"]
  ],
  escapes: [
    ["stars", "\\*a\\*", "*a*"],
    ["bold", "\\*\\*a\\*\\*", "**a**"],
    ["a backslash", "a\\\\b", "a\\b"],
    ["not before a letter", "C:\\temp"],
    ["a list", "\\- a", "- a"],
    ["a heading", "\\# a", "# a"],
    ["a quote", "\\> a", "&gt; a"],
    ["code", "\\`*a*\\`", "`<em>a</em>`"]
  ],
  code: [
    ["protects its content", "`**a** _b_ <b>` **c**", "<code>**a** _b_ &lt;b&gt;</code> <strong>c</strong>"],
    ["two ticks hold one", "`` a`b ``", "<code> a`b </code>"],
    ["unclosed", "`a *b*", "`a <em>b</em>"],
    ["a block", "```\ncode **x**\n```", PRE("code **x**")],
    ["a block with a language", "```js\nif (a < b) {}\n  c();\n```", PRE("if (a &lt; b) {}\n  c();", "js")],
    ["one line", "```a *b*```", PRE("a *b*")],
    ["one word is code, not a language", "```js```", PRE("js")],
    ["indentation and empty lines stay", "```\n  a\n\n  b\n```", PRE("  a\n\n  b")],
    ["in the middle of text", "see\n```\na\n```\n**b**", `see${PRE("a")}<strong>b</strong>`],
    ["no blocks inside", "```\n> a\n- b\n# c\n```", PRE("&gt; a\n- b\n# c")],
    ["unclosed block", "```a"]
  ],
  quotes: [
    ["one line", "> a", Q("a")],
    ["several lines, and out at the first without", "> q1\n> q2\nafter", `${Q("q1<br>q2")}after`],
    ["an empty line in it", "> a\n>\n> b", Q("a<br><br>b")],
    ["the rest", "a\n>>> b\nc\n\nd", `a${Q("b<br>c<br><br>d")}`],
    ["formatting inside", "> **a** *b*", Q("<strong>a</strong> <em>b</em>")],
    ["blocks inside", "> # a\n> - b\n> - c", Q(`${H(1, "a")}<ul><li>b</li><li>c</li></ul>`)],
    ["a code block inside", "> ```\n> a\n> b\n> ```\nc", `${Q(PRE("a\nb"))}c`],
    ["needs its space", ">:("],
    ["not mid-line", "a > b"]
  ],
  lists: [
    ["bullets", "- item one\n- item two", "<ul><li>item one</li><li>item two</li></ul>"],
    ["stars", "* a\n* *b*", "<ul><li>a</li><li><em>b</em></li></ul>"],
    ["numbers", "1. one\n2. two", "<ol><li>one</li><li>two</li></ol>"],
    ["numbers from where they start", "3. a\n4. b", '<ol start="3"><li>a</li><li>b</li></ol>'],
    ["nested", "- a\n  - b\n  - c\n- d", "<ul><li>a<ul><li>b</li><li>c</li></ul></li><li>d</li></ul>"],
    ["nested in numbers", "1. a\n   - b\n2. c", "<ol><li>a<ul><li>b</li></ul></li><li>c</li></ol>"],
    ["an item over two lines", "- a\n  more\n- b", "<ul><li>a<br>more</li><li>b</li></ul>"],
    ["one kind, then the other", "- a\n1. b", "<ul><li>a</li></ul><ol><li>b</li></ol>"],
    ["text around", "a:\n- b\nc", "a:<ul><li>b</li></ul>c"],
    ["needs its space", "-a\n1.b", "-a<br>1.b"]
  ],
  headings: [
    ["three sizes", "# a\n## b\n### c", H(1, "a") + H(2, "b") + H(3, "c")],
    ["only its line", "# H1\ntext after", `${H(1, "H1")}text after`],
    ["formatting inside", "## a *b*", H(2, "a <em>b</em>")],
    ["not four", "#### a"],
    ["needs its space", "#a"],
    ["only at the start", "a # b"],
    ["small text", "-# a **b**\nc", `${SUB("a <strong>b</strong>")}c`]
  ],
  links: [
    ["masked", "[a](https://x.y/z_w_)", A("https://x.y/z_w_", "a")],
    ["formatting in the label", "[**a** b](http://x.y)", A("http://x.y", "<strong>a</strong> b")],
    ["bold around", "**[a](https://x.y)**", `<strong>${A("https://x.y", "a")}</strong>`],
    ["brackets in the address", "[a](https://x.y/b_(c))", A("https://x.y/b_(c)", "a")],
    ["a title", '[a](https://x.y "b *c*")', '<a href="https://x.y" target="_blank" rel="noopener nofollow" title="b *c*">a</a>'],
    ["no script", "[a](javascript:alert(1))"],
    ["no data", "[a](data:text/html,x)"],
    ["an address doesn't mask another", "[https://good.com](https://bad.com)"],
    ["bare: as it is, for Foundry to link", "http://x.y/**z**"],
    ["underscores", "https://example.com/a_b_c/_d_ __e__", "https://example.com/a_b_c/_d_ <u>e</u>"],
    ["ampersands", "https://x.y/?a=1&copy=2", "https://x.y/?a=1&amp;copy=2"],
    ["bold", "**https://x.y/a_b**", "<strong>https://x.y/a_b</strong>"],
    ["italic", "*https://x.y* _https://x.y/a_b_", "<em>https://x.y</em> <em>https://x.y/a_b</em>"],
    ["in a spoiler", "||https://x.y||", SP("https://x.y")],
    ["in angle brackets", "<https://x.y/*a*>", A("https://x.y/*a*")]
  ],
  spoilers: [
    ["over formatting", "||a **b** `c||d`||", SP("a <strong>b</strong> <code>c||d</code>")],
    ["formatting over it", "**||a||**", `<strong>${SP("a")}</strong>`],
    ["over lines", "||a\nb||", SP("a<br>b")]
  ],
  mixed: [
    ["blocks and paragraphs", "Hi **all**\n\n# Job\n> *pays* well\n- guns\n- chrome\n\nbye\n-# maybe",
      `Hi <strong>all</strong><br><br>${H(1, "Job")}${Q("<em>pays</em> well")}<ul><li>guns</li><li>chrome</li></ul><br>bye${SUB("maybe")}`]
  ],
  foundry: [
    ["inline rolls", "[[1d10]] [[/r 1d6]] [[/r 2d6*2*3]]{a *b*} [[1d6[fire]]]"],
    ["document links", "@UUID[Actor.a_b_]{Rogue *x*} @Actor[_x_]"],
    ["tags", '<span class="a_b" title="*x* > y">a</span><br/>'],
    ["formatting between tags", "<b>*a*</b>", "<b><em>a</em></b>"],
    ["entities", "&lt;b&gt; &amp; &nbsp;"],
    ["a made inline roll", '<a class="inline-roll" data-tooltip="2*3*4"><i class="x"></i>*7*</a>']
  ]
};

for (const [name, rows] of Object.entries(TABLE)) {
  test(`Discord's ${name}`, () => {
    for (const [what, typed, html = typed] of rows) {
      assert.equal(format(typed), html, what);
      if (format(typed) !== unformatted(typed)) assert.ok(hasFormatting(typed), `${what}: is formatting`);
    }
  });
}

test("the line breaks and rolls Foundry makes of a message are read back as typed", () => {
  const br = (s) => s.replace(/\n/g, "<br>");
  for (const typed of ["- item one\n- item two", "> q1\n> q2\nafter", "# H1\ntext after", "```\ncode **x**\n```", "`<br>` and\nmore", "a $& (b) [c]\\d"]) {
    assert.deepEqual(typedOf(br(typed), typed), { raw: typed, rolls: [] });
  }
  assert.equal(typedOf("Vee waves<br>*twice*", "/em waves\n*twice*").raw, "Vee waves\n*twice*", "an emote's has its speaker in front");
  assert.equal(typedOf("- a<br>- b", "/w [Some One] - a\n- b").raw, "- a\n- b");
  assert.equal(typedOf("- a<br />- b", "changed by someone").raw, "- a\n- b", "changed on the way: its line breaks at least");
  const roll = '<a class="inline-roll inline-result">7</a>';
  const got = typedOf(`I got ${roll}<br>\`${roll}\``, "I got [[1d10]]\n`[[1d10]]`");
  assert.equal(got.raw, "I got [[1d10]]\n`[[1d10]]`");
  assert.equal(got.rolls.length, 2);
  assert.equal(format(got.raw, got), `I got ${roll}<br><code>[<span></span>[1d10]]</code>`, "the result stands; code shows what was typed, and isn't rolled");
});

test("what's shown as code or escaped isn't for Foundry to roll or link either", () => {
  assert.equal(format("`@UUID[Actor.x]` \\[[1d6]] \\@UUID[Actor.x]"), "<code>@<span></span>UUID[Actor.x]</code> [<span></span>[1d6]] @<span></span>UUID[Actor.x]");
});

test("nothing that runs comes out of it", () => {
  /** The tags a browser would see, attributes and all. */
  const tags = (html) => html.match(/<\/?[a-z](?:"[^"]*"|'[^']*'|[^'">])*>/gi) ?? [];
  for (const typed of [
    "<script>alert(1)</script> *a*",
    "<img src=x onerror=alert(1)>", '<img src="x"onerror="alert(1)">', "<img/onerror=alert(1) src=x>",
    "<img src=x onerror=alert(1) **a**", "<img src=x title='**a** onerror=alert(1)",
    '<a href="javascript:alert(1)">a</a>', '<a href="java&#115;cript:alert(1)">a</a>', '<a href="java\tscript&colon;alert(1)">a</a>',
    '<a class="inline-roll" href="javascript:alert(1)">a</a>', '<iframe srcdoc="<script>1</script>">',
    "[a](javascript:alert(1))", "[a](JAVASCRIPT:alert(1))", '[a](https://x"onmouseover="alert(1))', '[a](https://x/<b"onmouseover="alert(1)">)',
    "[a](https://x/`\"onmouseover=alert(1)`)", '[a](https://x "b\\" onmouseover=\\"c")', '<b title="`" onclick=alert(1) x="`">',
    '<b title="```" onclick=alert(1) x="```">', '```"onclick="\na\n```', "\u00000\u0000 <b title='\u00000\u0000'>", '[<img src=x onerror=alert(1)>](https://x)',
    "https://x/\"onclick=alert(1)", '<https://x/"onclick="alert(1)>', "||<img src=x onerror=alert(1)>||"
  ]) {
    for (const tag of tags(format(typed))) {
      const bare = tag.replace(/"[^"]*"/g, '""');
      assert.doesNotMatch(bare, /\bon\w+\s*=/i, typed);
      assert.doesNotMatch(tag, /^<(?:script|iframe)|="\s*javascript:/i, typed);
    }
  }
});

test("a wall of marks doesn't hang the chat", () => {
  const start = Date.now();
  for (const s of ["*", "**a ", "_a", "`", "``a", "[", "[a](", "||a", "<a ", "<a '", "\\", "> ", "- a\n  ", "```\n", "@a[", "https://x*", "*a **b "]) format(s.repeat(1500));
  assert.ok(Date.now() - start < 5000, `${Date.now() - start} ms`);
});
