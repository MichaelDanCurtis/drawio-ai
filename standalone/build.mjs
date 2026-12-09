// Bundles the Electron main process, the preloads, the draw.io plugin and the
// MCP stdio proxy with esbuild. Shared code is imported straight from ../src
// (read-only); `vscode` resolves to a small shim (src/main/vscode-shim.ts).
import { build } from "esbuild";
import { copyFileSync, cpSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "fs";
import { createRequire } from "module";
import { basename, dirname, join, resolve } from "path";
import { fileURLToPath } from "url";
import vm from "vm";

const here = dirname(fileURLToPath(import.meta.url));
// `--out <folder>`: build somewhere else than `out` (the end-to-end run builds into `out-e2e`,
// so that a test never replaces the files of a copy of the app that is running from `out`).
const outArg = process.argv.indexOf("--out");
const outName = outArg >= 0 ? process.argv[outArg + 1] : "out";
// (a folder directly in this one, by its name: the app finds its sources from where its build is, one level up)
if (!outName || !/^[\w.-]+$/.test(outName) || outName.startsWith(".") || ["src", "test", "scripts", "node_modules", "build", "dist"].includes(outName)) {
	console.error(`--out takes the name of a folder in ${here} to build into (letters, digits, - and _), such as out-e2e; not a path, and not one of the app's own folders.`);
	process.exit(2);
}
const out = join(here, outName);
const repo = resolve(here, "..");
const watch = process.argv.includes("--watch");
mkdirSync(out, { recursive: true });

const common = {
	bundle: true,
	sourcemap: "linked",
	logLevel: "warning",
	// ../src and ../drawio-custom-plugins import packages; resolve them from here.
	nodePaths: [join(here, "node_modules")],
	charset: "ascii",
	target: "es2022",
};

/** `import "./x.css"` → inject a <style> (what style-loader does in the extension build). */
const cssAsStyleTag = {
	name: "css-as-style-tag",
	setup(b) {
		b.onLoad({ filter: /\.css$/ }, (args) => ({
			loader: "js",
			contents: `const s=document.createElement("style");s.textContent=${JSON.stringify(readFileSync(args.path, "utf8"))};document.head.appendChild(s);`,
		}));
	},
};

/**
 * The plugin sources use `import * as m from "mithril"` and call `m(...)`, which
 * works with webpack's CommonJS interop but not with esbuild's: import the default.
 */
const mithrilDefaultImport = {
	name: "mithril-default-import",
	setup(b) {
		b.onLoad({ filter: /drawio-custom-plugins[\\/]src[\\/].*\.ts$/ }, (args) => ({
			loader: "ts",
			contents: readFileSync(args.path, "utf8").replace(/import \* as m from "mithril";/g, 'import m from "mithril";'),
		}));
	},
};

/**
 * The AI SDKs, each in a file of its own beside main.js (sdk-anthropic.js, sdk-openai.js): main.js
 * names that file where the code asks for the package (src/main/api/sdks.ts, only when an API key is
 * used), so the SDKs are neither compiled nor run at start.
 */
const SDKS = { "@anthropic-ai/sdk": "sdk-anthropic", openai: "sdk-openai" };
const sdksBeside = {
	name: "sdks-beside",
	setup(b) {
		b.onResolve({ filter: /^(@anthropic-ai\/sdk|openai)$/ }, (args) => ({ path: `./${SDKS[args.path]}.js`, external: true }));
	},
};
const requireHere = createRequire(join(here, "package.json"));

const jobs = [
	{
		...common,
		entryPoints: { main: join(here, "src/main/main.ts") },
		outdir: out,
		platform: "node",
		format: "cjs",
		// Database drivers load optional native add-ons at runtime: keep them out of the bundle.
		external: ["electron", "pg", "pg-native", "mysql2", "mssql", "tedious", "oracledb", "mongodb"],
		// (js-yaml once: the shared code in ../src would otherwise find the repository root's copy, and bundle it a second time)
		alias: { vscode: join(here, "src/main/vscode-shim.ts"), "js-yaml": dirname(requireHere.resolve("js-yaml/package.json")) },
		plugins: [sdksBeside],
		loader: { ".html": "text" },
	},
	{
		// (the packages' own CommonJS entries: each file's exports are the package's, as `require` gives them)
		...common,
		entryPoints: Object.fromEntries(Object.entries(SDKS).map(([pkg, file]) => [file, requireHere.resolve(pkg)])),
		outdir: out,
		platform: "node",
		format: "cjs",
		sourcemap: false,
	},
	{
		...common,
		entryPoints: {
			"preload-editor": join(here, "src/preload/editor.ts"),
			"preload-chat": join(here, "src/preload/chat.ts"),
			"preload-mapper": join(here, "src/preload/mapper.ts"),
			"preload-live": join(here, "src/preload/live.ts"),
			"preload-settings": join(here, "src/preload/settings.ts"),
			"preload-workshop": join(here, "src/preload/workshop.ts"),
			"preload-excalidraw": join(here, "src/preload/excalidraw.ts"),
			"preload-home": join(here, "src/preload/home.ts"),
		},
		outdir: out,
		platform: "node",
		format: "cjs",
		external: ["electron"],
		sourcemap: false,
	},
	{
		...common,
		entryPoints: { "mcp-stdio-proxy": join(here, "src/proxy/mcp-stdio-proxy.ts") },
		outdir: out,
		platform: "node",
		format: "cjs",
		sourcemap: false,
	},
	{
		// The Draw.AI draw.io plugin, built the way `yarn build-plugins` builds it for the extension.
		...common,
		entryPoints: { "drawio-plugin": join(repo, "drawio-custom-plugins/src/index.ts") },
		outdir: out,
		platform: "browser",
		format: "iife",
		external: ["vscode"],
		plugins: [cssAsStyleTag, mithrilDefaultImport],
		loader: { ".html": "text" },
		minify: true,
		tsconfigRaw: { compilerOptions: { experimentalDecorators: true } },
	},
	{
		// The Excalidraw editor page: the npm package (MIT) and React, bundled as they are. What Excalidraw
		// loads only when it is used (its languages, the Mermaid import, font subsetting) stays in files
		// of its own beside the page's, so the page starts with the editor alone.
		...common,
		entryPoints: { app: join(here, "src/renderer/excalidraw/app.tsx") },
		outdir: join(out, "excalidraw"),
		platform: "browser",
		format: "esm",
		splitting: true,
		chunkNames: "chunks/[name]-[hash]",
		minify: true,
		sourcemap: false,
		jsx: "automatic",
		conditions: ["production"],
		define: { "process.env.NODE_ENV": '"production"' },
		// (Excalidraw's stylesheet names its UI font as ./fonts/…: the fonts are copied beside it below)
		external: ["*.woff2"],
	},
];

// (the editor page's parts are named after what is in them: parts of an earlier build would stay behind)
rmSync(join(out, "excalidraw"), { recursive: true, force: true });
await Promise.all(jobs.map((j) => build(j)));
// Excalidraw's fonts (the hand-drawn ones, and its UI's), served by the app: the page never asks a CDN for them.
cpSync(join(here, "node_modules/@excalidraw/excalidraw/dist/prod/fonts"), join(out, "excalidraw/fonts"), { recursive: true });
for (const f of ["bar.css", "NOTICE.txt"]) copyFileSync(join(here, "src/renderer/excalidraw", f), join(out, "excalidraw", f));
for (const f of ["chat.html", "mapper.html", "live.html", "settings.html", "workshop.html", "excalidraw.html", "home.html", "desktop-menu.js", "desktop-toolbar.js", "desktop-menubar.js", "presentation.js", "theme.js"]) copyFileSync(join(here, "src/renderer", f), join(out, f));
// The app's look (omni-design): tokens, motion, the dot layers, and the self-hosted fonts.
mkdirSync(join(out, "ui/fonts"), { recursive: true });
for (const f of readdirSync(join(here, "src/renderer/ui"))) copyFileSync(join(here, "src/renderer/ui", f), join(out, "ui", f));
// The colour themes, from one source (src/palettes/palettes.ts): the pages' CSS (ui/palettes.css)
// and script (ui/palettes.js), and the same code inside theme.js for draw.io's chrome (theme.js
// keeps a marker for it; the VS Code extension copies theme.js without it and has the Omni look).
{
	const bundle = (entry) =>
		build({ entryPoints: [join(here, "src/palettes", entry)], bundle: true, write: false, format: "iife", globalName: "OmniPalettes", platform: "browser", target: "es2022", charset: "ascii", minify: true, logLevel: "warning" }).then((r) => r.outputFiles[0].text);
	const [pure, page] = await Promise.all([bundle("palettes.ts"), bundle("page.ts")]);
	writeFileSync(join(out, "ui/palettes.js"), page);
	const scope = {};
	vm.runInNewContext(pure, scope);
	writeFileSync(join(out, "ui/palettes.css"), scope.OmniPalettes.paletteCss());
	const theme = readFileSync(join(out, "theme.js"), "utf8");
	if (!theme.includes("/*__OMNI_PALETTES__*/")) throw new Error("theme.js has lost its place for the colour themes (/*__OMNI_PALETTES__*/)");
	writeFileSync(join(out, "theme.js"), theme.replace("/*__OMNI_PALETTES__*/", () => pure));
}
for (const [pkg, files] of Object.entries({
	"space-grotesk": ["latin-400-normal", "latin-ext-400-normal", "latin-500-normal", "latin-ext-500-normal"],
	"space-mono": ["latin-400-normal", "latin-ext-400-normal"],
	doto: ["latin-700-normal"],
}))
	for (const f of files) copyFileSync(join(here, "node_modules/@fontsource", pkg, "files", `${pkg}-${f}.woff2`), join(out, "ui/fonts", `${pkg}-${f}.woff2`));
// The editor add-ons as one script for another host to load into a framed draw.io (OmniPad
// does): src/renderer/frame/README.md says how. GPL-3.0 like the rest; it ships as a file of
// its own with each release (yarn dist:frame), so that a host under another licence fetches
// it rather than carrying its source.
{
	const frame = join(out, "frame");
	mkdirSync(join(frame, "ui/fonts"), { recursive: true });
	const version = JSON.parse(readFileSync(join(here, "package.json"), "utf8")).version;
	// (in the order the desktop app loads them, without the two that serve its native menu)
	const parts = [join(here, "src/renderer/frame/host.js"), join(out, "ui/icons.js"), join(out, "ui/brandmark.js"), join(out, "ui/tips.js"), join(out, "theme.js"), join(out, "drawio-plugin.js"), join(out, "desktop-toolbar.js"), join(out, "presentation.js")];
	const banner = `/* omnidraw-frame ${version}: OmniDraw's editor add-ons for draw.io. GPL-3.0; source: the drawio-ai repository. See README.md. */\n`;
	writeFileSync(join(frame, "omnidraw-frame.js"), banner + parts.map((f) => `\n;/* ${basename(f)} */\n${readFileSync(f, "utf8")}`).join("\n"));
	for (const f of readdirSync(join(out, "ui"))) if (f.endsWith(".js")) copyFileSync(join(out, "ui", f), join(frame, "ui", f));
	for (const f of readdirSync(join(out, "ui/fonts"))) copyFileSync(join(out, "ui/fonts", f), join(frame, "ui/fonts", f));
	copyFileSync(join(repo, "LICENSE.md"), join(frame, "LICENSE.md"));
	copyFileSync(join(here, "src/renderer/frame/README.md"), join(frame, "README.md"));
	writeFileSync(join(frame, "VERSION"), `${version}\n`);
}
// (a build elsewhere is an app folder of its own for Electron to start: same name and version, its main beside it)
if (out !== join(here, "out")) {
	const pkg = JSON.parse(readFileSync(join(here, "package.json"), "utf8"));
	writeFileSync(join(out, "package.json"), JSON.stringify({ name: pkg.name, productName: pkg.productName, version: pkg.version, main: "main.js" }, null, "\t"));
}
console.log(`Built to ${out}${watch ? " (watch not supported; rerun)" : ""}`);
