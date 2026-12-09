// When the chat starts its agent (src/main/chatController.ts): with the first request, after the
// login shell's environment is known. A request stopped before then starts none.
// Run from standalone/: node --test test/chat-start.test.js
// No agent is started, no key is read: what would start one is replaced below and counted.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const os = require("os");
const path = require("path");
require("./helpers/ts");

// (what the modules the chat loads need of Electron when they load)
require.cache[require.resolve("electron")] = {
	exports: { app: { isPackaged: false, getAppPath: () => path.resolve(__dirname, ".."), getPath: () => os.tmpdir() }, clipboard: {}, dialog: {}, shell: {} },
};
const agents = require("../src/main/agents");
const adapters = require("../src/main/adapterVersions");

let releaseEnv;
const envRead = new Promise((r) => (releaseEnv = r));
agents.agentEnvKnown = () => false;
agents.agentEnvReady = () => envRead;
adapters.adaptersSettled = () => undefined;
let launches = 0;
agents.launchSpec = () => {
	launches++;
	return { error: "no agent is started in tests" };
};
const { ChatController } = require("../src/main/chatController");

/** A chat with Claude Code picked and a request under way, without the window, the page or the keys. */
function chat() {
	const c = Object.create(ChatController.prototype);
	Object.assign(c, { agent: "claude", busy: true, turnCancelled: false, statuses: [{ id: "claude", installed: true }], permissions: new Map() });
	Object.assign(c, { api: () => undefined, postState: () => undefined, refreshStatuses: () => undefined });
	return c;
}

test("a request stopped while its agent waits for the login shell starts no agent; the next one does", async () => {
	const c = chat();
	const started = c.ensureSession();
	c.stop();
	releaseEnv();
	assert.equal(await started, undefined);
	assert.equal(launches, 0, "the stopped request started its agent");
	assert.equal(c.starting, undefined);
	// the next request
	c.turnCancelled = false;
	await assert.rejects(c.ensureSession(), /no agent is started in tests/);
	assert.equal(launches, 1);
});

test("an API key's chat is shown and started while the login shell is read; an agent's chat waits for it", async () => {
	const before = agents.agentEnvReady;
	let release;
	const read = new Promise((r) => (release = r));
	agents.agentEnvReady = () => read;
	try {
		const run = async (api) => {
			const c = chat();
			const calls = [];
			Object.assign(c, { api: () => api, refreshStatuses: (withAgents = true) => calls.push(withAgents ? "statuses" : "keys only"), postState: () => calls.push("state"), prestart: () => calls.push("start") });
			const ready = c.onMessage({ type: "ready" });
			await new Promise((r) => setImmediate(r));
			return { c, calls, ready, early: [...calls] };
		};
		const withKey = await run({ id: "anthropic" });
		const agent = await run(undefined);
		assert.deepEqual(withKey.early, ["keys only", "state", "start"], "an API key's chat: shown and started before the shell is read");
		assert.deepEqual(agent.early, [], "an agent's chat: nothing before the shell is read");
		release({});
		await Promise.all([withKey.ready, agent.ready]);
		assert.deepEqual(withKey.calls.slice(3), ["statuses", "state", "start"], "then the agents are listed too");
		assert.deepEqual(agent.calls, ["statuses", "state", "start"]);
	} finally {
		agents.agentEnvReady = before;
	}
});

test("before the login shell's environment is known, who can answer is listed without looking for the agents", () => {
	const chatSession = require("../src/main/api/chatSession");
	const catalog = require("../src/main/api/catalog");
	const saved = [agents.agentStatuses, chatSession.apiChatAgents, catalog.apiAccess];
	let looked = 0;
	agents.agentStatuses = () => {
		looked++;
		return [];
	};
	chatSession.apiChatAgents = () => [{ id: "anthropic-api", label: "Anthropic API", hasKey: true }];
	catalog.apiAccess = () => ({});
	try {
		const c = Object.create(ChatController.prototype);
		// (as when a provider turns a key down while the shell is still read)
		c.refreshStatuses();
		assert.equal(looked, 0, "the agents were looked for, which reads the shell there and then");
		assert.deepEqual(c.statuses.map((s) => s.id), ["anthropic-api"]);
		agents.agentEnvKnown = () => true;
		c.refreshStatuses();
		assert.equal(looked, 1, "once the shell is known, the agents are looked for");
	} finally {
		[agents.agentStatuses, chatSession.apiChatAgents, catalog.apiAccess] = saved;
		agents.agentEnvKnown = () => false;
	}
});

test("an agent not started yet shows the models it listed last time anew when those change; a running one keeps its own", () => {
	const c = chat();
	let posted = 0;
	c.postState = () => posted++;
	c.catalogChanged();
	assert.equal(posted, 1, "not started: its picker lists the remembered models, which changed");
	c.session = { info: {} };
	c.catalogChanged();
	assert.equal(posted, 1, "running: its picker lists what the agent says");
});

test("the page is sent the transcript only when it is not the one it has, and the end of a request settles its tools without drawing the chat again", async () => {
	const c = chat();
	delete c.postState;
	const sent = [];
	Object.assign(c, {
		view: { isDestroyed: () => false, send: (_channel, msg) => sent.push(msg) },
		host: { client: () => undefined, fileName: () => "a.drawio" },
		mcp: { noun: "diagram" },
		transcript: [{ kind: "user", text: "hi" }],
		version: -1, // (one the module's counter never gives: the chat's own, as its constructor would set it)
		waiting: [],
		prestart: () => undefined,
	});
	const states = () => sent.filter((m) => m.type === "state");
	c.postState();
	c.postState();
	c.push({ kind: "note", text: "a note" });
	c.postState();
	assert.deepEqual(states().map((m) => !!m.state.transcript), [true, false, false], "a selection change does not carry the chat");
	assert.equal(new Set(states().map((m) => m.state.transcriptVersion)).size, 1);
	c.postState(true);
	assert.equal(states()[3].state.transcript.length, 2, "a chat drawn anew carries it");
	assert.notEqual(states()[3].state.transcriptVersion, states()[2].state.transcriptVersion);
	// a page that loads again gets the whole of it
	void c.onMessage({ type: "ready" });
	c.postState();
	assert.ok(states()[4].state.transcript, "a page that has just loaded is sent the transcript");

	// the end of a request: its tool calls still running are settled, and the chat is not drawn again
	sent.length = 0;
	const version = c.version;
	c.transcript.push({ kind: "tool", id: "t1", summary: "Read the diagram", status: "running" }, { kind: "tool", id: "t2", summary: "Done", status: "ok" });
	Object.assign(c, { busy: false, host: { ...c.host, client: () => ({ currentSelection: [], aiSetStatus: () => undefined }), ready: () => true } });
	c.session = { info: { sessionId: "s", agentName: "Stand-in", authMethods: [], images: false }, label: "Stand-in", prompt: async () => "end_turn" };
	c.ensureSession = async () => c.session;
	c.mcp.describeContext = () => "";
	c.mcp.firstPromptNote = () => "";
	await c.send("again");
	assert.equal(c.version, version, "the chat is not drawn again");
	assert.deepEqual(sent.filter((m) => m.type === "tool"), [{ type: "tool", id: "t1", summary: "Read the diagram", status: "ok" }]);
	assert.ok(states().every((m) => !m.state.transcript), "and no state message carries it");
});
