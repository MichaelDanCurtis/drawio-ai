import { boardLink, parseBoardLink, socketUrl, type BoardLink, type ClientMessage, type PadLink, type ServerMessage } from "./protocol";

/**
 * The board itself: the calls that make and end one, and the socket to the pad it is in. See
 * docs/omnipad-boards-protocol.md. The link and the owner key are secrets: nothing here logs
 * them, and what is reported of a failure is the server's status, never an address with an id.
 */

export class BoardError extends Error {}

/** The diagram is in a private pad, and nothing held here lets this person in: an invite is needed. */
export class NeedsInvite extends BoardError {}

/** The most of an answer that is read: what these calls are answered with is a few lines. */
const MAX_ANSWER = 1024 * 1024;

/**
 * Asks the server and reads its answer, as JSON where it is JSON (`json` is undefined where it
 * is not, or is too long to be one of these answers). The time limit covers the whole of it: a
 * server that sends its headers and then goes quiet has not answered in time either.
 */
async function call(url: string, init: RequestInit, timeoutMs = 20_000): Promise<{ status: number; ok: boolean; json: any }> {
	const stop = new AbortController();
	const timer = setTimeout(() => stop.abort(), timeoutMs);
	try {
		const res = await fetch(url, { ...init, signal: stop.signal, redirect: "error" });
		const parts: Uint8Array[] = [];
		let size = 0;
		if (res.body) {
			for await (const part of res.body as any as AsyncIterable<Uint8Array>) {
				size += part.length;
				if (size > MAX_ANSWER) {
					stop.abort();
					break;
				}
				parts.push(part);
			}
		}
		let json: any;
		if (size <= MAX_ANSWER) {
			try {
				json = JSON.parse(Buffer.concat(parts).toString("utf8"));
			} catch {
				json = undefined;
			}
		}
		return { status: res.status, ok: res.ok, json };
	} catch (e: any) {
		throw new BoardError(stop.signal.aborted ? "The OmniPad server did not answer in time." : `The OmniPad server could not be reached (${String(e?.cause?.code ?? e?.code ?? "no connection").slice(0, 40)}).`);
	} finally {
		clearTimeout(timer);
	}
}

/**
 * Whether a server is an OmniPad that can share diagrams, for Settings. It is asked for the
 * boards of a pad that is not there: nothing is made, changed or sent but that question.
 */
export async function checkServer(server: string, timeoutMs = 8_000): Promise<{ ok: boolean; text: string }> {
	let res: { status: number; ok: boolean; json: any };
	try {
		res = await call(`${server}/api/pads/omnidraw-check-${Math.random().toString(36).slice(2, 12)}/boards`, { method: "GET" }, timeoutMs);
	} catch (e: any) {
		return { ok: false, text: String(e?.message ?? e) };
	}
	if (res.ok) {
		if (Array.isArray(res.json)) return { ok: true, text: "This server can share diagrams." };
		return { ok: false, text: "Something answers at that address, but not as an OmniPad server does." };
	}
	if (res.status === 404 || res.status === 405) return { ok: false, text: "Something answers at that address, but it has no boards: it is not an OmniPad server that can share diagrams." };
	return { ok: false, text: `The server answered with an error (${res.status}).` };
}

/**
 * Puts a diagram on the server as a shared board: a pad of its own, holding that one board.
 * `publicLink`: the link as the server itself writes it, when it knows its public address and
 * the link is to this same board. It is what is shown and handed to others, so that a server
 * that is reached under one name and known under another gives out the name it goes by; this
 * app keeps talking to the address it was given.
 */
export async function createBoard(server: string, board: { title: string; xml: string }): Promise<{ link: BoardLink; ownerKey: string; publicLink?: string }> {
	const res = await call(`${server}/api/boards`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "drawio", title: board.title, content: board.xml }) });
	if (res.status === 404 || res.status === 405) throw new BoardError("That server has no boards: it is not an OmniPad that can share diagrams (yet).");
	if (res.status === 413) throw new BoardError("The diagram is too large to share.");
	// (the server lets one address start only so many in a while)
	if (res.status === 503 || res.status === 429) throw new BoardError("The OmniPad server is not taking another shared diagram from here just now. Try again in a few minutes.");
	if (!res.ok) throw new BoardError(`The OmniPad server would not make a board (${res.status}).`);
	const made: any = res.json;
	// (read through a link, so that what comes back is held to what a link may be)
	const link = typeof made?.pad === "string" && typeof made?.board === "string" ? parseBoardLink(`${server}/b/${made.pad}/${made.board}`) : undefined;
	if (!link || typeof made.owner_key !== "string" || !made.owner_key) throw new BoardError("The OmniPad server's answer was not a board.");
	const named = typeof made.link === "string" ? parseBoardLink(made.link) : undefined;
	const publicLink = named && named.pad === link.pad && named.board === link.board ? boardLink(named) : undefined;
	return { link, ownerKey: made.owner_key, ...(publicLink ? { publicLink } : {}) };
}

/**
 * Passes to private pads, for as long as the app runs. OmniPad gives a guest one when they join
 * with an invite; it is what lets them in again (a ticket for each connection) without using the
 * invite up once more. It is a secret: kept in memory only, never written, logged, shown or sent
 * to an agent, and sent only to the server that gave it, for the pad it is for.
 */
const passes = new Map<string, string>();
const passKey = (p: PadLink) => `${p.server} ${p.pad}`;

/** Whether this app holds a pass to a pad (tests look). */
export function holdsPass(p: PadLink): boolean {
	return passes.has(passKey(p));
}

/** Lets go of every pass (tests start over with this). */
export function forgetPasses(): void {
	passes.clear();
}

function padHeaders(p: PadLink): Record<string, string> {
	const pass = passes.get(passKey(p));
	return pass ? { "x-pad-pass": pass } : {};
}

/** What a server says went wrong, as a line that can be shown: its own words, kept short and plain. */
function said(json: any): string | undefined {
	const text = typeof json?.error === "string" ? json.error.replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, 200) : "";
	return text || undefined;
}

export interface PadBoard {
	id: string;
	name: string;
	kind: string;
}

/**
 * A pad's boards: "private" when the pad is private and nothing held here lets this person in,
 * "gone" when it is not there (a shared board that has ended).
 */
export async function padBoards(p: PadLink): Promise<PadBoard[] | "private" | "gone"> {
	const res = await call(`${p.server}/api/pads/${p.pad}/boards`, { method: "GET", headers: padHeaders(p) });
	if (res.status === 404) return "gone";
	if (res.status === 401 || res.status === 403) return "private";
	if (!res.ok) throw new BoardError(`The OmniPad server would not say what is in the pad (${res.status}).`);
	if (!Array.isArray(res.json)) throw new BoardError("The OmniPad server's answer was not a list of boards.");
	return res.json
		.filter((b: any) => typeof b?.id === "string" && b.id.length <= 64)
		.slice(0, 100)
		.map((b: any) => ({ id: b.id, name: typeof b.name === "string" && b.name.trim() ? b.name.trim().slice(0, 80) : "Untitled", kind: String(b.kind ?? "") }));
}

/** Whether a board is there to join. */
export async function boardExists(link: BoardLink): Promise<boolean> {
	const boards = await padBoards(link);
	if (boards === "gone") return false;
	if (boards === "private") throw new NeedsInvite("That diagram is in a private pad. Paste the invite link or code its owner gave you.");
	return boards.some((b) => b.id === link.board);
}

/**
 * Uses an invite to a private pad. A guest gets a pass, kept here (see `passes`); someone who is
 * already in keeps what they have. The role is what the invite gives: editor or viewer.
 */
export async function joinPad(p: PadLink, code: string, name: string): Promise<{ role: "editor" | "viewer" }> {
	const res = await call(`${p.server}/api/pads/${p.pad}/join`, {
		method: "POST",
		headers: { "content-type": "application/json", ...padHeaders(p) },
		body: JSON.stringify({ code, name: name.slice(0, 60) || undefined }),
	});
	if (res.status === 404 || res.status === 405) throw new BoardError("That server cannot let anyone into a private pad: it has no invites.");
	if (res.status === 429 || res.status === 503) throw new BoardError("The OmniPad server is not taking invites from here just now. Try again in a few minutes.");
	if (!res.ok) throw new BoardError(`That invite did not work${said(res.json) ? `: ${said(res.json)}` : ` (${res.status})`}`);
	const pass = res.json?.pass;
	if (typeof pass === "string" && pass.length <= 256 && /^[\x21-\x7e]+$/.test(pass)) passes.set(passKey(p), pass);
	return { role: res.json?.role === "viewer" ? "viewer" : "editor" };
}

/**
 * A ticket for one connection to a private pad, asked for with the pass held for it (none: the
 * pad is open to this person as it is, and needs none). It works once and for a minute, so it is
 * asked for just before the connection is made. A pass that no longer works is let go of.
 */
export async function padTicket(p: PadLink): Promise<{ ticket?: string; role: "editor" | "viewer" }> {
	if (!passes.has(passKey(p))) return { role: "editor" };
	const res = await call(`${p.server}/api/pads/${p.pad}/ticket`, { method: "POST", headers: padHeaders(p) });
	if (res.status === 401 || res.status === 403) {
		passes.delete(passKey(p));
		throw new NeedsInvite("You are no longer let into that private pad (its owner may have removed you). Paste a new invite link or code.");
	}
	if (res.status === 404) throw new BoardError("That link leads to no shared diagram: sharing was stopped, or the link is not whole.");
	if (!res.ok) throw new BoardError(`The OmniPad server would not open the pad (${res.status}).`);
	const ticket = typeof res.json?.ticket === "string" && res.json.ticket.length <= 512 ? res.json.ticket : undefined;
	return { ...(ticket ? { ticket } : {}), role: res.json?.role === "viewer" ? "viewer" : "editor" };
}

/**
 * Works out the board to join, letting this person into its pad first when the pad is private:
 * with the pass held for it, or else with the invite given (`code`). Without a board (an invite
 * link names only the pad), the pad's diagram, or `choices` when it has more than one.
 */
export async function findBoard(where: { pad: PadLink; board?: string; code?: string; name: string }): Promise<{ link: BoardLink } | { choices: PadBoard[] }> {
	const { pad, board, code } = where;
	const gone = "That link leads to no shared diagram: sharing was stopped, or the link is not whole.";
	let boards = await padBoards(pad);
	if (boards === "private") {
		const had = holdsPass(pad);
		// (a pass that is refused no longer works: whoever let this person in has taken it back)
		passes.delete(passKey(pad));
		if (!code) throw new NeedsInvite(had ? "You are no longer let into that private pad (its owner may have removed you). Paste a new invite link or code." : "That diagram is in a private pad. Paste the invite link or code its owner gave you.");
		await joinPad(pad, code, where.name);
		boards = await padBoards(pad);
		if (boards === "private") throw new BoardError("The invite was taken, but the pad still would not open. Ask its owner for a new one.");
	} else if (code && holdsPass(pad)) {
		// An invite given by someone already in: it may give more than they have (editing, to someone who
		// could only look), and the server raises their pass to it. One that gives nothing new, or is used
		// up by now (theirs, from before), leaves them as they are.
		await joinPad(pad, code, where.name).catch(() => undefined);
	}
	if (boards === "gone") throw new BoardError(gone);
	// (a named board is not looked for in the list: OmniPad lists the boards of a pad only while it
	// has the pad in hand, and the pad's own connection says in words when a board is not there)
	if (board) return { link: { ...pad, board } };
	const diagrams = boards.filter((b) => b.kind === "drawio");
	if (diagrams.length === 1) return { link: { ...pad, board: diagrams[0].id } };
	if (diagrams.length === 0) throw new BoardError("There is no diagram in that pad to join right now. OmniDraw joins a pad's Structured tabs; ask its owner to open one.");
	return { choices: diagrams };
}

/** Ends a shared board, and with it the pad it was given: everyone on it is told. Only who shared it can. */
export async function closeBoard(link: BoardLink, ownerKey: string): Promise<void> {
	// (waited for when a window closes: a server that does not answer must not hold that up for long)
	await call(`${link.server}/api/boards/${link.pad}`, { method: "DELETE", headers: { "x-board-owner": ownerKey } }, 4_000).catch(() => undefined);
}

export interface BoardSocket {
	send(msg: ClientMessage): void;
	close(): void;
}

/**
 * Opens the socket to a board's pad (a private pad's with a ticket from `padTicket`). `onMessage`
 * gets what the pad says; `onEnd` is called once when the connection is gone for any reason other
 * than `close()` here.
 */
export function openBoard(link: BoardLink, handlers: { onOpen(): void; onMessage(msg: ServerMessage): void; onEnd(why: string): void }, ticket?: string): BoardSocket {
	// (with a ticket the address is a secret: it is not kept, logged or shown)
	const ws = new WebSocket(socketUrl(link, ticket));
	let done = false;
	const end = (why: string) => {
		if (done) return;
		done = true;
		handlers.onEnd(why);
	};
	ws.addEventListener("open", () => handlers.onOpen());
	ws.addEventListener("message", (e) => {
		if (typeof e.data !== "string") return;
		let msg: ServerMessage;
		try {
			msg = JSON.parse(e.data);
		} catch {
			return;
		}
		if (msg && typeof msg === "object") handlers.onMessage(msg);
	});
	ws.addEventListener("close", () => end("The connection to the board was lost."));
	ws.addEventListener("error", () => end("The board could not be reached."));
	return {
		send(msg) {
			if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
		},
		close() {
			done = true;
			try {
				ws.close();
			} catch {
				// already closed
			}
		},
	};
}
