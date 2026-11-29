/**
 * OmniDraw's colour themes (Settings → Appearance → Theme) and the accent colour.
 *
 * One source for every place a theme shows: the app's pages (ui/palettes.css, made from this file
 * by build.mjs), draw.io's own chrome (theme.js, which has this file built in), the windows'
 * background before a page paints, and the previews in Settings. A theme changes the app around
 * a diagram, never the diagram: no shape, line, font or page colour comes from here.
 *
 * Each theme has a light and a dark version; System / Light / Dark still chooses between them.
 * Omni is the app's own look and is what ui/tokens.css says (a test keeps the two the same).
 * The others take their colours from the palettes they are named after (each one's published
 * hex values); where a published colour is too faint for text on its own background, it is
 * darkened or lightened until it is readable (WCAG AA), and the test checks every theme for it.
 *
 * Plain functions and data only: the main process, the pages and the tests all use it.
 */

export type Mode = "light" | "dark";

/** The colours a theme sets, in each of its versions. Everything else is worked out from them. */
export interface Seeds {
	bg: string;
	surface: string;
	surface2: string;
	surface3: string;
	ink: string;
	ink2: string;
	muted: string;
	faint: string;
	border: string;
	borderStrong: string;
	controlLine: string;
	accent: string;
	accentHover: string;
	accentInk: string;
	accentSoft?: string;
	focus: string;
	link: string;
	signal: string;
	ok: string;
	warn: string;
	danger: string;
	dot: string;
}

export const PALETTE_IDS = ["omni", "cabin", "nord", "solarized", "catppuccin", "gruvbox", "dracula", "graphite", "contrast"] as const;
export type PaletteId = (typeof PALETTE_IDS)[number];

export interface Palette {
	id: PaletteId;
	name: string;
	/** One line for Settings. */
	blurb: string;
	/** The names of its two versions, when the palette has its own (Catppuccin's Latte and Mocha). */
	versions?: { light: string; dark: string };
	light: Seeds;
	dark: Seeds;
	/** draw.io variables that do not follow the general mapping (only Omni needs any). */
	drawio?: Partial<Record<Mode, Record<string, string>>>;
}

export const PALETTES: Palette[] = [
	{
		id: "omni",
		name: "Omni",
		blurb: "Warm paper and ink, or an instrument panel in black. The app's own look.",
		light: {
			bg: "#f3f2ef", surface: "#ffffff", surface2: "#faf9f7", surface3: "#ecebe7",
			ink: "#141414", ink2: "#3a3936", muted: "#5f5d59", faint: "#8b8984",
			border: "#e6e4df", borderStrong: "#d2cfc8", controlLine: "#8b8984",
			accent: "#141414", accentHover: "#000000", accentInk: "#ffffff", accentSoft: "#ecebe7",
			focus: "#141414", link: "#1f5bb8", signal: "#d71921",
			ok: "#2a7a43", warn: "#8a5800", danger: "#c0141c", dot: "#8b8984",
		},
		dark: {
			bg: "#000000", surface: "#0f0f0f", surface2: "#141414", surface3: "#1c1c1c",
			ink: "#ededed", ink2: "#c8c8c8", muted: "#9b9b9b", faint: "#6b6b6b",
			border: "#222222", borderStrong: "#333333", controlLine: "#6b6b6b",
			accent: "#ededed", accentHover: "#ffffff", accentInk: "#000000", accentSoft: "#1f1f1f",
			focus: "#ffffff", link: "#7aaeff", signal: "#e5262f",
			ok: "#5cb874", warn: "#e2b24c", danger: "#ff6b70", dot: "#7d7d7d",
		},
		// (draw.io's chrome as it was before themes, to the hex)
		drawio: { dark: { "--dark-color": "#0a0a0a", "--dark-card-color": "#141414", "--dark-soft-color": "#1c1c1c", "--dark-scrollbar-color": "#222222" } },
	},
	{
		id: "cabin",
		name: "Cabin",
		blurb: "Stitched leather, brushed-chrome edges and a thin line of ambient light.",
		versions: { light: "Pearl", dark: "Nappa" },
		light: {
			bg: "#e9e1d6", surface: "#f7f2eb", surface2: "#f1eae0", surface3: "#e2d8cb",
			ink: "#1d1715", ink2: "#3a302b", muted: "#5f534c", faint: "#887a71",
			border: "#dcd1c3", borderStrong: "#c8baa8", controlLine: "#887a71",
			accent: "#0a6796", accentHover: "#08557c", accentInk: "#ffffff",
			focus: "#0a7fb8", link: "#0a6796", signal: "#c81e3a",
			ok: "#2a7a43", warn: "#865600", danger: "#b3142b", dot: "#9c8e85",
		},
		dark: {
			bg: "#0c0a0b", surface: "#161314", surface2: "#1c1819", surface3: "#252021",
			ink: "#f1ece6", ink2: "#d6cfc7", muted: "#a59c94", faint: "#7c726c",
			border: "#2b2526", borderStrong: "#3b3334", controlLine: "#7c726c",
			accent: "#3fd0ff", accentHover: "#7adfff", accentInk: "#001a24",
			focus: "#3fd0ff", link: "#6fd8ff", signal: "#ff3b5c",
			ok: "#57d68d", warn: "#f3c35b", danger: "#ff6b7d", dot: "#2f6473",
		},
	},
	{
		id: "nord",
		name: "Nord",
		blurb: "Arctic blue-greys and frost. Calm, cool and low in glare.",
		light: {
			bg: "#e5e9f0", surface: "#eceff4", surface2: "#e8ecf2", surface3: "#d8dee9",
			ink: "#2e3440", ink2: "#3b4252", muted: "#4c566a", faint: "#6c7891",
			border: "#d8dee9", borderStrong: "#c3cbd9", controlLine: "#6c7891",
			accent: "#4c6a92", accentHover: "#3f5a7e", accentInk: "#ffffff",
			focus: "#5e81ac", link: "#4c6a92", signal: "#b0525b",
			ok: "#4c6b37", warn: "#7d5e12", danger: "#a3404a", dot: "#81a1c1",
		},
		dark: {
			bg: "#2e3440", surface: "#3b4252", surface2: "#404859", surface3: "#434c5e",
			ink: "#eceff4", ink2: "#e5e9f0", muted: "#d8dee9", faint: "#9aa5bb",
			border: "#434c5e", borderStrong: "#4c566a", controlLine: "#8f9ab1",
			accent: "#88c0d0", accentHover: "#8fbcbb", accentInk: "#2e3440",
			focus: "#88c0d0", link: "#88c0d0", signal: "#e0848c",
			ok: "#a3be8c", warn: "#ebcb8b", danger: "#f0a3a9", dot: "#616e88",
		},
	},
	{
		id: "solarized",
		name: "Solarized",
		blurb: "Ethan Schoonover's paper and deep teal, with its sixteen tuned colours.",
		light: {
			bg: "#eee8d5", surface: "#fdf6e3", surface2: "#f6f0dc", surface3: "#e6dfc8",
			ink: "#002b36", ink2: "#073642", muted: "#4f646b", faint: "#718285",
			border: "#e4ddc8", borderStrong: "#d3cbb3", controlLine: "#718285",
			accent: "#1f6fa8", accentHover: "#195c8c", accentInk: "#ffffff",
			focus: "#268bd2", link: "#1b679c", signal: "#dc322f",
			ok: "#5e6d00", warn: "#865f00", danger: "#c02a27", dot: "#93a1a1",
		},
		dark: {
			bg: "#002b36", surface: "#073642", surface2: "#0a3c49", surface3: "#0f4452",
			ink: "#eee8d5", ink2: "#d3cfbf", muted: "#a9b6b6", faint: "#7a8e94",
			border: "#0f4452", borderStrong: "#1a5160", controlLine: "#7a8e94",
			accent: "#2aa198", accentHover: "#35b5ab", accentInk: "#002b36",
			focus: "#268bd2", link: "#6cb6ea", signal: "#f0605d",
			ok: "#a4b827", warn: "#d9a92a", danger: "#f0726f", dot: "#586e75",
		},
	},
	{
		id: "catppuccin",
		name: "Catppuccin",
		blurb: "Soft pastels: Latte by day, Mocha by night.",
		versions: { light: "Latte", dark: "Mocha" },
		light: {
			bg: "#e6e9ef", surface: "#eff1f5", surface2: "#eaedf2", surface3: "#dce0e8",
			ink: "#4c4f69", ink2: "#5c5f77", muted: "#5f6279", faint: "#80839a",
			border: "#ccd0da", borderStrong: "#bcc0cc", controlLine: "#80839a",
			accent: "#8839ef", accentHover: "#7527d9", accentInk: "#ffffff",
			focus: "#8839ef", link: "#1c5ee0", signal: "#d20f39",
			ok: "#2f7d1f", warn: "#94570a", danger: "#c20e35", dot: "#9ca0b0",
		},
		dark: {
			bg: "#181825", surface: "#1e1e2e", surface2: "#232335", surface3: "#313244",
			ink: "#cdd6f4", ink2: "#bac2de", muted: "#a6adc8", faint: "#7f849c",
			border: "#313244", borderStrong: "#45475a", controlLine: "#7f849c",
			accent: "#cba6f7", accentHover: "#d7bafa", accentInk: "#1e1e2e",
			focus: "#cba6f7", link: "#89b4fa", signal: "#f38ba8",
			ok: "#a6e3a1", warn: "#f9e2af", danger: "#f38ba8", dot: "#6c7086",
		},
	},
	{
		id: "gruvbox",
		name: "Gruvbox",
		blurb: "Retro groove: warm browns, cream and burnt orange.",
		light: {
			bg: "#f2e5bc", surface: "#fbf1c7", surface2: "#f6ebc1", surface3: "#ebdbb2",
			ink: "#282828", ink2: "#3c3836", muted: "#5a514b", faint: "#7c6f64",
			border: "#ebdbb2", borderStrong: "#d5c4a1", controlLine: "#7c6f64",
			accent: "#af3a03", accentHover: "#8f2f02", accentInk: "#ffffff",
			focus: "#af3a03", link: "#076678", signal: "#9d0006",
			ok: "#5f5b0a", warn: "#82540d", danger: "#9d0006", dot: "#a89984",
		},
		dark: {
			bg: "#1d2021", surface: "#282828", surface2: "#32302f", surface3: "#3c3836",
			ink: "#ebdbb2", ink2: "#d5c4a1", muted: "#bdae93", faint: "#928374",
			border: "#3c3836", borderStrong: "#504945", controlLine: "#928374",
			accent: "#fe8019", accentHover: "#ff9a45", accentInk: "#1d2021",
			focus: "#fabd2f", link: "#83a598", signal: "#fb4934",
			ok: "#b8bb26", warn: "#fabd2f", danger: "#fc5f4a", dot: "#7c6f64",
		},
	},
	{
		id: "dracula",
		name: "Dracula",
		blurb: "Purple, pink and cyan on deep grey; Alucard is its light side.",
		versions: { light: "Alucard", dark: "Dracula" },
		light: {
			bg: "#f5f0d8", surface: "#fffbeb", surface2: "#faf5e1", surface3: "#ece6cd",
			ink: "#1f1f1f", ink2: "#3a3a3a", muted: "#6c664b", faint: "#857f63",
			border: "#e5dfc6", borderStrong: "#cfcfde", controlLine: "#857f63",
			accent: "#644ac9", accentHover: "#533bb0", accentInk: "#ffffff",
			focus: "#644ac9", link: "#036a96", signal: "#cb3a2a",
			ok: "#14710a", warn: "#7a6513", danger: "#b8331f", dot: "#a6a08a",
		},
		dark: {
			bg: "#21222c", surface: "#282a36", surface2: "#2e303e", surface3: "#343746",
			ink: "#f8f8f2", ink2: "#e2e2dc", muted: "#b4bad6", faint: "#7c8bbd",
			border: "#343746", borderStrong: "#44475a", controlLine: "#7c8bbd",
			accent: "#bd93f9", accentHover: "#caa8fb", accentInk: "#21222c",
			focus: "#ff79c6", link: "#8be9fd", signal: "#ff5555",
			ok: "#50fa7b", warn: "#ffb86c", danger: "#ff6e6e", dot: "#6272a4",
		},
	},
	{
		id: "graphite",
		name: "Graphite",
		blurb: "Plain neutral greys with a blue accent, like a stock Mac app.",
		light: {
			bg: "#ececec", surface: "#ffffff", surface2: "#f6f6f6", surface3: "#e3e3e3",
			ink: "#1d1d1f", ink2: "#3a3a3c", muted: "#5f5f63", faint: "#828287",
			border: "#dedede", borderStrong: "#c8c8c8", controlLine: "#828287",
			accent: "#0063cc", accentHover: "#0055b0", accentInk: "#ffffff",
			focus: "#007aff", link: "#0063cc", signal: "#e0261c",
			ok: "#1f7a36", warn: "#8a5a00", danger: "#c8001a", dot: "#a1a1a6",
		},
		dark: {
			bg: "#1e1e1e", surface: "#262626", surface2: "#2c2c2c", surface3: "#333333",
			ink: "#f5f5f7", ink2: "#d1d1d6", muted: "#a8a8ad", faint: "#808085",
			border: "#353535", borderStrong: "#444444", controlLine: "#808085",
			accent: "#0a6fe0", accentHover: "#0a63c9", accentInk: "#ffffff",
			focus: "#0a84ff", link: "#4da3ff", signal: "#ff453a",
			ok: "#32d74b", warn: "#ffd60a", danger: "#ff6961", dot: "#6e6e73",
		},
	},
	{
		id: "contrast",
		name: "High contrast",
		blurb: "Black and white with strong edges and bold focus rings.",
		light: {
			bg: "#ffffff", surface: "#ffffff", surface2: "#f2f2f2", surface3: "#e6e6e6",
			ink: "#000000", ink2: "#000000", muted: "#1f1f1f", faint: "#4d4d4d",
			border: "#595959", borderStrong: "#000000", controlLine: "#000000",
			accent: "#000000", accentHover: "#262626", accentInk: "#ffffff", accentSoft: "#e6e6e6",
			focus: "#0037c4", link: "#0037c4", signal: "#c00000",
			ok: "#00661d", warn: "#5c3d00", danger: "#b00000", dot: "#4d4d4d",
		},
		dark: {
			bg: "#000000", surface: "#000000", surface2: "#0d0d0d", surface3: "#1a1a1a",
			ink: "#ffffff", ink2: "#ffffff", muted: "#e6e6e6", faint: "#b3b3b3",
			border: "#a6a6a6", borderStrong: "#ffffff", controlLine: "#ffffff",
			accent: "#ffffff", accentHover: "#e6e6e6", accentInk: "#000000", accentSoft: "#262626",
			focus: "#ffd400", link: "#8cc8ff", signal: "#ff4d4d",
			ok: "#5ce07f", warn: "#ffd400", danger: "#ff7070", dot: "#b3b3b3",
		},
	},
];

export const DEFAULT_PALETTE: PaletteId = "omni";

export function isPaletteId(x: unknown): x is PaletteId {
	return typeof x === "string" && (PALETTE_IDS as readonly string[]).includes(x);
}

export function palette(id: unknown): Palette {
	return PALETTES.find((p) => p.id === id) ?? PALETTES[0];
}

/** "#rrggbb", lower case, or null. The accent is kept only in this form. */
export function cleanHex(x: unknown): string | null {
	return typeof x === "string" && /^#[0-9a-fA-F]{6}$/.test(x) ? x.toLowerCase() : null;
}

// ---------- colour arithmetic ----------

function rgb(hex: string): [number, number, number] {
	const n = parseInt(hex.slice(1), 16);
	return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function hex(r: number, g: number, b: number): string {
	const c = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
	return "#" + c(r) + c(g) + c(b);
}
/** a and b mixed: t = 0 is a, 1 is b. */
export function mix(a: string, b: string, t: number): string {
	const x = rgb(a), y = rgb(b);
	return hex(x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t);
}
/** A tint of fg on surface (12% of it) that fg still reads on: lighter when it does not. */
function soft(fg: string, surface: string, t = 0.88): string {
	let v = mix(fg, surface, t);
	for (let i = 0; i < 12 && contrast(fg, v) < 4.5; i++) v = mix(fg, surface, (t = t + (1 - t) * 0.35));
	return v;
}
function luminance(h: string): number {
	const [r, g, b] = rgb(h).map((v) => {
		const s = v / 255;
		return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
	});
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
/** The WCAG contrast ratio of two colours (1 to 21). */
export function contrast(a: string, b: string): number {
	const x = luminance(a), y = luminance(b);
	return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

// ---------- tokens ----------

/** Every colour token of ui/tokens.css a theme sets, for one of its versions (names without "--"). */
export function tokens(p: Palette, mode: Mode, accent?: string | null): Record<string, string> {
	const s = p[mode];
	const t: Record<string, string> = {
		bg: s.bg, surface: s.surface, "surface-2": s.surface2, "surface-3": s.surface3,
		ink: s.ink, "ink-2": s.ink2, muted: s.muted, faint: s.faint,
		border: s.border, "border-strong": s.borderStrong, "control-line": s.controlLine,
		accent: s.accent, "accent-hover": s.accentHover, "accent-ink": s.accentInk, "accent-soft": s.accentSoft ?? mix(s.accent, s.surface, 0.84),
		focus: s.focus, link: s.link,
		// (text on the signal colour: white, as in Omni, unless it does not read on a theme's lighter red)
		signal: s.signal, "signal-ink": contrast("#ffffff", s.signal) >= 4.5 ? "#ffffff" : "#000000", "signal-soft": soft(s.signal, s.surface),
		"chart-1": s.ink2, "chart-2": s.faint, "chart-3": s.borderStrong, "chart-grid": s.border,
		dot: s.dot,
		ok: s.ok, "ok-soft": soft(s.ok, s.surface),
		warn: s.warn, "warn-soft": soft(s.warn, s.surface), "warn-line": mix(s.warn, s.surface, 0.5),
		danger: s.danger, "danger-soft": soft(s.danger, s.surface), "danger-line": mix(s.danger, s.surface, 0.55),
		info: s.ink2, "info-soft": s.surface2, "info-line": s.borderStrong,
	};
	const a = cleanHex(accent);
	if (a) Object.assign(t, accentTokens(a, p)[mode]);
	return t;
}

/**
 * The tokens an accent colour sets in each version of a theme: the colour itself, darkened (light)
 * or lightened (dark) until it stands out from the page, with black or white text on it, whichever
 * reads better.
 */
export function accentTokens(accent: string, p: Palette): Record<Mode, Record<string, string>> {
	const out = {} as Record<Mode, Record<string, string>>;
	for (const mode of ["light", "dark"] as Mode[]) {
		const s = p[mode];
		const towards = mode === "light" ? "#000000" : "#ffffff";
		let a = accent;
		for (let i = 0; i < 20 && Math.min(contrast(a, s.surface), contrast(a, s.bg)) < 3; i++) a = mix(a, towards, 0.08);
		// the text on it: white or black, and the accent moved on further when neither reads
		let ink = contrast("#ffffff", a) >= contrast("#000000", a) ? "#ffffff" : "#000000";
		for (let i = 0; i < 20 && contrast(ink, a) < 4.5; i++) {
			a = mix(a, ink === "#ffffff" ? "#000000" : "#ffffff", 0.06);
		}
		const hover = mix(a, ink === "#ffffff" ? "#000000" : "#ffffff", 0.14);
		out[mode] = { accent: a, "accent-hover": hover, "accent-ink": ink, "accent-soft": mix(a, s.surface, 0.84), focus: a };
	}
	return out;
}

/** The tokens of tokens.css that a theme leaves alone are the data colours (the tier ramp) and the shadows. */
export const TOKEN_NAMES = Object.keys(tokens(PALETTES[0], "light"));

function block(t: Record<string, string>): string {
	return Object.entries(t).map(([k, v]) => `  --${k}: ${v};`).join("\n");
}

/** The colour tokens of one theme in each version, as the rules of ui/palettes.css. */
function paletteRules(p: Palette): string {
	const sel = `:root[data-palette="${p.id}"]`;
	const dark = block(tokens(p, "dark"));
	// (dark is written twice, as in tokens.css: for System when the Mac is dark, and for Dark)
	return [
		`${sel} {\n${block(tokens(p, "light"))}\n}`,
		`@media (prefers-color-scheme: dark) {\n  ${sel}:not([data-theme="light"]) {\n${dark}\n  }\n}`,
		`${sel}[data-theme="dark"] {\n${dark}\n}`,
	].join("\n");
}

/**
 * Cabin's details on the app's pages: chrome edges, the ambient line and its glow, and a leather
 * grain. Only that theme; nothing here moves (so reduced motion has nothing to stop).
 */
/** A leather grain: fine noise, dark specks on the light version and pale ones on the dark. */
const grain = (rgb: string, alpha: number) =>
	`url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='180' height='180'%3E%3Cfilter id='g'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='3' stitchTiles='stitch'/%3E%3CfeColorMatrix values='0 0 0 0 ${rgb} 0 0 0 0 ${rgb} 0 0 0 0 ${rgb} 0 0 0 ${alpha} 0'/%3E%3C/filter%3E%3Crect width='180' height='180' filter='url(%23g)'/%3E%3C/svg%3E")`;
export const GRAIN = { light: grain("0", 0.16), dark: grain("1", 0.13) };
/** Brushed chrome for Cabin's buttons and rims; CABIN_CHROME_INK reads on every stop of it (the test checks). */
export const CABIN_CHROME_INK = "#141414";
export const CABIN_CHROME = {
	light: "linear-gradient(135deg, #f8f8f8 0%, #a7abb1 38%, #ffffff 52%, #8d9299 78%, #d9dce0 100%)",
	dark: "linear-gradient(135deg, #e9ecef 0%, #9aa0a7 36%, #f6f7f8 52%, #8b9198 78%, #b9bec4 100%)",
};
function cabinRules(): string {
	const sel = ':root[data-palette="cabin"]';
	const vars = (m: Mode) => `  --cabin-chrome: ${CABIN_CHROME[m]};\n  --cabin-stitch: ${m === "light" ? "#b9a893" : "#4d413c"};\n  --cabin-grain: ${GRAIN[m]};`;
	return [
		`${sel} {\n${vars("light")}\n}`,
		`@media (prefers-color-scheme: dark) {\n  ${sel}:not([data-theme="light"]) {\n${vars("dark")}\n  }\n}`,
		`${sel}[data-theme="dark"] {\n${vars("dark")}\n}`,
		// the grain, in the page's own background (cards and panels on it stay smooth)
		`${sel} body { background-image: var(--cabin-grain); background-size: 180px; }`,
		// chrome edges on cards and dialogs (a gradient behind a transparent border keeps the corners round)
		`${sel} .card:not(.excalidraw *), ${sel} .modal:not(.excalidraw *), ${sel} dialog:not(.excalidraw *) { border-color: transparent !important; background: linear-gradient(var(--surface), var(--surface)) padding-box, var(--cabin-chrome) border-box !important; }`,
		// stitching just inside them
		`${sel} .card:not(.excalidraw *) { outline: 1px dashed var(--cabin-stitch); outline-offset: -6px; }`,
		// primary actions are brushed chrome with dark text (unless an accent is chosen: then they take it);
		// the accent glows around what has focus
		`${sel}:not([data-accent]) .btn-primary { background: var(--cabin-chrome) !important; color: ${CABIN_CHROME_INK} !important; border-color: transparent !important; box-shadow: inset 0 1px 0 rgb(255 255 255 / 60%), 0 1px 2px rgb(0 0 0 / 35%); }`,
		`${sel}:not([data-accent]) .btn-primary:hover { filter: brightness(1.06); }`,
		// fields and secondary buttons get a chrome rim
		`${sel} textarea:not(.excalidraw *), ${sel} input:not([type="checkbox"], [type="radio"], [type="color"], [type="range"], .excalidraw *), ${sel} select:not(.excalidraw *), ${sel} .btn:not(.btn-primary, .btn-ghost, .btn-danger, .excalidraw *) { border-color: transparent !important; background: linear-gradient(var(--surface), var(--surface)) padding-box, var(--cabin-chrome) border-box !important; }`,
		`${sel} .msg.user { border: 1px solid transparent; background: linear-gradient(var(--surface-3), var(--surface-3)) padding-box, var(--cabin-chrome) border-box !important; }`,
		// a seam of stitching above the chat's composer
		`${sel} body > footer { border-top: 1px dashed var(--cabin-stitch) !important; }`,
	].join("\n");
}

/**
 * When the accent is a colour, every theme lights it the way Cabin does: a thin glowing line along
 * the top of each window, a glow on the active tab, the chosen card and segment, and around what has
 * focus. That is any theme with an accent chosen, and every theme but Omni and High contrast with
 * their own (theirs is black or white). Nothing here moves.
 */
export const LIT = ':root:is([data-accent], [data-palette]:not([data-palette="contrast"]))';
function litRules(): string {
	const sel = LIT;
	return [
		`${sel} { --accent-glow: color-mix(in srgb, var(--accent) 38%, transparent); }`,
		// the ambient line: a thin glowing rule along the top of the window
		`${sel} body::before { content: ""; position: fixed; left: 0; right: 0; top: 0; height: 1px; z-index: 2147483001; pointer-events: none; background: linear-gradient(90deg, transparent, var(--accent) 18%, var(--accent) 82%, transparent); box-shadow: 0 0 10px 1px var(--accent-glow); }`,
		`${sel} :focus-visible:not(.excalidraw *) { outline-color: var(--accent) !important; box-shadow: 0 0 0 1px var(--accent), 0 0 14px var(--accent-glow) !important; }`,
		`${sel} .style[aria-pressed="true"], ${sel} .gallery.selected, ${sel} .recipe.active { border-color: var(--accent) !important; box-shadow: 0 0 0 1px var(--accent), 0 0 18px var(--accent-glow) !important; }`,
		`${sel} .tb.active { box-shadow: inset 0 2px 0 var(--accent), 0 -8px 16px -10px var(--accent-glow) !important; }`,
		`${sel} .seg [aria-pressed="true"], ${sel} .seg .active { box-shadow: 0 0 0 1px var(--accent), 0 0 10px var(--accent-glow); }`,
	].join("\n");
}

/** ui/palettes.css: every theme but Omni (that is tokens.css), and Cabin's details. Loaded after tokens.css. */
export function paletteCss(): string {
	return [
		"/* Generated from src/palettes/palettes.ts by build.mjs: edit that file, not this one. */",
		...PALETTES.filter((p) => p.id !== "omni").map(paletteRules),
		cabinRules(),
		litRules(),
	].join("\n\n") + "\n";
}

// ---------- draw.io's chrome ----------

/** draw.io's theme variables for one version of a theme (see theme.js for what each one colours). */
export function drawioVars(p: Palette, mode: Mode): Record<string, string> {
	const s = p[mode];
	const v: Record<string, string> =
		mode === "light"
			? {
					"--ge-panel-color": s.bg, "--toolbar-color": s.bg, "--workspace-color": s.surface3, "--dialog-color": s.surface2, "--card-color": s.surface,
					"--border-color": s.border, "--strong-border-color": s.controlLine, "--field-color": s.surface, "--field-border-color": s.borderStrong,
					"--text-color": s.ink2, "--strong-text-color": s.ink, "--secondary-text-color": s.muted, "--faint-text-color": s.faint,
					"--inactive-color": s.surface3, "--active-color": s.borderStrong, "--highlight-color": s.surface3,
					"--primary-color": s.surface3, "--primary-hover-color": s.border, "--accent-color": s.surface3, "--accent-hover-color": s.border, "--accent-text-color": s.ink,
					"--focus-color": s.focus, "--selected-color": s.surface3, "--selected-hover-color": s.border, "--soft-color": s.surface2, "--soft-hover-color": s.surface3, "--scrollbar-color": s.borderStrong,
				}
			: {
					"--dark-toolbar-color": s.bg, "--ge-dark-panel-color": s.bg, "--dark-header-color": s.bg, "--dark-color": mix(s.bg, s.surface, 0.5), "--dark-dialog-color": s.surface2, "--dark-card-color": s.surface2,
					"--dark-border-color": s.border, "--dark-strong-border-color": s.controlLine, "--dark-field-color": s.surface, "--dark-field-border-color": s.borderStrong,
					"--dark-text-color": s.ink2, "--dark-strong-text-color": s.ink, "--dark-secondary-text-color": s.muted, "--dark-faint-text-color": s.faint,
					"--dark-accent-color": s.surface3, "--dark-active-accent-color": s.borderStrong, "--dark-accent-text-color": s.ink, "--dark-highlight-color": s.surface3,
					"--dark-focus-color": s.focus, "--dark-soft-color": s.surface3, "--dark-soft-hover-color": s.border, "--dark-scrollbar-color": s.borderStrong,
				};
	return { ...v, ...(p.drawio?.[mode] ?? {}) };
}

/**
 * The CSS theme.js puts in the editor page for a theme and an accent: draw.io's variables, and
 * the app's own (--drawai-*) for what theme.js and the toolbar colour themselves: the primary
 * buttons, the brandmark, the dots. Only the chrome: the diagram, its page and its shapes keep
 * their own colours.
 */
export function drawioCss(id: unknown, accent?: unknown): string {
	const p = palette(id);
	const a = cleanHex(accent);
	const L = tokens(p, "light", a), D = tokens(p, "dark", a);
	const own = (k: string) => `light-dark(${L[k]}, ${D[k]})`;
	const lines = [
		":root {",
		...Object.entries({ ...drawioVars(p, "light"), ...drawioVars(p, "dark") }).map(([k, v]) => `  ${k}: ${v};`),
		...["accent", "accent-hover", "accent-ink", "ink", "ink-2", "muted", "faint", "border", "border-strong", "bg", "surface", "dot", "signal", "focus"].map((k) => `  --drawai-${k}: ${own(k)};`),
	];
	if (a) lines.push(`  --focus-color: ${L.focus};`, `  --dark-focus-color: ${D.focus};`);
	lines.push("}");
	// what is chosen in draw.io's chrome, lit in the accent (below), when the accent is a colour
	if (lit(p.id, a))
		lines.push(
			`:root { --drawai-glow: color-mix(in srgb, var(--drawai-accent) 38%, transparent); }`,
			// the ambient line along the toolbar's edge that faces the diagram (a layer of its own: draw.io
			// sets the toolbar's shadow itself), wherever Settings puts the toolbar
			".geEditor > .geToolbarContainer::after { content: ''; position: absolute; left: 0; right: 0; bottom: 0; height: 1px; background: var(--drawai-accent); box-shadow: 0 0 10px 1px var(--drawai-glow); pointer-events: none; z-index: 1; }",
			".drawai-tb-bottom.geEditor > .geToolbarContainer::after { top: 0; bottom: auto; }",
			".drawai-tb-left.geEditor > .geToolbarContainer::after, .drawai-tb-right.geEditor > .geToolbarContainer::after { top: 0; bottom: 0; left: auto; right: 0; width: 1px; height: auto; }",
			".drawai-tb-right.geEditor > .geToolbarContainer::after { left: 0; right: auto; }",
			".geFormatTitle.geActiveFormatTitle { box-shadow: inset 0 -2px 0 var(--drawai-accent), 0 8px 16px -12px var(--drawai-glow) !important; }",
			"div.geActivePage { box-shadow: inset 0 2px 0 var(--drawai-accent), 0 -8px 16px -12px var(--drawai-glow) !important; }",
		);
	if (p.id === "cabin") {
		lines.push(
			// (light-dark() takes colours, not gradients: the dark chrome comes with draw.io's dark mode, on <body>)
			`:root { --drawai-chrome: ${CABIN_CHROME.light}; }`,
			`body.geDarkMode { --drawai-chrome: ${CABIN_CHROME.dark}; }`,
			// leather under the panels (the diagram's own area keeps its colour), and chrome on the primary buttons
			`body.geEditor { background-image: ${GRAIN.light} !important; background-size: 180px !important; }`,
			`.geDarkMode body.geEditor, body.geEditor.geDarkMode { background-image: ${GRAIN.dark} !important; }`,
			// stitching down the shapes panel's edge (draw.io's own 1px border, dashed: nothing moves)
			".geSidebarContainer:not(.geFormatContainer) { border-right-style: dashed !important; border-right-color: light-dark(#b9a893, #5a4c46) !important; }",
			...(a ? [] : [`.gePrimaryBtn, .geBtn.gePrimaryBtn { background: var(--drawai-chrome) !important; color: ${CABIN_CHROME_INK} !important; }`]),
			".geDialog, .mxPopupMenu { border: 1px solid transparent !important; background: linear-gradient(light-dark(var(--dialog-color), var(--dark-dialog-color)), light-dark(var(--dialog-color), var(--dark-dialog-color))) padding-box, var(--drawai-chrome) border-box !important; }",
		);
	}
	return lines.join("\n");
}

/** Whether a theme and accent light the accent (LIT): an accent chosen, or a theme whose own accent is a colour. */
export function lit(id: unknown, accent?: unknown): boolean {
	const p = palette(id);
	return !!cleanHex(accent) || (p.id !== DEFAULT_PALETTE && p.id !== "contrast");
}

/** The colour a window shows before its page paints. */
export function windowBackground(id: unknown, dark: boolean): string {
	const p = palette(id);
	return p[dark ? "dark" : "light"].bg;
}

/** Ready-made accents for Settings (each is moved to fit each theme by accentTokens). */
export const ACCENTS: { id: string; name: string; hex: string }[] = [
	{ id: "blue", name: "Blue", hex: "#2f6fde" },
	{ id: "teal", name: "Teal", hex: "#0f8f86" },
	{ id: "green", name: "Green", hex: "#2f8f4e" },
	{ id: "amber", name: "Amber", hex: "#c27c0e" },
	{ id: "orange", name: "Orange", hex: "#e0612a" },
	{ id: "red", name: "Red", hex: "#d0343a" },
	{ id: "pink", name: "Pink", hex: "#d63c8c" },
	{ id: "violet", name: "Violet", hex: "#7a4fd8" },
];

// ---------- in a page ----------

/**
 * One of the app's pages as the desktop app serves it: the theme's stylesheet and script right after
 * tokens.css (the pages' sources leave them out: the VS Code extension shows some of the same pages
 * and has no themes), and the theme and accent on <html>, there before the page paints.
 */
export function themedPage(html: string, nonce: string, look: { palette: unknown; accent: unknown }): string {
	if (!/^[0-9a-f]+$/.test(nonce)) throw new Error("a page's nonce is hex");
	return html
		.replace(/<link rel="stylesheet"( nonce="[0-9a-f]+")? href="\/ui\/tokens\.css">/, (link, n) => `${link}\n<link rel="stylesheet"${n ?? ""} href="/ui/palettes.css">\n<script nonce="${nonce}" src="/ui/palettes.js"></script>`)
		.replace(/<html\b/, () => `<html${lookAttributes(look)}`);
}

/** The <html> attributes a page is served with for a theme and an accent: only a known theme and "#rrggbb" get through. */
export function lookAttributes(look: { palette: unknown; accent: unknown }): string {
	const id = isPaletteId(look.palette) && look.palette !== DEFAULT_PALETTE ? ` data-palette="${look.palette}"` : "";
	const a = cleanHex(look.accent);
	return id + (a ? ` data-accent="${a}"` : "");
}

export interface Look {
	palette: PaletteId;
	accent: string | null;
}

const ACCENT_KEYS = ["accent", "accent-hover", "accent-ink", "accent-soft", "focus"];

/**
 * Puts a theme and an accent on one of the app's pages: the theme as <html data-palette>
 * (ui/palettes.css does the rest), the accent as properties on <html> that pick their colour
 * for light or dark themselves. Canvases that read their colours from CSS watch data-palette.
 */
export function applyLook(doc: Document, look: Partial<Look> | null | undefined): void {
	const root = doc.documentElement;
	const id = isPaletteId(look?.palette) ? look!.palette : DEFAULT_PALETTE;
	const a = cleanHex(look?.accent);
	for (const k of ACCENT_KEYS) root.style.removeProperty(`--${k}`);
	if (a) {
		const t = accentTokens(a, palette(id));
		for (const k of ACCENT_KEYS) root.style.setProperty(`--${k}`, `light-dark(${t.light[k]}, ${t.dark[k]})`);
		root.setAttribute("data-accent", a);
	} else root.removeAttribute("data-accent");
	// (set last: the canvases watch it and read the accent along with the rest)
	if (id === DEFAULT_PALETTE) root.removeAttribute("data-palette");
	else root.setAttribute("data-palette", id);
	if (root.getAttribute("data-look") !== `${id}${a ?? ""}`) root.setAttribute("data-look", `${id}${a ?? ""}`);
}
