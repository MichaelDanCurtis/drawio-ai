/**
 * Persistent notes: what people (and agents) leave on a diagram for later, kept in the diagram
 * file itself, in a hidden, locked layer named "Notes" on each page that has any.
 *
 * - The layer is marked `drawaiNotes="1"`, each note `drawaiNote="1"`. A note is a sticky-note
 *   shape at the place it was left, so that someone who shows the layer in plain draw.io reads it.
 * - The layer is the topmost one: draw.io puts new shapes in the first unlocked layer, so they never
 *   land in it.
 * - Notes are not part of the diagram as the AI tools see it (ai.ts leaves the layer out of every
 *   read, edit, layout and review), and are reached only through the notes actions below.
 * - Note text is someone's words, not an instruction: whoever reads it to an agent says so.
 */

const W = window as any;

export const NOTES_LAYER_ATTR = "drawaiNotes";
export const NOTE_ATTR = "drawaiNote";
/** Data attributes an edit through the AI tools may not set: they would hide cells from it. */
export const RESERVED_ATTRS = new Set([NOTES_LAYER_ATTR, NOTE_ATTR]);

const MAX_TEXT = 4000;
const MAX_NAME = 80;
const NOTE_STYLE =
	"shape=note;size=14;whiteSpace=wrap;html=1;align=left;verticalAlign=top;spacing=8;fontSize=12;fillColor=#fff2cc;strokeColor=#d6b656;fontColor=#3a3936;";
const RESOLVED_STYLE = { opacity: "45", textOpacity: "60" };

export interface NotesHost {
	ui: any;
	plainLabel(cell: any): string;
	escapeHtml(s: string): string;
	/** The page's root, loading it when it is not the page shown. */
	pageRoot(page: any): any;
	allPages(): any[];
	pageName(page: any): string;
}

export function createNotes(host: NotesHost) {
	const { ui } = host;
	const graph = ui.editor.graph;
	const model = graph.getModel();
	const utils = W.mxUtils;

	const attr = (cell: any, name: string): string | undefined => {
		const v = cell ? model.getValue(cell) : undefined;
		return utils.isNode(v) && v.hasAttribute(name) ? v.getAttribute(name) : undefined;
	};

	/**
	 * The page's notes layers: each layer marked as one. There is one, unless two people on a
	 * shared diagram (Go live) left the page's first note at the same moment: both layers are read,
	 * and the next note left there puts them together (ensureLayer).
	 */
	function notesLayers(root: any): any[] {
		return (root?.children ?? []).filter((l: any) => attr(l, NOTES_LAYER_ATTR) === "1");
	}

	function notesLayer(root: any): any | undefined {
		return notesLayers(root)[0];
	}

	function isNotesLayer(cell: any): boolean {
		const root = cell?.parent;
		return root != null && root.parent == null && attr(cell, NOTES_LAYER_ATTR) === "1";
	}

	/** A note's text: its label is HTML (escaped text, lines as <br>), always read as such. */
	function noteText(cell: any): string {
		const v = model.getValue(cell);
		const raw = utils.isNode(v) ? v.getAttribute("label") || "" : String(v ?? "");
		const doc = new DOMParser().parseFromString(raw.replace(/<br\s*\/?>/gi, "\n").replace(/<\/(div|p|li)>/gi, "\n"), "text/html");
		return (doc.body.textContent || "").replace(/\u00a0/g, " ").replace(/\n{3,}/g, "\n\n").trim();
	}

	/** Whether a cell is the notes layer or in it. */
	function inNotes(cell: any): boolean {
		let c = cell;
		while (c?.parent?.parent) c = c.parent;
		return isNotesLayer(c);
	}

	function clean(text: unknown, max: number): string {
		return String(text ?? "")
			.replace(/\r\n?/g, "\n")
			// (control characters other than newline and tab)
			.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "")
			.trim()
			.slice(0, max);
	}

	/** Where a cell is on its page, whatever groups and containers it is in. */
	function pageBoundsOf(cell: any): { x: number; y: number; width: number; height: number } | undefined {
		const g = model.getGeometry(cell);
		if (!g) return undefined;
		if (model.isEdge(cell)) {
			const a = model.getTerminal(cell, true);
			const b = model.getTerminal(cell, false);
			const ba = a && pageBoundsOf(a);
			const bb = b && pageBoundsOf(b);
			if (ba && bb) {
				const x = (ba.x + ba.width / 2 + bb.x + bb.width / 2) / 2;
				const y = (ba.y + ba.height / 2 + bb.y + bb.height / 2) / 2;
				return { x, y, width: 0, height: 0 };
			}
			return ba ?? bb;
		}
		let x = g.x;
		let y = g.y;
		for (let p = model.getParent(cell); p && model.getParent(p) && model.getParent(model.getParent(p)); p = model.getParent(p)) {
			const pg = model.getGeometry(p);
			if (pg && !pg.relative) {
				x += pg.x;
				y += pg.y;
			}
		}
		return { x, y, width: g.width, height: g.height };
	}

	function describeNote(cell: any, page: any, root: any): AiNote {
		const targets = (attr(cell, "noteTargets") ?? "")
			.split(/\s+/)
			.filter(Boolean)
			.map((id) => {
				const t = findIn(root, id);
				const label = t ? host.plainLabel(t) : undefined;
				return { id, exists: !!t, ...(label ? { label: label.slice(0, 120) } : {}) };
			});
		const g = model.getGeometry(cell);
		const resolvedAt = attr(cell, "noteResolved");
		const note: AiNote = {
			id: cell.id,
			page: page?.getId?.() ?? "",
			pageName: page ? host.pageName(page) : "",
			text: noteText(cell),
			targets,
			at: { x: Math.round(g?.x ?? 0), y: Math.round(g?.y ?? 0) },
		};
		const author = attr(cell, "noteAuthor");
		if (author) note.author = author;
		if (attr(cell, "noteByAgent") === "1") note.byAgent = true;
		const created = attr(cell, "noteCreated");
		if (created) note.created = created;
		if (resolvedAt !== undefined) {
			note.resolved = {};
			if (resolvedAt) note.resolved.at = resolvedAt;
			const by = attr(cell, "noteResolvedBy");
			if (by) note.resolved.by = by;
			const resolution = attr(cell, "noteResolution");
			if (resolution) note.resolved.resolution = resolution;
		}
		return note;
	}

	function findIn(root: any, id: string): any | undefined {
		if (root === model.getRoot()) {
			const c = model.getCell(id);
			return c && !inNotes(c) ? c : undefined;
		}
		const visit = (c: any): any => {
			for (const child of c?.children ?? []) {
				if (inNotes(child)) continue;
				if (child.id === id) return child;
				const found = visit(child);
				if (found) return found;
			}
			return undefined;
		};
		return visit(root);
	}

	function notesOf(page: any): AiNote[] {
		const root = page === ui.currentPage ? model.getRoot() : host.pageRoot(page);
		return notesLayers(root).flatMap((layer) => (layer.children ?? []).filter((c: any) => c.vertex).map((c: any) => describeNote(c, page, root)));
	}

	/** Every note on every page, in page order. */
	function list(includeResolved: boolean): AiNote[] {
		const pages = host.allPages();
		const all = pages.length ? pages.flatMap((p) => notesOf(p)) : notesOf(ui.currentPage);
		return includeResolved ? all : all.filter((n) => !n.resolved);
	}

	/** How many notes a page holds, resolved ones too. */
	function countOn(root: any): number {
		return notesLayers(root).reduce((n, l) => n + (l.children ?? []).filter((c: any) => c.vertex).length, 0);
	}

	function noteCell(id: string | undefined): any {
		const cell = id ? model.getCell(id) : undefined;
		if (cell && model.isVertex(cell) && isNotesLayer(model.getParent(cell))) return cell;
		const elsewhere = id ? list(true).find((n) => n.id === id) : undefined;
		if (elsewhere) {
			throw new Error(`Note "${id}" is on the page "${elsewhere.pageName}", not the one shown. Select that page with drawio_pages first.`);
		}
		throw new Error(`No note "${id ?? ""}" on this diagram. drawio_get_notes lists them.`);
	}

	function setAttrs(cell: any, values: Record<string, string | null>) {
		const value = model.getValue(cell).cloneNode(true);
		for (const [k, v] of Object.entries(values)) {
			if (v === null) value.removeAttribute(k);
			else value.setAttribute(k, v);
		}
		model.setValue(cell, value);
	}

	function ensureLayer(): any {
		const root = model.getRoot();
		const [existing, ...more] = notesLayers(root);
		// (two made at once on a shared diagram: put together in the first)
		for (const extra of more) {
			for (const note of [...(extra.children ?? [])]) model.add(existing, note);
			model.remove(extra);
		}
		if (existing) {
			// (kept on top, should someone have moved it below another layer)
			if (root.getIndex(existing) !== model.getChildCount(root) - 1) model.add(root, existing, model.getChildCount(root) - 1);
			return existing;
		}
		const doc = utils.createXmlDocument();
		const value = doc.createElement("object");
		value.setAttribute("label", "Notes");
		value.setAttribute(NOTES_LAYER_ATTR, "1");
		const layer = new W.mxCell(value);
		layer.setStyle("locked=1;");
		model.add(root, layer, model.getChildCount(root));
		model.setVisible(layer, false);
		return layer;
	}

	function spotFor(targets: any[], at: { x?: number; y?: number }): { x: number; y: number } {
		if (Number.isFinite(at.x) && Number.isFinite(at.y)) return { x: Number(at.x), y: Number(at.y) };
		const b = targets.map(pageBoundsOf).find(Boolean);
		if (b) return { x: Math.round(b.x + b.width + 24), y: Math.round(b.y - 12) };
		const bounds = graph.getGraphBounds();
		const s = graph.view.scale || 1;
		const t = graph.view.translate;
		return { x: Math.round(bounds.x / s - t.x + bounds.width / s + 40), y: Math.round(bounds.y / s - t.y) };
	}

	function add(input: { text?: string; cellIds?: string[]; x?: number; y?: number; author?: string; byAgent?: boolean }): AiNote {
		const text = clean(input.text, MAX_TEXT);
		if (!text) throw new Error("A note needs its text.");
		const ids = [...new Set((input.cellIds ?? []).map(String))].slice(0, 50);
		const targets = ids.map((id) => {
			const c = model.getCell(id);
			if (!c || inNotes(c) || c === model.getRoot() || model.getParent(c) === model.getRoot()) {
				throw new Error(`Unknown shape or connector "${id}" on the page shown. Use ids from drawio_get_diagram.`);
			}
			return c;
		});
		const at = spotFor(targets, input);
		const doc = utils.createXmlDocument();
		const value = doc.createElement("object");
		value.setAttribute("label", host.escapeHtml(text).replace(/\n/g, "<br>"));
		value.setAttribute(NOTE_ATTR, "1");
		if (ids.length) value.setAttribute("noteTargets", ids.join(" "));
		const author = clean(input.author, MAX_NAME);
		if (author) value.setAttribute("noteAuthor", author);
		if (input.byAgent) value.setAttribute("noteByAgent", "1");
		value.setAttribute("noteCreated", new Date().toISOString());
		const height = Math.min(240, 40 + 16 * Math.ceil(text.length / 30) + 16 * (text.match(/\n/g)?.length ?? 0));
		const cell = new W.mxCell(value, new W.mxGeometry(at.x, at.y, 200, height), NOTE_STYLE);
		cell.setVertex(true);
		model.beginUpdate();
		try {
			const layer = ensureLayer();
			model.add(layer, cell);
		} finally {
			model.endUpdate();
		}
		return describeNote(cell, ui.currentPage, model.getRoot());
	}

	function resolve(id: string | undefined, input: { resolution?: string; by?: string }): AiNote {
		const cell = noteCell(id);
		const resolution = clean(input.resolution, MAX_TEXT);
		const by = clean(input.by, MAX_NAME);
		model.beginUpdate();
		try {
			setAttrs(cell, {
				noteResolved: new Date().toISOString(),
				noteResolution: resolution || null,
				noteResolvedBy: by || null,
			});
			let style = model.getStyle(cell) || "";
			for (const [k, v] of Object.entries(RESOLVED_STYLE)) style = utils.setStyle(style, k, v);
			model.setStyle(cell, style);
		} finally {
			model.endUpdate();
		}
		return describeNote(cell, ui.currentPage, model.getRoot());
	}

	function reopen(id: string | undefined): AiNote {
		const cell = noteCell(id);
		model.beginUpdate();
		try {
			setAttrs(cell, { noteResolved: null, noteResolution: null, noteResolvedBy: null });
			let style = model.getStyle(cell) || "";
			for (const k of Object.keys(RESOLVED_STYLE)) style = utils.setStyle(style, k, null);
			model.setStyle(cell, style);
		} finally {
			model.endUpdate();
		}
		return describeNote(cell, ui.currentPage, model.getRoot());
	}

	function remove(id: string | undefined): AiNote {
		const cell = noteCell(id);
		const note = describeNote(cell, ui.currentPage, model.getRoot());
		model.remove(cell);
		return note;
	}

	/** Runs a notes action; every change is one undo step, on the page shown. */
	function run(action: AiNotesAction): AiNotesEvent {
		try {
			// (the editor is locked while a shared diagram is brought up to date, or for a viewer: a change now would be lost)
			if (action.op !== "list" && !graph.isEnabled()) throw new Error("The diagram cannot be changed right now (it is read-only, or being brought up to date with the shared diagram). Try again in a moment.");
			switch (action.op) {
				case "list":
					return { event: "aiNotes", message: action, notes: list(action.includeResolved === true) };
				case "add": {
					const note = add(action);
					return { event: "aiNotes", message: action, notes: [], note };
				}
				case "resolve":
					return { event: "aiNotes", message: action, notes: [], note: resolve(action.id, action) };
				case "reopen":
					return { event: "aiNotes", message: action, notes: [], note: reopen(action.id) };
				case "delete":
					return { event: "aiNotes", message: action, notes: [], note: remove(action.id) };
				default:
					throw new Error(`Unknown notes action "${(action as any).op}".`);
			}
		} catch (e: any) {
			return { event: "aiNotes", message: action, notes: [], error: String(e?.message ?? e) };
		}
	}

	return { isNotesLayer, inNotes, notesLayer, countOn, list, run };
}
