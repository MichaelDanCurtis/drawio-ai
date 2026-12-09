// The local server the editor pages load from (src/main/staticServer.ts): the app's files carry a
// validator, so a new window asks whether what it has is still good instead of fetching it again.
// Run from standalone/: node --test test/static-server.test.js
const { test, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
require("./helpers/ts");

// (what the server needs of Electron: that the app runs from its sources)
require.cache[require.resolve("electron")] = { exports: { app: { isPackaged: false, getAppPath: () => path.resolve(__dirname, "..") } } };
// (the editor page the server fills in is HTML that the build inlines)
require.extensions[".html"] = (m, f) => {
	m.exports = fs.readFileSync(f, "utf8");
};

// a webapp of its own, with one script in it
const webapp = fs.mkdtempSync(path.join(os.tmpdir(), "omnidraw-webapp-"));
fs.mkdirSync(path.join(webapp, "js"));
fs.writeFileSync(path.join(webapp, "js", "app.min.js"), "var drawio = 1;\n");
process.env.DRAWAI_WEBAPP = webapp;
const { StaticServer } = require("../src/main/staticServer");

const server = new StaticServer();
after(() => {
	server.dispose();
	fs.rmSync(webapp, { recursive: true, force: true });
});

function get(url, headers = {}) {
	return new Promise((resolve, reject) => {
		http
			.get(url, { headers }, (res) => {
				let body = "";
				res.on("data", (d) => (body += d));
				res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body }));
			})
			.on("error", reject);
	});
}

test("a file comes with a validator; asked again with it, the answer is that it has not changed", async () => {
	await server.start();
	const url = `${server.base}/webapp/js/app.min.js`;
	const first = await get(url);
	assert.equal(first.status, 200);
	assert.equal(first.body, "var drawio = 1;\n");
	assert.equal(first.headers["cache-control"], "no-cache", "kept, but asked about each time");
	assert.ok(first.headers.etag && first.headers["last-modified"]);
	const again = await get(url, { "if-none-match": first.headers.etag });
	assert.deepEqual([again.status, again.body], [304, ""]);
	// a file that changed is sent again, with a new validator
	fs.writeFileSync(path.join(webapp, "js", "app.min.js"), "var drawio = 22;\n");
	const changed = await get(url, { "if-none-match": first.headers.etag });
	assert.deepEqual([changed.status, changed.body], [200, "var drawio = 22;\n"]);
	assert.notEqual(changed.headers.etag, first.headers.etag);
	assert.equal((await get(`${server.base}/webapp/js/missing.js`)).status, 404);
});
