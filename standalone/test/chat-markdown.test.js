// The chat's markdown (ui/markdown.js), and a reply drawn as it streams in: only the paragraph still
// being written is drawn again with each piece, and the reply shows exactly what drawing all of it
// at once shows, however it is cut into pieces.
// Run from standalone/: node --test test/chat-markdown.test.js
const { test } = require("node:test");
const assert = require("node:assert/strict");

require("../src/renderer/ui/markdown.js");
const { render, finishedUpTo } = globalThis.DrawAIMarkdown;

/** What the chat page shows of `text` sent in `pieces`: what it drew for good, then the rest drawn again, after each piece. */
function streamed(pieces, check) {
	let text = "", done = 0, kept = "";
	for (const piece of pieces) {
		text += piece;
		const now = finishedUpTo(text, done);
		assert.ok(now >= done, "what is finished only grows");
		if (now > done) kept += render(text.slice(done, now));
		done = now;
		check(text, kept + render(text.slice(done)));
	}
	return text;
}

/** `text` cut into pieces of 1 to `max` characters. */
function cut(text, max, seed) {
	const out = [];
	for (let i = 0; i < text.length; ) {
		seed = (seed * 1103515245 + 12345) % 2147483648;
		const n = 1 + (seed % max);
		out.push(text.slice(i, i + n));
		i += n;
	}
	return out;
}

const same = (text, shown) => assert.equal(shown, render(text), `for ${JSON.stringify(text)}`);

test("the markdown: paragraphs, lists, code and inline marks, all escaped", () => {
	assert.equal(render("Hello <b>you</b> & **all**\nnext"), "<p>Hello &lt;b&gt;you&lt;/b&gt; &amp; <strong>all</strong><br>next</p>");
	assert.equal(render("- one\n- `two`\n\n1. *three*"), "<ul><li>one</li><li><code>two</code></li></ul><ul><li><em>three</em></li></ul>");
	assert.equal(render("```js\nconst a = '<x>';\n\nb();\n```\nafter"), "<pre><code>const a = &#39;&lt;x&gt;&#39;;\n\nb();\n</code></pre><p><br>after</p>");
	assert.equal(render("a\n\n\n\nb"), "<p>a</p><p>b</p>");
});

test("what is finished: up to the last blank line outside code that more text follows", () => {
	assert.equal(finishedUpTo("one\n\ntwo", 0), 5);
	assert.equal(finishedUpTo("one\n\n", 0), 0, "a blank line at the end may still grow");
	assert.equal(finishedUpTo("one\n\n\n\ntwo\n\nthr", 0), 12);
	assert.equal(finishedUpTo("```\ncode\n\nmore", 0), 0, "a blank line in an open code block is code");
	assert.equal(finishedUpTo("```\ncode\n\n```\n\nafter", 0), 15);
	assert.equal(finishedUpTo("a\n\n``", 0), 3, "what follows the blank line may be the start of a code block: it is not drawn for good");
	assert.equal(finishedUpTo("one\n\ntwo\n\nthree", 5), 10, "it goes on from an earlier answer");
});

test("a reply in pieces shows what the whole reply shows, at every piece", () => {
	const reply = [
		"Here is **the plan** for `edge-1`:",
		"- move the *gateway*\n- relabel _three_ shapes",
		"```xml\n<mxCell id=\"n1\">\n\n\n  <mxGeometry/>\n</mxCell>\n```",
		"1. read\n2. lay out\n\n\n\nthen check",
		"````\nfour ticks\n\n````",
		"tail with a lone ` and `` marks\n\nand *more*",
	].join("\n\n");
	for (const max of [1, 2, 3, 4, 7, 16])
		for (let seed = 1; seed <= 25; seed++) assert.equal(streamed(cut(reply, max, seed), same), reply);
});

test("a reply in pieces: random text full of blank lines, fences and marks", () => {
	const parts = ["\n", "\n\n", "\n\n\n", "`", "``", "```", "```js\n", "a", "word ", " ", "- ", "* ", "1. ", "**b**", "*e*", "_u_ ", "<x>", "&", "x\n"];
	let seed = 7;
	const next = (n) => (seed = (seed * 1103515245 + 12345) % 2147483648) % n;
	for (let k = 0; k < 1500; k++) {
		let text = "";
		const n = 1 + next(30);
		for (let i = 0; i < n; i++) text += parts[next(parts.length)];
		streamed(cut(text, 1 + next(6), k + 1), same);
	}
});

test("a long reply is drawn again only where it is still being written", () => {
	const paragraph = "A sentence of the reply, with **bold** and `code` in it. ".repeat(4);
	const reply = Array.from({ length: 60 }, () => paragraph).join("\n\n");
	let whole = 0, again = 0, text = "", done = 0;
	for (const piece of cut(reply, 4, 3)) {
		text += piece;
		done = finishedUpTo(text, done);
		whole += text.length;
		again += text.length - done;
	}
	// (drawing all of it again with each piece: the square of its length; the paragraph being written: its length times a paragraph's)
	assert.ok(again * 20 < whole, `${again} characters drawn again, against ${whole} for the whole reply each time`);
});
