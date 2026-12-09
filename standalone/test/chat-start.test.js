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
