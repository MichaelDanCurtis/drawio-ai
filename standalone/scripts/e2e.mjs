// End-to-end check of the real app (see src/main/e2e.ts).
//   yarn e2e                                   editor + MCP endpoint + exports, no agent
//   yarn e2e --agent claude|gemini|codex|copilot|kimi  also one prompt through that agent over ACP
//   yarn e2e --api-chat                        the chat answered through an API key, with a stand-in provider (nothing is sent, no keychain)
//   yarn e2e --excalidraw                      an Excalidraw drawing: open, edit, save, reopen, export, light and dark
//   yarn e2e --home                            the home screen: a library, cards, collections, versions, the trash, light and dark
//   yarn e2e --agent codex --prompt "…" --file ../examples/use-cases/cloud-architecture.drawio
//   node scripts/e2e.mjs --app dist/mac-arm64/Draw.AI.app/Contents/MacOS/Draw.AI   the packaged app
// The diagram is copied to a temp folder first; results land in <temp>/out.
import { spawn, spawnSync } from "child_process";
import { copyFileSync, existsSync, mkdtempSync, readFileSync, statSync } from "fs";
import { createServer } from "http";
import { createRequire } from "module";
import { tmpdir } from "os";
import { basename, dirname, join, resolve } from "path";
import { fileURLToPath } from "url";

const here = dirname(fileURLToPath(import.meta.url));
const arg = (name, fallback) => {
	const i = process.argv.indexOf(`--${name}`);
	return i >= 0 ? process.argv[i + 1] : fallback;
};
const excalidraw = process.argv.includes("--excalidraw");
const home = process.argv.includes("--home");
const source = resolve(arg("file", excalidraw || home ? join(here, "../test/fixtures/excalidraw/sample.excalidraw") : join(here, "../../examples/use-cases/cloud-architecture.drawio")));
const dir = mkdtempSync(join(tmpdir(), "drawai-e2e-"));
const file = join(dir, basename(source));
copyFileSync(source, file);
const config = {
	file,
	out: join(dir, "out"),
	agent: arg("agent"),
	prompt: arg("prompt"),
	timeoutMs: Number(arg("timeout", "420000")),
	clickPermissions: process.argv.includes("--click-permissions"),
	present: process.argv.includes("--present"),
	insights: process.argv.includes("--insights"),
	// yarn e2e --live: two windows share a diagram through a stand-in for an OmniPad server's boards.
	// With --omnipad http://127.0.0.1:<port>: through an OmniPad server started by hand on this
	// computer instead (a check of the two against each other, not part of any test run).
	// With --live-join <link>: joins a shared diagram that is open elsewhere (OmniPad's page in a
	// browser) and takes turns with it, see runLiveJoin. Also by hand, also this computer only.
	live: process.argv.includes("--live") || arg("live-join") ? {} : undefined,
	workshop: process.argv.includes("--workshop"),
	polish: process.argv.includes("--polish"),
	themes: process.argv.includes("--themes"),
	apiChat: process.argv.includes("--api-chat"),
	excalidraw,
	home,
	clickAllowAll: process.argv.includes("--click-allow-all"),
	// yarn e2e --map software.github-actions --map-input '{"folder":"…"}' [--map-dialog] [--agent claude --ask-agent] [--dig "question"]
	map: arg("map")
		? {
				recipe: arg("map"),
				input: JSON.parse(arg("map-input", "{}")),
				dialog: process.argv.includes("--map-dialog"),
				askAgent: process.argv.includes("--ask-agent"),
				digDeeper: arg("dig"),
		  }
		: undefined,
};
const packaged = arg("app");
const electron = packaged ? resolve(packaged) : createRequire(import.meta.url)("electron");
// The run builds the app into a folder of its own and starts it from there: a copy of the app that
// is running from `out` (yours, while you work) keeps its files. `--no-build` runs what was built last.
const appDir = join(here, "../out-e2e");
if (!packaged && !process.argv.includes("--no-build")) {
	const built = spawnSync(process.execPath, [join(here, "../build.mjs"), "--out", "out-e2e"], { stdio: ["ignore", "ignore", "inherit"] });
	if (built.status !== 0) process.exit(built.status ?? 1);
}
// The Shape Gallery's sources, served from fixtures: test runs never download from the internet.
const mirrorRoot = join(here, "../test/fixtures/galleries/mirror");
const mirror = createServer((req, res) => {
	const p = join(mirrorRoot, decodeURIComponent(new URL(req.url, "http://x").pathname));
	if (!p.startsWith(mirrorRoot) || !existsSync(p) || !statSync(p).isFile()) return void res.writeHead(404).end();
	res.writeHead(200, { "content-type": p.endsWith(".svg") ? "image/svg+xml" : "application/json" }).end(readFileSync(p));
});
await new Promise((r) => mirror.listen(0, "127.0.0.1", r));
const mirrorUrl = `http://127.0.0.1:${mirror.address().port}`;
// Go live's server: the stand-in for OmniPad's boards (test runs reach nothing beyond this computer).
let relay;
if (config.live) {
	const omnipad = arg("omnipad");
	const join = arg("live-join");
	if (join) {
		if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(join)) throw new Error("--live-join takes a link to a shared diagram on this computer, http://localhost:<port>/b/<pad>/<board>");
		config.live.join = join;
		// (--live-solo: it makes two changes of its own and leaves, for the other side to count what arrives)
		config.live.solo = process.argv.includes("--live-solo");
	} else if (omnipad) {
		if (!/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(omnipad)) throw new Error("--omnipad takes the address of a server on this computer, http://127.0.0.1:<port>");
		config.live.relay = omnipad;
	} else {
		// (making a board takes a moment, as on a real server: time for the run to draw something meanwhile)
		relay = await createRequire(import.meta.url)("../test/helpers/boardRelay.js").startBoardRelay({ createDelayMs: 900 });
		config.live.relay = relay.url;
		// a private pad with two diagrams, as someone has in OmniPad, and an invite to it for one person
		const page = (label) => `<mxfile><diagram id="page-1" name="Page-1"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/><mxCell id="c1" value="${label}" style="rounded=1;whiteSpace=wrap;" vertex="1" parent="1"><mxGeometry x="40" y="40" width="160" height="60" as="geometry"/></mxCell></root></mxGraphModel></diagram></mxfile>`;
		const plan = relay.addBoard("e2e-team", "Plan", page("The plan"));
		relay.addBoard("e2e-team", "Roadmap", page("The roadmap"));
		relay.addBoard("e2e-team", "Sketch", "", "excalidraw");
		relay.makePrivate("e2e-team");
		config.live.private = { board: `${relay.url}/b/e2e-team/${plan}`, invite: `${relay.url}/?invite=${relay.invite("e2e-team", { maxUses: 1 })}#e2e-team` };
	}
}
const r = await new Promise((done) => {
	const child = spawn(electron, packaged ? [] : [appDir], { stdio: "inherit", env: { ...process.env, DRAWAI_E2E: JSON.stringify(config), OMNIDRAW_GALLERY_MIRROR: mirrorUrl } });
	child.on("exit", (status) => done({ status }));
});
mirror.close();
await relay?.close();
console.log(`\nResults in ${config.out}`);
try {
	const s = JSON.parse(readFileSync(join(config.out, "summary.json"), "utf8"));
	if (config.agent && !config.map && !s.diagramChanged) {
		console.error("The agent did not change the diagram.");
		process.exit(1);
	}
} catch {
	process.exit(1);
}
process.exit(r.status ?? 1);
