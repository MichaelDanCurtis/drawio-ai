// The colour themes (Settings → Appearance → Theme) and the accent: every theme readable in both
// its versions, Omni exactly the look the app had before themes, and nothing but a known theme
// and a plain colour reaching a page. Run from standalone/: node --test test/palettes.test.js
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
require("./helpers/ts");
const P = require("../src/palettes/palettes");

const SEEDS = ["bg", "surface", "surface2", "surface3", "ink", "ink2", "muted", "faint", "border", "borderStrong", "controlLine", "accent", "accentHover", "accentInk", "focus", "link", "signal", "ok", "warn", "danger", "dot"];
// text on its backgrounds 4.5:1, controls and focus rings 3:1 (WCAG 2.2 AA)
const PAIRS = [
	["ink", "bg", 4.5], ["ink", "surface", 4.5], ["ink", "surface-2", 4.5], ["ink", "surface-3", 4.5], ["ink-2", "surface", 4.5], ["ink-2", "surface-3", 4.5],
	["muted", "surface", 4.5], ["muted", "bg", 4.5], ["muted", "surface-2", 4.5], ["muted", "surface-3", 4.5],
	["faint", "surface", 3], ["faint", "bg", 3], ["control-line", "surface", 3],
	["accent-ink", "accent", 4.5], ["accent-ink", "accent-hover", 4.5], ["ink", "accent-soft", 4.5], ["accent", "surface", 3],
	["focus", "bg", 3], ["focus", "surface", 3], ["link", "surface", 4.5], ["link", "bg", 4.5],
	["ok", "surface", 4.5], ["warn", "surface", 4.5], ["danger", "surface", 4.5], ["signal", "surface", 3],
	["ok", "ok-soft", 4.5], ["warn", "warn-soft", 4.5], ["danger", "danger-soft", 4.5],
	// the count on the chat's Map tab: text on the signal colour
	["signal-ink", "signal", 4.5],
];
const failures = (t) => PAIRS.filter(([a, b, min]) => P.contrast(t[a], t[b]) < min).map(([a, b, min]) => `${a} on ${b}: ${P.contrast(t[a], t[b]).toFixed(2)} < ${min}`);

test("every theme sets every colour in both versions, as #rrggbb", () => {
	assert.deepEqual(P.PALETTES.map((p) => p.id), [...P.PALETTE_IDS]);
	for (const p of P.PALETTES)
		for (const mode of ["light", "dark"])
			for (const k of SEEDS) assert.match(p[mode][k], /^#[0-9a-f]{6}$/, `${p.id} ${mode} ${k}`);
});

test("every theme is readable in both versions (WCAG AA)", () => {
	for (const p of P.PALETTES)
		for (const mode of ["light", "dark"]) assert.deepEqual(failures(P.tokens(p, mode)), [], `${p.id} ${mode}`);
});

test("an accent stays readable on every theme: the ready-made ones and colours of any kind", () => {
	const any = ["#ffff00", "#00ffff", "#808080", "#000000", "#ffffff", "#ff00ff", "#7fff00", "#1a1a2e"];
	for (const hex of [...P.ACCENTS.map((a) => a.hex), ...any])
		for (const p of P.PALETTES)
			for (const mode of ["light", "dark"]) {
				const t = P.tokens(p, mode, hex);
				const bad = failures(t).filter((f) => /accent|focus/.test(f));
				assert.deepEqual(bad, [], `${hex} on ${p.id} ${mode}`);
				assert.match(t["accent-ink"], /^#(000000|ffffff)$/);
			}
});

/** The colour tokens of one rule of ui/tokens.css. */
function tokensCss(selector) {
	const css = fs.readFileSync(path.join(__dirname, "../src/renderer/ui/tokens.css"), "utf8");
	const at = css.indexOf(selector + " {");
	assert.ok(at >= 0, selector);
	const body = css.slice(at, css.indexOf("}", at));
	return Object.fromEntries([...body.matchAll(/--([\w-]+):\s*(#[0-9a-f]{6});/g)].map((m) => [m[1], m[2]]));
}

test("Omni is ui/tokens.css: the theme's colours are the ones the app had", () => {
	const omni = P.palette("omni");
	const light = tokensCss(":root"), dark = tokensCss(':root[data-theme="dark"]');
	// (Omni's text on the signal colour stays white, as the chat drew it before themes)
	assert.equal(P.tokens(omni, "light")["signal-ink"], "#ffffff");
	assert.equal(P.tokens(omni, "dark")["signal-ink"], "#ffffff");
	const SAME = ["bg", "surface", "surface-2", "surface-3", "ink", "ink-2", "muted", "faint", "border", "border-strong", "control-line", "accent", "accent-hover", "accent-ink", "accent-soft", "focus", "link", "signal", "ok", "warn", "danger", "dot"];
	for (const k of SAME) {
		assert.equal(P.tokens(omni, "light")[k], light[k], `light ${k}`);
		assert.equal(P.tokens(omni, "dark")[k], dark[k], `dark ${k}`);
	}
	// palettes.css has nothing for it: tokens.css is its look
	assert.ok(!P.paletteCss().includes('data-palette="omni"'));
});

test("Omni in draw.io's chrome: the variables theme.js wrote out before themes, to the hex", () => {
	const theme = fs.readFileSync(path.join(__dirname, "../src/renderer/theme.js"), "utf8");
	const before = Object.fromEntries([...theme.matchAll(/(--[\w-]+): (#[0-9a-f]{6});/g)].map((m) => [m[1], m[2]]));
	assert.ok(Object.keys(before).length >= 40, "theme.js still writes out the Omni look for hosts without themes");
	const now = { ...P.drawioVars(P.palette("omni"), "light"), ...P.drawioVars(P.palette("omni"), "dark") };
	assert.deepEqual(now, before);
	// and theme.js keeps the place the build puts the themes in
	assert.ok(theme.includes("/*__OMNI_PALETTES__*/"));
});

test("ui/palettes.css: each theme in light, and in dark twice (System when the Mac is dark, and Dark), with every token", () => {
	const css = P.paletteCss();
	for (const p of P.PALETTES.filter((x) => x.id !== "omni")) {
		const sel = `:root[data-palette="${p.id}"]`;
		assert.ok(css.includes(`${sel} {`), p.id);
		assert.ok(css.includes(`${sel}:not([data-theme="light"]) {`), p.id);
		assert.ok(css.includes(`${sel}[data-theme="dark"] {`), p.id);
		const rule = css.slice(css.indexOf(`${sel} {`), css.indexOf("}", css.indexOf(`${sel} {`)));
		for (const k of P.TOKEN_NAMES) assert.ok(rule.includes(`--${k}: `), `${p.id} --${k}`);
	}
	// Cabin's materials are only Cabin's; the lit accent is every theme's whose accent is a colour
	for (const line of css.split("\n").filter((l) => /cabin-|\.btn-primary/.test(l))) assert.ok(/data-palette="cabin"|^\s+--cabin-/.test(line), line);
	for (const line of css.split("\n").filter((l) => /body::before|accent-glow\)/.test(l))) assert.ok(line.startsWith(P.LIT), line);
});

test("only a known theme and a plain colour get through: settings, the page's <html>, the editor's CSS", () => {
	for (const id of P.PALETTE_IDS) assert.ok(P.isPaletteId(id));
	for (const bad of ["", "Nord", "nord\"", "../x", null, 1, {}]) assert.equal(P.isPaletteId(bad), false, String(bad));
	assert.equal(P.cleanHex("#AbCdEf"), "#abcdef");
	for (const bad of ["red", "#abc", "#abcdefg", "#ggg000", "#123456; x: y", " #123456", null, 3]) assert.equal(P.cleanHex(bad), null, String(bad));
	assert.equal(P.lookAttributes({ palette: "nord", accent: "#2F6FDE" }), ' data-palette="nord" data-accent="#2f6fde"');
	assert.equal(P.lookAttributes({ palette: "omni", accent: null }), "");
	assert.equal(P.lookAttributes({ palette: 'nord" onload="x', accent: '#123456"><script>' }), "");
	// the editor's CSS falls back to Omni and leaves an unreadable accent out
	assert.equal(P.drawioCss("not-a-theme", "javascript:x"), P.drawioCss("omni"));
	assert.ok(!P.drawioCss("nord", "#2f6fde;}body{x").includes("}body"));
});

test("an accent in a page: properties on <html> that pick light or dark themselves, gone again with the theme's own", () => {
	const props = new Map();
	const attrs = new Map();
	const doc = {
		documentElement: {
			style: { setProperty: (k, v) => props.set(k, v), removeProperty: (k) => props.delete(k) },
			setAttribute: (k, v) => attrs.set(k, v),
			removeAttribute: (k) => attrs.delete(k),
			getAttribute: (k) => attrs.get(k) ?? null,
		},
	};
	P.applyLook(doc, { palette: "nord", accent: "#2f6fde" });
	assert.equal(attrs.get("data-palette"), "nord");
	assert.equal(attrs.get("data-accent"), "#2f6fde");
	assert.match(props.get("--accent"), /^light-dark\(#[0-9a-f]{6}, #[0-9a-f]{6}\)$/);
	assert.deepEqual([...props.keys()].sort(), ["--accent", "--accent-hover", "--accent-ink", "--accent-soft", "--focus"]);
	P.applyLook(doc, { palette: "omni", accent: null });
	assert.equal(props.size, 0);
	assert.equal(attrs.has("data-palette"), false);
	assert.equal(attrs.has("data-accent"), false);
	P.applyLook(doc, { palette: "bogus", accent: "red" });
	assert.equal(attrs.has("data-palette"), false);
	assert.equal(props.size, 0);
});

test("a page as the app serves it: the theme's files right after tokens.css, the theme on <html>; the page's source has neither", () => {
	const fs = require("fs");
	for (const name of ["chat", "mapper", "live", "settings", "workshop", "excalidraw", "home"]) {
		const src = fs.readFileSync(path.join(__dirname, `../src/renderer/${name}.html`), "utf8");
		// (the VS Code extension shows some of these pages and has no theme files)
		assert.ok(!src.includes("palettes."), `${name}.html names the theme files itself`);
		const html = src.replace(/\$\$nonce\$\$/g, "abc123");
		const served = P.themedPage(html, "abc123", { palette: "cabin", accent: "#2f6fde" });
		const tokens = served.indexOf('href="/ui/tokens.css"'), css = served.indexOf('href="/ui/palettes.css"'), js = served.indexOf('<script nonce="abc123" src="/ui/palettes.js"></script>');
		assert.ok(tokens > 0 && css > tokens && js > css, `${name}: the theme's files after tokens.css`);
		assert.match(served, /<html data-palette="cabin" data-accent="#2f6fde" lang="en">/, name);
		assert.equal((served.match(/palettes\.css/g) || []).length, 1, name);
	}
	assert.throws(() => P.themedPage("<html>", "\"><script>", { palette: "omni", accent: null }));
});

test("Cabin's chrome: its dark text reads on every stop of both gradients; the accent, when chosen, takes the primary buttons back", () => {
	for (const mode of ["light", "dark"])
		for (const stop of P.CABIN_CHROME[mode].match(/#[0-9a-f]{6}/g)) assert.ok(P.contrast(P.CABIN_CHROME_INK, stop) >= 4.5, `${mode} ${stop}`);
	assert.ok(P.drawioCss("cabin").includes(".gePrimaryBtn"));
	assert.ok(!P.drawioCss("cabin", "#2f6fde").includes(".gePrimaryBtn"));
	assert.ok(!/light-dark\([^)]*gradient/.test(P.drawioCss("cabin")), "light-dark() takes colours only");
	assert.ok(P.paletteCss().includes(':root[data-palette="cabin"]:not([data-accent]) .btn-primary'));
	// and none of it reaches Excalidraw's own controls
	for (const line of P.paletteCss().split("\n").filter((l) => /textarea|\bselect\b|dialog|focus-visible/.test(l))) assert.ok(line.includes(".excalidraw *"), line);
});

test("what is chosen takes the accent: tabs, cards and switches in the pages, the Format panel's and the page's tab in draw.io", () => {
	const fs = require("fs");
	const css = (name) => fs.readFileSync(path.join(__dirname, `../src/renderer/${name}`), "utf8");
	assert.match(css("chat.html"), /\.tb\.active \{[^}]*inset 0 2px 0 var\(--accent\)/);
	assert.match(css("settings.html"), /\.style\[aria-pressed="true"\] \{ border-color: var\(--accent\)/);
	assert.match(css("workshop.html"), /\.switch:checked \{ background: var\(--accent\)/);
	assert.match(css("mapper.html"), /\.recipe\.active \{ border-color: var\(--accent\)/);
	// lit like Cabin: every theme with an accent chosen, and every theme whose own accent is a colour
	for (const id of P.PALETTE_IDS) {
		assert.ok(P.drawioCss(id, "#d63c8c").includes("geToolbarContainer::after"), `${id} with an accent`);
		assert.equal(P.drawioCss(id).includes("geToolbarContainer::after"), !["omni", "contrast"].includes(id), `${id} with its own`);
	}
	assert.ok(P.drawioCss("nord").includes("geActiveFormatTitle"));
	assert.ok(!P.drawioCss("omni").includes("geActiveFormatTitle"), "Omni with no accent keeps draw.io's own look");
});
