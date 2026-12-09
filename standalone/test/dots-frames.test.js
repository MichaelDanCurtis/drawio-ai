// The dot animations' frames (ui/dots.js, ui/dot-object.js), on a display the test runs: they draw
// about 30 frames a second without asking for every frame the display shows, and in a window behind
// others they stand still where they were and go on from there once in front again.
// Run from standalone/: node --test test/dots-frames.test.js
const { test } = require("node:test");
const assert = require("node:assert/strict");

/** A window whose display shows `hz` frames a second, with timers, on a clock the test moves. */
function fakeWindow(hz) {
	const frameMs = 1000 / hz;
	let now = 0, nextFrame = frameMs, ids = 0;
	const frames = new Map(), timers = new Map();
	const win = {
		asked: 0,
		performance: { now: () => now },
		requestAnimationFrame: (cb) => (win.asked++, frames.set(++ids, cb), ids),
		cancelAnimationFrame: (id) => frames.delete(id),
		setTimeout: (cb, ms) => (timers.set(++ids, { at: now + Math.max(0, ms), cb }), ids),
		clearTimeout: (id) => timers.delete(id),
		getComputedStyle: () => ({ getPropertyValue: () => "" }),
		devicePixelRatio: 1,
		waiting: () => frames.size + timers.size,
		/** Runs the display and the timers for `ms`. */
		run(ms) {
			const until = now + ms;
			for (;;) {
				const timer = [...timers.entries()].sort((a, b) => a[1].at - b[1].at)[0];
				const t = Math.min(nextFrame, timer ? timer[1].at : Infinity);
				if (t > until) return void (now = until);
				now = t;
				if (timer && timer[1].at === t) {
					timers.delete(timer[0]);
					timer[1].cb();
					continue;
				}
				nextFrame += frameMs;
				const due = [...frames.values()];
				frames.clear();
				for (const cb of due) cb(now);
			}
		},
	};
	return win;
}

/** A canvas and a 2D context that only counts the frames drawn on it (each starts with a clear of the whole canvas). */
function fakeCanvas() {
	const counts = { draws: 0 };
	const ctx = new Proxy({}, { get: (_o, k) => (k === "clearRect" ? () => counts.draws++ : () => undefined), set: () => true });
	const canvas = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 140, height: 70 }), ownerDocument: {}, width: 0, height: 0, dataset: {} };
	return { canvas, ctx, counts };
}

/** Records the time each frame is drawn for. */
function times(engine) {
	const out = [];
	const draw = engine.draw.bind(engine);
	engine.draw = (t) => (out.push(t), draw(t));
	return out;
}

for (const hz of [60, 120]) {
	test(`the dot field at ${hz} Hz: about 30 frames a second, without asking for the frames between them`, async () => {
		const { DotEngine } = await import("../src/renderer/ui/dots.js");
		const win = fakeWindow(hz);
		const { canvas, ctx, counts } = fakeCanvas();
		const e = new DotEngine(canvas, ctx, { live: true }, win);
		e.resize();
		win.run(100);
		const d0 = counts.draws, a0 = win.asked;
		win.run(3000);
		const draws = counts.draws - d0, asked = win.asked - a0;
		assert.ok(draws >= 87 && draws <= 91, `${draws} frames drawn in 3 s`);
		// (at most one frame asked for that comes too early, when the display's frames do not fall on the budget's)
		assert.ok(asked <= draws * (hz > 60 ? 2 : 1) + 2, `${asked} frames asked for, for ${draws} drawn`);
		assert.equal(e.stats().running, true);
		e.stop();
		assert.equal(e.stats().running, false);
		assert.equal(win.waiting(), 0, "stopping it leaves no frame or timer waiting");
	});
}

test("the dot field behind other windows: stands still where it was, draws again only when asked, then goes on from there", async () => {
	const { DotEngine } = await import("../src/renderer/ui/dots.js");
	const win = fakeWindow(60);
	const { canvas, ctx, counts } = fakeCanvas();
	const e = new DotEngine(canvas, ctx, { live: true }, win);
	const drawn = times(e);
	e.resize();
	win.run(1000);
	const last = drawn[drawn.length - 1];
	e.setFront(false);
	win.run(50);
	const behind = counts.draws;
	win.run(5000);
	assert.equal(counts.draws, behind, "nothing is drawn behind other windows");
	assert.equal(win.waiting(), 0, "and no frame or timer waits");
	assert.equal(e.stats().running, false);
	// the pointer and a ripple do nothing there
	e.point(20, 20);
	e.pulse(0.5, 0.5);
	win.run(500);
	assert.equal(counts.draws, behind);
	// a theme change: one frame, the same as before
	e.readColours();
	win.run(100);
	assert.equal(counts.draws, behind + 1);
	assert.ok(drawn.slice(-2).every((t) => Math.abs(t - drawn[drawn.length - 1]) < 1e-9), "the frame drawn behind is the one it stood still at");
	assert.ok(drawn[drawn.length - 1] - last < 34, "which is where it was when its window went behind");
	// in front again: it moves on from where it stood
	e.setFront(true);
	win.run(1000);
	assert.ok(counts.draws - behind - 1 >= 28, "it moves again in front");
	const resumed = drawn.slice(drawn.indexOf(drawn[drawn.length - 1]) - 30);
	assert.ok(resumed[0] - last < 70, "its clock did not run on while it was behind");
});

test("the chat's dot object: turns in at the display's rate, then morphs at about 30 frames a second, and stands still behind other windows", async () => {
	const { DotObject } = await import("../src/renderer/ui/dot-object.js");
	const win = fakeWindow(120);
	const { canvas, ctx, counts } = fakeCanvas();
	const o = new DotObject(canvas, ctx, { morph: ["planes", "cube", "sphere"], hold: 400, morphMs: 300 }, win);
	o.resize();
	win.run(1000);
	assert.ok(counts.draws >= 110, `it turns in at every frame of the display (${counts.draws})`);
	win.run(500);
	const d0 = counts.draws, a0 = win.asked;
	win.run(3000);
	const draws = counts.draws - d0, asked = win.asked - a0;
	assert.ok(draws >= 87 && draws <= 91, `${draws} frames drawn in 3 s once it has turned in`);
	assert.ok(asked <= draws * 2 + 2, `${asked} frames asked for, for ${draws} drawn`);
	const shapes = new Set();
	const watch = () => shapes.add(canvas.dataset.shape);
	for (let i = 0; i < 20; i++) (win.run(100), watch());
	assert.ok(shapes.size >= 2, "it changes shape in front");

	o.setFront(false);
	win.run(50);
	const shape = canvas.dataset.shape, behind = counts.draws;
	win.run(5000);
	assert.equal(canvas.dataset.shape, shape, "behind other windows it keeps its shape");
	assert.equal(counts.draws, behind, "and draws nothing");
	assert.equal(win.waiting(), 0);
	o.point(30, 30);
	win.run(500);
	assert.equal(counts.draws, behind, "the pointer does not move it there");
	o.setFront(true);
	win.run(2000);
	assert.ok(counts.draws - behind >= 55, "it moves again in front");
	o.stop();
	assert.equal(win.waiting(), 0);
});

test("the chat's dot object keeps one frame loop however many times it changes shape", async () => {
	const { DotObject } = await import("../src/renderer/ui/dot-object.js");
	const win = fakeWindow(60);
	const { canvas, ctx, counts } = fakeCanvas();
	// (a shape held for 400 ms, then 300 ms of morphing: about 85 changes of shape in a minute)
	const o = new DotObject(canvas, ctx, { morph: ["planes", "cube", "sphere"], hold: 400, morphMs: 300 }, win);
	o.resize();
	win.run(60_000);
	const d0 = counts.draws, a0 = win.asked;
	win.run(3000);
	const draws = counts.draws - d0, asked = win.asked - a0;
	assert.ok(draws >= 87 && draws <= 91, `${draws} frames drawn in 3 s`);
	// (each change of shape asks for its first frame at once: a few more than are drawn, not a loop more each time)
	assert.ok(asked <= draws * 1.2, `after a minute it asks for ${asked} frames to draw ${draws}`);
	o.stop();
	assert.equal(win.waiting(), 0, "and stopping it stops all of it");
});

test("a page is in front unless the app marks its window as behind", async () => {
	const { watchFront } = await import("../src/renderer/ui/dots.js");
	const root = { dataset: {} };
	const seen = [];
	let observe;
	global.MutationObserver = class {
		constructor(fn) {
			observe = fn;
		}
		observe() {}
		disconnect() {
			observe = undefined;
		}
	};
	try {
		const stop = watchFront({ document: { documentElement: root } }, (front) => seen.push(front));
		root.dataset.window = "back";
		observe();
		delete root.dataset.window;
		observe();
		stop();
		assert.deepEqual(seen, [true, false, true]);
		assert.equal(observe, undefined);
	} finally {
		delete global.MutationObserver;
	}
});
