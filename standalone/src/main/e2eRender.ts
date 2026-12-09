// End-to-end: what drawing the app's pages costs while nothing happens, while a reply comes in, and
// while a drawing's review is open: the dot animations, the chat's transcript, and an Excalidraw
// drawing with many pending changes. Mostly measures (each line logged is a before/after number),
// with checks that what the pages show stays the same. The dots and the chat are part of the plain
// run; the review is part of --excalidraw.
import { app, screen, type WebContents } from "electron";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { DiagramWindow } from "./diagramWindow";
import { ExcalidrawWindow } from "./excalidrawWindow";
import type { StaticServer } from "./staticServer";

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** A page's busy time so far, from Chromium's own counters (ms). */
type Busy = { task: number; script: number; layout: number; style: number };

/** Starts reading a page's busy time; `stop` lets the page go again. */
async function busyTime(wc: WebContents): Promise<{ read: () => Promise<Busy>; stop: () => void }> {
	const dbg = wc.debugger;
	const ours = !dbg.isAttached();
	if (ours) dbg.attach("1.3");
	await dbg.sendCommand("Performance.enable");
	return {
		read: async () => {
			const { metrics } = (await dbg.sendCommand("Performance.getMetrics")) as { metrics: { name: string; value: number }[] };
			const m = new Map(metrics.map((x) => [x.name, x.value]));
			const ms = (k: string) => (m.get(k) ?? 0) * 1000;
			return { task: ms("TaskDuration"), script: ms("ScriptDuration"), layout: ms("LayoutDuration"), style: ms("RecalcStyleDuration") };
		},
		stop: () => {
			if (ours && dbg.isAttached()) dbg.detach();
		},
	};
}

const less = (a: Busy, b: Busy): Busy => ({ task: a.task - b.task, script: a.script - b.script, layout: a.layout - b.layout, style: a.style - b.style });
const round = (n: number, d = 1) => Math.round(n * 10 ** d) / 10 ** d;
const per = (b: Busy, n: number): Busy => ({ task: round(b.task / n, 2), script: round(b.script / n, 2), layout: round(b.layout / n, 2), style: round(b.style / n, 2) });

// ----- the dot animations -----

/** Counts, in a page, the animation frames it asks for and the frames each canvas draws (a full clear starts one). */
const FRAME_PROBE = `(() => {
	if (window.__frames) return true;
	const p = (window.__frames = { callbacks: 0, draws: {}, stamps: [], by: {} });
	const request = window.requestAnimationFrame.bind(window);
	window.requestAnimationFrame = (cb) => {
		// (who asked: the line that called, as file:line)
		const line = (new Error().stack.split("\\n")[2] || "").trim();
		const m = /([^/(]+):(\\d+):\\d+\\)?$/.exec(line);
		const from = m ? m[1] + ":" + m[2] : line.slice(0, 60);
		p.by[from] = (p.by[from] || 0) + 1;
		return request((t) => {
		p.callbacks++;
		if (p.stamps[p.stamps.length - 1] !== t) { p.stamps.push(t); if (p.stamps.length > 300) p.stamps.shift(); }
		cb(t);
	});
	};
	const clear = CanvasRenderingContext2D.prototype.clearRect;
	CanvasRenderingContext2D.prototype.clearRect = function (x, y, w, h) {
		const c = this.canvas;
		// (only a clear of the whole canvas starts a frame: the matrix clears the patch under the pointer)
		if (x === 0 && y === 0) { const k = c.id || c.className || (c.parentElement && c.parentElement.className) || "canvas"; p.draws[k] = (p.draws[k] || 0) + 1; }
		return clear.apply(this, arguments);
	};
	return true;
})()`;
const FRAME_READ = `(() => { const p = window.__frames; return { callbacks: p.callbacks, draws: Object.assign({}, p.draws), by: Object.assign({}, p.by), stamps: p.stamps.slice(), visibility: document.visibilityState, focus: document.hasFocus() }; })()`;

type FrameRead = { callbacks: number; draws: Record<string, number>; by: Record<string, number>; stamps: number[]; visibility: string; focus: boolean };

/** The display's frame interval as the page sees it (ms), from the frames it was given. */
function interval(stamps: number[]): number | undefined {
	const gaps = stamps.slice(1).map((t, i) => t - stamps[i]).filter((g) => g > 0).sort((a, b) => a - b);
	return gaps.length ? round(gaps[Math.floor(gaps.length / 4)], 2) : undefined;
}

/** What each page asks for and draws per second over `ms`, with its busy time and its process's CPU. */
async function framesFor(views: Record<string, WebContents>, ms: number) {
	const out: Record<string, unknown> = {};
	const busy: Record<string, Awaited<ReturnType<typeof busyTime>>> = {};
	const before: Record<string, { probe: FrameRead; busy: Busy }> = {};
	for (const [k, wc] of Object.entries(views)) {
		await wc.executeJavaScript(FRAME_PROBE);
		busy[k] = await busyTime(wc);
	}
	await pause(300);
	app.getAppMetrics(); // (the CPU figures below are since this call)
	for (const [k, wc] of Object.entries(views)) before[k] = { probe: await wc.executeJavaScript(FRAME_READ), busy: await busy[k].read() };
	const t0 = Date.now();
	await pause(ms);
	const metrics = app.getAppMetrics();
	const secs = (Date.now() - t0) / 1000;
	for (const [k, wc] of Object.entries(views)) {
		const probe: FrameRead = await wc.executeJavaScript(FRAME_READ);
		const spent = less(await busy[k].read(), before[k].busy);
		busy[k].stop();
		const draws: Record<string, number> = {};
		for (const [c, n] of Object.entries(probe.draws)) draws[c] = round((n - (before[k].probe.draws[c] ?? 0)) / secs);
		const askedBy: Record<string, number> = {};
		for (const [c, n] of Object.entries(probe.by)) if (n - (before[k].probe.by[c] ?? 0) > 0) askedBy[c] = round((n - (before[k].probe.by[c] ?? 0)) / secs);
		const pid = wc.getOSProcessId();
		out[k] = {
			visibility: probe.visibility,
			pageFocus: probe.focus,
			framesAskedPerSec: round((probe.callbacks - before[k].probe.callbacks) / secs),
			askedBy,
			drawsPerSec: draws,
			frameMs: interval(probe.stamps),
			busyMsPerSec: per(spent, secs),
			cpu: round(metrics.find((m) => m.pid === pid)?.cpu.percentCPUUsage ?? -1),
		};
	}
	out.gpuCpu = round(metrics.find((m) => m.type === "GPU")?.cpu.percentCPUUsage ?? -1);
	return out;
}

/**
 * The dot animations of a diagram window (the Format panel's field, and the chat's field and its
 * shape-shifting object), measured in front and then behind a second window that leaves it in view.
 */
export async function runDotFrames(server: StaticServer, log: (k: string, v: unknown) => void): Promise<void> {
	const area = screen.getPrimaryDisplay().workArea;
	const half = Math.floor(area.width / 2);
	const a = await DiagramWindow.open(server);
	const b: { w?: DiagramWindow } = {};
	try {
		a.win.setBounds({ x: area.x + half, y: area.y, width: area.width - half, height: area.height });
		await a.whenLoaded();
		await pause(2500);
		app.focus({ steal: true });
		a.win.focus();
		await pause(800);
		const views = { editor: a.editorView.webContents, chat: a.chatView.webContents };
		log("dotFramesInFront", { windowFocused: a.win.isFocused(), ...(await framesFor(views, 5000)) });

		b.w = await DiagramWindow.open(server);
		b.w.win.setBounds({ x: area.x, y: area.y, width: half, height: area.height });
		await b.w.whenLoaded();
		await pause(1500);
		b.w.win.focus();
		await pause(800);
		log("dotFramesBehind", { windowFocused: a.win.isFocused(), frontFocused: b.w.win.isFocused(), ...(await framesFor(views, 5000)) });
	} finally {
		for (const w of [b.w, a]) {
			if (!w) continue;
			w.chat.dispose();
			w.win.destroy();
		}
	}
}

// ----- the chat's transcript -----

/**
 * Counts, in the chat page, the messages it is sent (by kind) and the HTML it writes; its dot field
 * and object are put out of sight, which stops them, so the page's busy time is the chat's own.
 */
const CHAT_PROBE = `(() => {
	if (window.__chat) return true;
	for (const id of ["field", "emptyObject"]) { const c = document.getElementById(id); if (c) c.style.display = "none"; }
	const p = (window.__chat = { byType: {}, html: 0 });
	window.addEventListener("message", (e) => {
		const k = (e.data && e.data.type) || "?";
		p.byType[k] = (p.byType[k] || 0) + 1;
	});
	const html = Object.getOwnPropertyDescriptor(Element.prototype, "innerHTML");
	Object.defineProperty(Element.prototype, "innerHTML", { configurable: true, get: html.get, set(v) { p.html += String(v).length; html.set.call(this, v); } });
	const adjacent = Element.prototype.insertAdjacentHTML;
	Element.prototype.insertAdjacentHTML = function (where, v) { p.html += String(v).length; return adjacent.call(this, where, v); };
	return true;
})()`;
const CHAT_TAKE = `(() => { const p = window.__chat; const out = { byType: p.byType, html: p.html }; p.byType = {}; p.html = 0; return out; })()`;
const MESSAGES_HTML = `document.getElementById("messages").innerHTML`;

/** A reply of about `size` characters, in the chat's markdown: paragraphs, lists, inline marks and code. */
function markdownReply(size: number, seed: number): string {
	const parts: string[] = [];
	let n = 0;
	for (let i = 0; n < size; i++) {
		const k = (i + seed) % 5;
		const part =
			k === 0
				? `Here is **step ${i}** of the plan: the shapes on the left are grouped, and the \`edge-${i}\` arrow now ends at the store.`
				: k === 1
				? `- Moved the *gateway* to the top\n- Relabelled ${i} shapes\n- Kept the colours`
				: k === 2
				? "```xml\n<mxCell id=\"n" + i + "\" value=\"Queue\" vertex=\"1\">\n\n  <mxGeometry x=\"40\" y=\"80\" as=\"geometry\"/>\n</mxCell>\n```"
				: k === 3
				? `1. Read the page\n2. Lay it out again\n3. Check that _nothing_ overlaps`
				: `That leaves ${i} things to look at. The layout keeps every label on one line where it fits,\nand wraps it where it does not.`;
		parts.push(part);
		n += part.length + 2;
	}
	return parts.join("\n\n");
}

/** `text` in pieces of `size` characters (or of random sizes from 1 to `size`). */
function pieces(text: string, size: number, random = false): string[] {
	const out: string[] = [];
	let seed = 7;
	for (let i = 0; i < text.length; ) {
		seed = (seed * 9301 + 49297) % 233280;
		const n = random ? 1 + Math.floor((seed / 233280) * size) : size;
		out.push(text.slice(i, i + n));
		i += n;
	}
	return out;
}

/**
 * The chat with a long transcript: what a reply streamed in small pieces costs the page, what the
 * end of the request costs, and what each state message (a selection change) carries. The reply
 * comes from a stand-in for an agent (nothing is started, nothing reaches a provider).
 */
export async function runChatRender(server: StaticServer, log: (k: string, v: unknown) => void): Promise<void> {
	const w = await DiagramWindow.open(server);
	const chat = w.chatView.webContents;
	const c = w.chat as any;
	try {
		await w.whenLoaded();
		await pause(2000);
		// ----- a long chat so far: 80 requests, each answered in words and with two tool calls -----
		const earlier: unknown[] = [];
		for (let i = 0; i < 80; i++) {
			earlier.push({ kind: "user", text: `Request ${i}: tidy the layout of the payment flow`, scope: i % 3 ? undefined : "◉ 2 selected" });
			earlier.push({ kind: "tool", id: `old-${i}-a`, summary: "Read the diagram", status: "ok" });
			earlier.push({ kind: "tool", id: `old-${i}-b`, summary: `Applied ${i + 2} edits`, status: i % 9 ? "ok" : "error" });
			earlier.push({ kind: "assistant", text: markdownReply(1200, i) });
		}
		c.transcript = earlier;
		c.postState(true);
		await pause(1500);
		await chat.executeJavaScript(CHAT_PROBE);
		await chat.executeJavaScript(CHAT_TAKE);
		const busy = await busyTime(chat);

		// ----- one more request, its reply streamed in four-character pieces -----
		const thought = "Looking at the payment flow first: the gateway, the queue and the store, and where each arrow ends. ".repeat(4);
		const reply = markdownReply(6000, 3);
		let sent = 0;
		const say = (u: unknown) => c.onUpdate(u);
		const standIn = {
			label: "Stand-in",
			info: { sessionId: "e2e-render", agentName: "Stand-in", authMethods: [], images: false },
			start: async () => standIn.info,
			authenticate: async () => standIn.info,
			cancel: () => undefined,
			setConfigOption: async () => undefined,
			setMode: async () => undefined,
			dispose: () => undefined,
			prompt: async () => {
				for (const p of pieces(thought, 4)) say({ sessionUpdate: "agent_thought_chunk", content: { type: "text", text: p } });
				say({ sessionUpdate: "tool_call", toolCallId: "now-a", title: "Read the diagram", status: "in_progress" });
				say({ sessionUpdate: "tool_call_update", toolCallId: "now-a", status: "completed" });
				// (one left running: the end of the request settles it)
				say({ sessionUpdate: "tool_call", toolCallId: "now-b", title: "Check the layout", status: "in_progress" });
				for (const p of pieces(reply, 4)) {
					say({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: p } });
					if (++sent % 16 === 0) await new Promise((r) => setImmediate(r));
				}
				return "end_turn";
			},
		};
		c.session = standIn;
		const idle0 = await busy.read();
		await pause(1000);
		// (what the page does in a second with nothing to do: taken off the figures below)
		const idle = less(await busy.read(), idle0);
		const t0 = Date.now();
		const b0 = await busy.read();
		await c.send("Tidy it once more");
		const mainMs = Date.now() - t0;
		await pause(1500);
		const streamedFor = (Date.now() - t0) / 1000;
		const stream = less(less(await busy.read(), b0), per(idle, 1 / streamedFor));
		const streamed = await chat.executeJavaScript(CHAT_TAKE);
		const shown: string = await chat.executeJavaScript(MESSAGES_HTML);
		// the chat drawn again from the whole transcript: it must show exactly what it showed
		const b1 = await busy.read();
		c.postState(true);
		await pause(1500);
		const redraw = less(less(await busy.read(), b1), per(idle, 1 / 1.5));
		const redrawn: string = await chat.executeJavaScript(MESSAGES_HTML);
		await chat.executeJavaScript(CHAT_TAKE);
		log("chatStream", {
			pieces: sent,
			replyChars: reply.length,
			transcriptItems: c.transcript.length,
			mainMs,
			pageBusyMs: per(stream, 1),
			idleBusyMsPerSec: per(idle, 1),
			messages: streamed.byType,
			htmlWrittenKb: round(streamed.html / 1024),
			fullRedrawBusyMs: per(redraw, 1),
			sameAsRedrawn: shown === redrawn,
		});
		if (shown !== redrawn) {
			const at = [...shown].findIndex((ch, i) => ch !== redrawn[i]);
			throw new Error(`The streamed chat differs from the same chat drawn again, from character ${at}: ${JSON.stringify(shown.slice(Math.max(0, at - 80), at + 80))} vs ${JSON.stringify(redrawn.slice(Math.max(0, at - 80), at + 80))}`);
		}

		// ----- state messages, as each selection change sends one -----
		let bytes = 0;
		const post = c.post.bind(c);
		c.post = (m: any) => {
			if (m?.type === "state") bytes = JSON.stringify(m).length;
			post(m);
		};
		c.postState();
		c.post = post;
		await pause(500);
		let stateMs = 0;
		const b2 = await busy.read();
		const t2 = Date.now();
		for (let i = 0; i < 30; i++) {
			const t = performance.now();
			c.postState();
			stateMs += performance.now() - t;
			await pause(20);
		}
		await pause(800);
		const states = less(less(await busy.read(), b2), per(idle, 1000 / (Date.now() - t2)));
		const selections = await chat.executeJavaScript(CHAT_TAKE);
		log("chatStates", { states: selections.byType.state, kbEach: round(bytes / 1024), mainMsEach: round(stateMs / 30, 2), pageBusyMsEach: per(states, 30) });
		busy.stop();

		// ----- a request stopped while the agent waits to be allowed something: the chat shows what drawing it again shows -----
		const auto = c.autoApprove;
		c.autoApprove = false;
		try {
			c.session = {
				...standIn,
				prompt: async () => {
					say({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Let me change the page.\n\nFirst the" } });
					say({ sessionUpdate: "tool_call", toolCallId: "ask-a", title: "Edit the diagram", status: "in_progress" });
					const asked = await c.requestPermission(
						{ sessionId: "e2e-render", toolCall: { toolCallId: "ask-a", title: "drawio_apply_edits", rawInput: { operations: 2 } }, options: [{ optionId: "yes", name: "Allow", kind: "allow_once" }, { optionId: "no", name: "Reject", kind: "reject_once" }] },
						new AbortController().signal
					);
					return asked.outcome === "cancelled" ? "cancelled" : "end_turn";
				},
			};
			const asking = c.send("Change it");
			await pause(800);
			c.stop();
			await asking;
			await pause(1000);
			const stopped: string = await chat.executeJavaScript(MESSAGES_HTML);
			c.postState(true);
			await pause(1000);
			const stoppedAgain: string = await chat.executeJavaScript(MESSAGES_HTML);
			log("chatStopped", { sameAsRedrawn: stopped === stoppedAgain, cards: (stopped.match(/class="[^"]*perm/g) ?? []).length });
			if (stopped !== stoppedAgain) {
				const at = [...stopped].findIndex((ch, i) => ch !== stoppedAgain[i]);
				throw new Error(`A stopped request leaves the chat other than it is drawn again, from character ${at}: ${JSON.stringify(stopped.slice(Math.max(0, at - 80), at + 80))} vs ${JSON.stringify(stoppedAgain.slice(Math.max(0, at - 80), at + 80))}`);
			}
		} finally {
			c.autoApprove = auto;
		}
	} finally {
		c.session = undefined;
		w.chat.dispose();
		w.win.destroy();
	}
}

// ----- an Excalidraw drawing's review -----

/**
 * --excalidraw: a drawing with 400 changes waiting for review, one of them dragged across the
 * canvas and then the view panned: the page's busy time per step, the time spent following the
 * review, and how often the app and the chat hear of it.
 */
export async function runReviewWork(server: StaticServer, log: (k: string, v: unknown) => void): Promise<void> {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "omnidraw-review-"));
	const file = path.join(dir, "Review.excalidraw");
	fs.writeFileSync(file, JSON.stringify({ type: "excalidraw", version: 2, source: "e2e", elements: [], appState: {}, files: {} }));
	const w = await ExcalidrawWindow.open(server, file);
	if (!w) throw new Error("The drawing for the review measures did not open.");
	const ed = w.editorView.webContents;
	const c = w.chat as any;
	const busy = await busyTime(ed);
	try {
		await w.whenLoaded();
		await pause(1500);
		const operations = Array.from({ length: 400 }, (_, i) => ({ op: "add", type: "rectangle", id: `r${i}`, x: (i % 20) * 90, y: Math.floor(i / 20) * 70, width: 80, height: 50, backgroundColor: "#a5d8ff" }));
		await (w as any).mcp.call("excalidraw_apply_operations", { operations });
		await pause(1500);
		// (the review's own work, timed where the page calls it)
		await ed.executeJavaScript(`(() => {
			const ai = window.omnidrawExcalidraw.ai;
			const follow = ai.sceneChanged.bind(ai);
			window.__review = { calls: 0, ms: 0 };
			ai.sceneChanged = () => { const t = performance.now(); try { follow(); } finally { window.__review.calls++; window.__review.ms += performance.now() - t; } };
			window.omnidrawExcalidraw.api.updateScene({ appState: { scrollX: 60, scrollY: 60, zoom: { value: 1 } } });
			return true;
		})()`);
		await pause(600);
		let chatStates = 0;
		const postState = c.postState.bind(c);
		c.postState = (...a: unknown[]) => (chatStates++, postState(...a));
		const at: { x: number; y: number; pending: number } = await ed.executeJavaScript(`(() => {
			const { api } = window.omnidrawExcalidraw; const s = api.getAppState(); const e = api.getSceneElements().find((x) => x.id === "r21");
			const z = s.zoom.value;
			return { x: Math.round((e.x + e.width / 2 + s.scrollX) * z + s.offsetLeft), y: Math.round((e.y + e.height / 2 + s.scrollY) * z + s.offsetTop), pending: document.querySelectorAll("#review-outlines rect").length };
		})()`);
		// ----- one pending shape dragged, 60 moves -----
		const b0 = await busy.read();
		ed.sendInputEvent({ type: "mouseDown", x: at.x, y: at.y, button: "left", clickCount: 1 });
		for (let i = 1; i <= 60; i++) {
			ed.sendInputEvent({ type: "mouseMove", x: at.x + i * 3, y: at.y + i, button: "left", modifiers: ["leftbuttondown"] });
			await pause(20);
		}
		ed.sendInputEvent({ type: "mouseUp", x: at.x + 180, y: at.y + 60, button: "left", clickCount: 1 });
		await pause(800);
		const drag = per(less(await busy.read(), b0), 60);
		const followed: { calls: number; ms: number } = await ed.executeJavaScript(`(() => { const r = window.__review; const out = { calls: r.calls, ms: r.ms }; r.calls = 0; r.ms = 0; return out; })()`);
		const moved = await ed.executeJavaScript(`(() => { const e = window.omnidrawExcalidraw.api.getSceneElements().find((x) => x.id === "r21"); return { x: e.x, y: e.y }; })()`);
		log("reviewDrag", { pending: at.pending, moves: 60, moved, busyMsPerMove: drag, followCalls: followed.calls, followMsEach: round(followed.ms / Math.max(1, followed.calls), 2), chatStates });

		// ----- the view panned, 60 steps, with the review's outlines on it -----
		chatStates = 0;
		const b1 = await busy.read();
		await ed.executeJavaScript(`(async () => {
			const { api } = window.omnidrawExcalidraw;
			for (let i = 0; i < 60; i++) {
				const s = api.getAppState();
				api.updateScene({ appState: { scrollX: s.scrollX - 4, scrollY: s.scrollY - 2 } });
				await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
			}
			return true;
		})()`);
		await pause(500);
		const pan = per(less(await busy.read(), b1), 60);
		const outlinesAfter = await ed.executeJavaScript(`document.querySelectorAll("#review-outlines rect").length`);
		log("reviewPan", { steps: 60, busyMsPerStep: pan, outlines: outlinesAfter, chatStates });
		c.postState = postState;
		if (outlinesAfter !== at.pending) throw new Error(`The review's outlines changed while the view moved: ${at.pending} before, ${outlinesAfter} after.`);
	} finally {
		busy.stop();
		w.chat.dispose();
		w.win.destroy();
	}
}
