// End-to-end check of the colour themes (`yarn e2e --themes`, see e2e.ts): a theme and an accent
// chosen in Settings reach every open page without a reload (the chat, Settings, the home screen
// and draw.io's own chrome, its brandmark and dot layers among them), in light and in dark, with
// the colours each page really draws compared to the theme's; the diagram itself stays as it was
// (its SVG export is the same under every theme and accent); and each theme is screenshot in
// both its versions. No agent is started and nothing leaves the machine.
import { BrowserWindow, nativeTheme, type WebContents } from "electron";
import * as fs from "fs";
import * as path from "path";
import { palette, PALETTE_IDS, tokens, type Mode, type PaletteId } from "../palettes/palettes";
import type { DiagramWindow } from "./diagramWindow";
import type { E2eConfig } from "./e2e";
import { expect, pause, until } from "./e2eExcalidraw";
import { exportDiagram } from "./exporter";
import { settings, updateSettings } from "./settings";
import { SettingsWindow } from "./settingsWindow";
import type { StaticServer } from "./staticServer";

/** "#rrggbb" as getComputedStyle writes it. */
const rgb = (hex: string) => {
	const n = parseInt(hex.slice(1), 16);
	return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
};

/** The colour a page really draws for a CSS colour (a variable, light-dark(), anything). */
const drawn = (wc: WebContents, css: string): Promise<string> =>
	wc.executeJavaScript(`(() => { const p = document.createElement("i"); p.style.color = ${JSON.stringify(css)}; document.body.appendChild(p); const c = getComputedStyle(p).color; p.remove(); return c; })()`);

export async function runThemes(w: DiagramWindow, server: StaticServer, config: E2eConfig, log: (k: string, v: unknown) => void): Promise<void> {
	const ed = w.editorView.webContents, chat = w.chatView.webContents;
	SettingsWindow.open(server, "appearance");
	await until("Settings to open", () => !!SettingsWindow.window?.isVisible() && !SettingsWindow.window.webContents.isLoading());
	const sp = SettingsWindow.window!.webContents;
	await until("the theme gallery", () => sp.executeJavaScript(`document.querySelectorAll("#palettes .theme").length === ${PALETTE_IDS.length}`));
	// a mark in each page: it is gone if the page loads again
	for (const wc of [ed, chat, sp]) await wc.executeJavaScript("window.__themesMark = 1");
	const look = (change: Partial<{ palette: PaletteId; accent: string | null; theme: "light" | "dark" }>) =>
		updateSettings({ appearance: { ...settings().appearance, ...change } });
	const mode = (): Mode => (nativeTheme.shouldUseDarkColors ? "dark" : "light");

	/** What each page draws, against what the theme says, for its paper, its ink and its primary button. */
	const check = async (id: PaletteId, accent: string | null, what: string) => {
		const t = tokens(palette(id), mode(), accent);
		const wanted = { bg: rgb(t.bg), ink: rgb(t.ink), accent: rgb(t.accent), accentInk: rgb(t["accent-ink"]) };
		// (draw.io follows light and dark on its own, a moment after the app)
		const edInk = "light-dark(var(--strong-text-color), var(--dark-strong-text-color))";
		await until(`${what}: the pages on the theme`, async () => (await drawn(chat, "var(--bg)")) === wanted.bg && (await drawn(chat, "var(--accent)")) === wanted.accent && (await drawn(ed, edInk)) === wanted.ink && (await drawn(ed, "var(--drawai-accent)")) === wanted.accent);
		await pause(150);
		const pages = {
			chat: { bg: await drawn(chat, "var(--bg)"), ink: await drawn(chat, "var(--ink)"), accent: await drawn(chat, "var(--accent)"), accentInk: await drawn(chat, "var(--accent-ink)"), body: await chat.executeJavaScript("getComputedStyle(document.body).backgroundColor") },
			settings: { bg: await drawn(sp, "var(--bg)"), ink: await drawn(sp, "var(--ink)"), accent: await drawn(sp, "var(--accent)"), accentInk: await drawn(sp, "var(--accent-ink)") },
			// draw.io's chrome: its own panel and text colours, and the app's primary button and brandmark
			editor: {
				// (its panels let the dot matrix through: their colour is draw.io's panel variable)
				bg: await drawn(ed, "light-dark(var(--ge-panel-color), var(--ge-dark-panel-color))"),
				ink: await drawn(ed, edInk),
				accent: await drawn(ed, "var(--drawai-accent)"),
				accentInk: await drawn(ed, "var(--drawai-accent-ink)"),
				mark: await ed.executeJavaScript(`(() => { const d = document.querySelector(".drawai-mark [fill]"); return d ? d.getAttribute("fill") : null; })()`),
				matrix: await ed.executeJavaScript("window.omnidrawMatrix ? window.omnidrawMatrix.stats().colour : null"),
			},
		};
		const wrong: string[] = [];
		for (const [page, got] of Object.entries(pages))
			for (const k of ["bg", "ink", "accent", "accentInk"] as const) if ((got as any)[k] !== wanted[k]) wrong.push(`${page} ${k}: ${(got as any)[k]}, not ${wanted[k]}`);
		if (pages.chat.body !== wanted.bg) wrong.push(`chat body: ${pages.chat.body}`);
		const lit = [t.ink, t["border-strong"], t.signal];
		if (pages.editor.mark && !lit.includes(pages.editor.mark)) wrong.push(`brandmark: ${pages.editor.mark}`);
		if (pages.editor.matrix && settings().appearance.matrix === "grey" && pages.editor.matrix !== t.dot) wrong.push(`matrix: ${pages.editor.matrix}, not ${t.dot}`);
		log(`look ${what}`, { mode: mode(), ...pages, wrong });
		expect(wrong.length === 0, `${what}: ${wrong.join("; ")}`);
	};

	// ----- the diagram as it is under Omni -----
	const svgOf = async (name: string) => {
		await exportDiagram(w.client, "svg", path.join(config.out, name));
		// (draw.io gives each export an id of its own, ge-svg-<random>: the rest must be the same to the byte)
		return fs.readFileSync(path.join(config.out, name), "utf8").replace(/ge-svg-[\w-]{20}/g, "ge-svg-*");
	};
	look({ theme: "light", palette: "omni", accent: null });
	await check("omni", null, "omni light");
	const svgBefore = await svgOf("omni.drawio.svg");
	/** The lit accent: the line along the editor's toolbar and along the top of the chat ("none" when not lit). */
	const litLine = async () => ({
		editor: await ed.executeJavaScript(`(() => { const s = getComputedStyle(document.querySelector(".geEditor > .geToolbarContainer"), "::after"); return s.content === "none" ? "none" : s.backgroundColor; })()`),
		chat: await chat.executeJavaScript(`(() => { const s = getComputedStyle(document.body, "::before"); return s.content === "none" ? "none" : s.backgroundImage.includes("gradient") ? "lit" : s.backgroundImage; })()`),
	});
	const plain = await litLine();
	expect(plain.editor === "none" && plain.chat === "none", `Omni with no accent is lit: ${JSON.stringify(plain)}`);

	// ----- a theme, then an accent on it, then dark: live, in every page -----
	look({ palette: "nord" });
	await check("nord", null, "nord light");
	look({ accent: "#d63c8c" });
	await check("nord", "#d63c8c", "nord light, pink accent");
	const litPink = await litLine();
	log("litAccent", { omniPlain: plain, nordPink: litPink });
	expect(litPink.editor === rgb(tokens(palette("nord"), "light", "#d63c8c").accent) && litPink.chat === "lit", `the accent is not lit: ${JSON.stringify(litPink)}`);
	look({ theme: "dark" });
	await until("dark", () => nativeTheme.shouldUseDarkColors);
	await check("nord", "#d63c8c", "nord dark, pink accent");
	const svgNord = await svgOf("nord-pink.drawio.svg");
	look({ palette: "cabin", accent: null });
	await check("cabin", null, "cabin dark");
	const svgCabin = await svgOf("cabin.drawio.svg");
	// Cabin's details in draw.io's chrome: the ambient line, the leather, the stitching
	const details = await ed.executeJavaScript(`(() => {
		const tb = document.querySelector(".geEditor > .geToolbarContainer"), side = document.querySelector(".geEditor > .geSidebarContainer:not(.geFormatContainer)");
		const look = document.getElementById("drawai-look");
		return {
			toolbarLine: tb && getComputedStyle(tb, "::after").backgroundColor,
			bodyImage: getComputedStyle(document.body).backgroundImage.slice(0, 40),
			bodyClass: document.body.className.slice(0, 80),
			sideBorder: side && getComputedStyle(side).borderRightStyle,
			lookChars: look ? look.textContent.length : 0,
			lookStyleLast: look ? [...document.head.querySelectorAll("style")].indexOf(look) + "/" + document.head.querySelectorAll("style").length : null,
		};
	})()`);
	log("cabinDetails", details);
	expect(details.toolbarLine === rgb(tokens(palette("cabin"), mode()).accent) && /svg/.test(details.bodyImage) && details.sideBorder === "dashed", `Cabin's details are not in the editor: ${JSON.stringify(details)}`);
	expect(svgNord === svgBefore && svgCabin === svgBefore, "the diagram's SVG export changed with the theme");
	const reloaded = [];
	for (const [name, wc] of [["editor", ed], ["chat", chat], ["settings", sp]] as const) if ((await wc.executeJavaScript("window.__themesMark")) !== 1) reloaded.push(name);
	expect(reloaded.length === 0, `a page loaded again to change its theme: ${reloaded.join(", ")}`);
	log("diagramUnchanged", { svgBytes: svgBefore.length, sameUnderNordPink: svgNord === svgBefore, sameUnderCabin: svgCabin === svgBefore, reloaded });

	// ----- the app's other pages: each one served with the theme, and following a change live -----
	// (loaded bare, in hidden windows: their scripts may miss the app around them, the theme does not)
	const others = ["home", "mapper", "workshop", "live", "excalidraw"];
	const bare = others.map((name) => {
		const win = new BrowserWindow({ show: false, width: 900, height: 700, webPreferences: { contextIsolation: true, sandbox: true } });
		void win.loadURL(`${server.base}/${name}.html`);
		return { name, win };
	});
	try {
		for (const b of bare) await until(`${b.name} to load`, () => !b.win.webContents.isLoading());
		// a mark in each: gone if the page loads again
		for (const b of bare) await b.win.webContents.executeJavaScript("window.__themesMark = 1");
		const onTheme = async (id: PaletteId, accent: string | null) => {
			const t = tokens(palette(id), mode(), accent);
			const got: Record<string, string[]> = {};
			for (const b of bare) {
				const wc = b.win.webContents;
				await until(`${b.name} on ${id}`, async () => (await drawn(wc, "var(--bg)")) === rgb(t.bg) && (await drawn(wc, "var(--accent)")) === rgb(t.accent));
				got[b.name] = [await drawn(wc, "var(--bg)"), await drawn(wc, "var(--ink)"), await drawn(wc, "var(--accent)")];
				expect(got[b.name][1] === rgb(t.ink), `${b.name}: ink ${got[b.name][1]}`);
			}
			return got;
		};
		const opened = await onTheme("cabin", null);
		look({ palette: "gruvbox", accent: "#0f8f86" });
		const switched = await onTheme("gruvbox", "#0f8f86");
		const reloadedOthers = [];
		for (const b of bare) if ((await b.win.webContents.executeJavaScript("window.__themesMark")) !== 1) reloadedOthers.push(b.name);
		log("otherPages", { opened, switched, reloadedOthers });
		expect(reloadedOthers.length === 0, `a page loaded again to change its theme: ${reloadedOthers.join(", ")}`);
		look({ palette: "cabin", accent: null });
	} finally {
		for (const b of bare) if (!b.win.isDestroyed()) b.win.destroy();
	}

	// a theme picked from the keyboard keeps the keyboard on its card once the controls are made again
	await sp.executeJavaScript(`document.querySelector('#palettes .theme[data-palette="nord"]').focus(); document.querySelector('#palettes .theme[data-palette="nord"]').click()`);
	await until("Settings to show Nord chosen", () => sp.executeJavaScript(`document.querySelector('#palettes .theme[aria-pressed=true]')?.dataset.palette === "nord"`));
	const focused = await sp.executeJavaScript(`document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.palette : null`);
	expect(focused === "nord", `the keyboard left the theme that was picked (now on ${focused})`);
	look({ palette: "cabin", accent: null });
	await until("Settings to show Cabin chosen", () => sp.executeJavaScript(`document.querySelector('#palettes .theme[aria-pressed=true]')?.dataset.palette === "cabin"`));

	// Settings shows what is chosen
	const pressed = await sp.executeJavaScript(`[document.querySelector("#palettes .theme[aria-pressed=true]")?.dataset.palette, document.querySelector("#accents [aria-pressed=true]")?.textContent]`);
	expect(pressed[0] === "cabin" && pressed[1] === "Theme's own", `Settings shows ${pressed}`);

	// a page that opens now has the theme from its first paint (the server writes it on <html>)
	const fresh = /<html[^>]*data-palette="cabin"/.test(await (await fetch(`${server.base}/home.html`)).text());
	expect(fresh, "a page is not served with the theme");

	// ----- every theme, light and dark: the editor with its chat, and Settings -----
	const shots = path.join(config.out, "themes");
	fs.mkdirSync(shots, { recursive: true });
	const save = async (name: string, wc: WebContents) => fs.writeFileSync(path.join(shots, name), (await wc.capturePage()).toPNG());
	for (const m of ["light", "dark"] as const) {
		look({ theme: m });
		await until(m, () => nativeTheme.shouldUseDarkColors === (m === "dark"));
		for (const id of PALETTE_IDS) {
			look({ palette: id, accent: null });
			await check(id, null, `${id} ${m}`);
			if (id === "cabin") {
				// the chrome in draw.io's menus, dialogs and primary buttons, in this version (a gradient that is not
				// drawn leaves them transparent)
				const chrome = await ed.executeJavaScript(`(() => {
					const probe = (cls, tag) => { const e = document.createElement(tag); e.className = cls; document.body.appendChild(e); const s = getComputedStyle(e).backgroundImage; e.remove(); return s.slice(0, 30); };
					return { menu: probe("mxPopupMenu", "div"), dialog: probe("geDialog", "div"), button: probe("geBtn gePrimaryBtn", "button") };
				})()`);
				log(`cabinChrome ${m}`, chrome);
				expect(Object.values(chrome).every((v) => /gradient/.test(String(v))), `Cabin's chrome is not drawn in draw.io (${m}): ${JSON.stringify(chrome)}`);
			}
			await pause(250);
			await save(`${id}-${m}-editor.png`, ed);
			await save(`${id}-${m}-chat.png`, chat);
			await save(`${id}-${m}-settings.png`, sp);
		}
	}
	log("screenshots", fs.readdirSync(shots).length);
	look({ theme: "light", palette: "omni", accent: null });
	SettingsWindow.window?.close();
}
