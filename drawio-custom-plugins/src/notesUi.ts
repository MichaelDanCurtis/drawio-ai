/**
 * The editor's own notes UI: a pin on the canvas for every open note of the page shown, a card
 * that opens from a pin, a list of the diagram's notes, and leaving a note by hand. The notes
 * themselves are notes.ts's; this only shows them and calls its actions.
 *
 * - Inert until the host turns it on (aiNotesConfig): a page that frames a plain draw.io with
 *   these add-ons (OmniPad's boards) shows nothing of it.
 * - A note's text is someone's words: it is always put in the page as text, never as HTML.
 */

const W = window as any;
const SVGNS = "http://www.w3.org/2000/svg";
const PIN = "#c8a43a";
const PIN_INK = "#2b2a27";

export interface NotesUiHost {
	ui: any;
	notes: { list(includeResolved: boolean): AiNote[]; run(action: AiNotesAction): AiNotesEvent; inNotes(cell: any): boolean };
	themed(el: HTMLElement): void;
	isDark(): boolean;
	findPage(ref: string): any;
	/** Asks the window's AI to work through the open notes. */
	askAi(prompt: string): void;
	/** Runs a change after any AI batch under way (ai.ts's queue), so neither ends up in the other's undo step. */
	serialize<T>(run: () => T): Promise<T>;
}

/** A note as markup leaves it (Save as notes). */
export interface DraftNote {
	text: string;
	cellIds: string[];
	x?: number;
	y?: number;
}

export function mountNotesUi(host: NotesUiHost) {
	const { ui } = host;
	const graph = ui.editor.graph;
	const model = graph.getModel();

	let enabled = false;
	let author = "";
	let pinLayer: SVGGElement | undefined;
	let card: HTMLDivElement | undefined;
	let panel: HTMLDivElement | undefined;
	let showResolved = false;
	let asking: HTMLDivElement | undefined;
	let frame = 0;
	/** The last list toggle applied (a request delivered twice toggles once). */
	let lastToggle: number | undefined;

	const stop = (el: HTMLElement | SVGElement) => {
		for (const type of ["mousedown", "pointerdown", "mouseup", "pointerup", "click", "dblclick", "wheel", "keydown", "keyup", "keypress", "contextmenu"]) {
			el.addEventListener(type, (e) => e.stopPropagation());
		}
	};

	const when = (iso?: string) => {
		if (!iso) return "";
		const d = new Date(iso);
		return Number.isNaN(d.getTime()) ? "" : d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
	};

	const button = (label: string, title: string, onClick: () => void, attr?: string) => {
		const b = document.createElement("button");
		b.type = "button";
		b.textContent = label;
		b.title = title;
		if (attr) b.setAttribute("data-ai-note-action", attr);
		Object.assign(b.style, {
			font: "12px system-ui, sans-serif", padding: "3px 9px", borderRadius: "999px", cursor: "pointer",
			border: `1px solid ${host.isDark() ? "#52525b" : "#c9c6bf"}`, background: "transparent", color: "inherit",
		});
		b.addEventListener("click", (e) => {
			e.preventDefault();
			onClick();
		});
		return b;
	};

	const say = (message: string) => {
		try {
			ui.showError("Notes", message, "OK");
		} catch {
			// (no dialog to say it in)
		}
	};

	const PAGE_CHANGED = "The page changed before the note was saved, so it was not: notes are left on the page shown.";

	/** A change, queued behind any AI batch; it is for the page shown now, and is not made on another. */
	const run = async (action: Omit<AiNotesAction, "action">): Promise<AiNotesEvent> => {
		const page = ui.currentPage;
		const r = await host.serialize(() =>
			ui.currentPage !== page ? ({ event: "aiNotes", message: { action: "aiNotes", ...action }, notes: [], error: PAGE_CHANGED } as AiNotesEvent) : host.notes.run({ action: "aiNotes", ...action } as AiNotesAction)
		);
		if (r.error) say(r.error);
		refresh();
		return r;
	};

	// ----- pins -----

	/** Where a note's pin goes on screen (graph container coordinates), or undefined off this page. */
	function pinAt(note: AiNote): { x: number; y: number } | undefined {
		const { scale, translate: t } = graph.view;
		for (const target of note.targets) {
			if (!target.exists) continue;
			const state = graph.view.getState(model.getCell(target.id));
			if (state) return { x: state.x + state.width, y: state.y };
		}
		return { x: (note.at.x + t.x) * scale, y: (note.at.y + t.y) * scale };
	}

	function onPage(): AiNote[] {
		const id = ui.currentPage?.getId?.();
		return host.notes.list(false).filter((n) => !id || n.page === id || !n.page);
	}

	function paintPins() {
		pinLayer?.remove();
		pinLayer = undefined;
		if (!enabled) return;
		const notes = onPage();
		if (!notes.length) return;
		const g = document.createElementNS(SVGNS, "g") as SVGGElement;
		g.setAttribute("data-ai-notes-pins", "");
		// (notes on the same shape, or left at the same spot, get pins side by side)
		const taken = new Map<string, number>();
		notes.forEach((note, i) => {
			const anchor = pinAt(note);
			if (!anchor) return;
			const key = `${Math.round(anchor.x)},${Math.round(anchor.y)}`;
			const nth = taken.get(key) ?? 0;
			taken.set(key, nth + 1);
			const at = { x: anchor.x - nth * 22, y: anchor.y };
			const pin = document.createElementNS(SVGNS, "g") as SVGGElement;
			pin.setAttribute("data-ai-note-pin", note.id);
			pin.style.cursor = "pointer";
			const circle = document.createElementNS(SVGNS, "circle");
			for (const [k, v] of Object.entries({ cx: at.x + 2, cy: at.y - 2, r: 10, fill: PIN, stroke: host.isDark() ? "#000" : "#fff", "stroke-width": 1.5 })) circle.setAttribute(k, String(v));
			const num = document.createElementNS(SVGNS, "text");
			for (const [k, v] of Object.entries({ x: at.x + 2, y: at.y + 2, "text-anchor": "middle", "font-size": 11, "font-weight": 700, "font-family": "system-ui, sans-serif", fill: PIN_INK })) num.setAttribute(k, String(v));
			num.textContent = String(i + 1);
			const title = document.createElementNS(SVGNS, "title");
			title.textContent = note.text.length > 140 ? `${note.text.slice(0, 139)}…` : note.text;
			pin.append(circle, num, title);
			stop(pin);
			pin.addEventListener("click", (e) => openCard(note, i + 1, e as MouseEvent));
			g.appendChild(pin);
		});
		pinLayer = g;
		graph.view.getOverlayPane().appendChild(g);
	}

	function refresh() {
		if (frame) return;
		frame = requestAnimationFrame(() => {
			frame = 0;
			paintPins();
			if (card) {
				const id = card.getAttribute("data-ai-note-card");
				const note = host.notes.list(true).find((n) => n.id === id);
				if (!note || note.resolved) closeCard();
			}
			if (panel) renderPanel();
		});
	}

	// ----- a note's card -----

	function closeCard() {
		card?.remove();
		card = undefined;
	}

	function noteBody(note: AiNote, box: HTMLElement) {
		const meta = document.createElement("div");
		Object.assign(meta.style, { font: "11px ui-monospace, Menlo, monospace", textTransform: "uppercase", letterSpacing: ".06em", opacity: ".7", marginBottom: "4px" });
		meta.textContent = [note.author ?? (note.byAgent ? "AI agent" : "Note"), when(note.created)].filter(Boolean).join(" · ");
		const text = document.createElement("div");
		text.setAttribute("data-ai-note-text", "");
		Object.assign(text.style, { whiteSpace: "pre-wrap", wordBreak: "break-word", lineHeight: "1.4" });
		text.textContent = note.text;
		box.append(meta, text);
		if (note.targets.length) {
			const about = document.createElement("div");
			Object.assign(about.style, { fontSize: "11px", opacity: ".75", marginTop: "4px" });
			about.textContent = `About: ${note.targets.map((t) => (t.exists ? t.label || t.id : `${t.label || t.id} (removed)`)).join(", ")}`;
			box.appendChild(about);
		}
		if (note.resolved) {
			const done = document.createElement("div");
			Object.assign(done.style, { fontSize: "11px", marginTop: "4px", opacity: ".75" });
			done.textContent = `Resolved${note.resolved.by ? ` by ${note.resolved.by}` : ""}${note.resolved.at ? `, ${when(note.resolved.at)}` : ""}${note.resolved.resolution ? `: ${note.resolved.resolution}` : ""}`;
			box.appendChild(done);
		}
	}

	function openCard(note: AiNote, n: number, evt: MouseEvent) {
		closeCard();
		const box = document.createElement("div");
		box.setAttribute("data-ai-note-card", note.id);
		host.themed(box);
		Object.assign(box.style, {
			position: "fixed", zIndex: "10004", width: "280px", padding: "10px 12px", borderRadius: "12px",
			left: `${Math.max(8, Math.min(evt.clientX + 12, window.innerWidth - 300))}px`, top: `${Math.max(8, Math.min(evt.clientY + 12, window.innerHeight - 220))}px`,
			// (a long note scrolls inside the card: its buttons stay on screen)
			maxHeight: `${Math.max(160, window.innerHeight - Math.max(8, Math.min(evt.clientY + 12, window.innerHeight - 220)) - 12)}px`, overflowY: "auto", boxSizing: "border-box",
			font: "13px system-ui, sans-serif", boxShadow: "0 18px 48px rgba(20,20,20,.14), 0 2px 6px rgba(20,20,20,.08)",
		});
		stop(box);
		const head = document.createElement("div");
		Object.assign(head.style, { fontWeight: "600", marginBottom: "6px" });
		head.textContent = `Note ${n}`;
		box.appendChild(head);
		noteBody(note, box);
		const actions = document.createElement("div");
		Object.assign(actions.style, { display: "flex", gap: "6px", marginTop: "10px", justifyContent: "flex-end" });
		actions.append(
			button("Delete", "Delete this note", () => {
				closeCard();
				void run({ op: "delete", id: note.id });
			}, "delete"),
			button("Resolve", "Mark it done: it fades and leaves the open notes", () => {
				closeCard();
				void run({ op: "resolve", id: note.id, by: author || undefined });
			}, "resolve"),
			button("✕", "Close", closeCard, "close")
		);
		box.appendChild(actions);
		document.body.appendChild(box);
		card = box;
	}

	// ----- the list -----

	function showNote(note: AiNote) {
		const page = note.page ? host.findPage(note.page) : undefined;
		if (page && page !== ui.currentPage) ui.selectPage(page);
		const cells = note.targets.filter((t) => t.exists).map((t) => model.getCell(t.id)).filter(Boolean);
		if (cells.length) {
			graph.setSelectionCells(cells);
			graph.scrollCellToVisible(cells[0], true);
		} else {
			const { scale, translate: t } = graph.view;
			graph.scrollRectToVisible(new W.mxRectangle((note.at.x + t.x) * scale - 100, (note.at.y + t.y) * scale - 100, 200, 200));
		}
		refresh();
	}

	function renderPanel() {
		if (!panel) return;
		const all = host.notes.list(true);
		const open = all.filter((n) => !n.resolved);
		const shown = showResolved ? [...open, ...all.filter((n) => n.resolved)] : open;
		panel.replaceChildren();
		host.themed(panel);
		const head = document.createElement("div");
		Object.assign(head.style, { display: "flex", alignItems: "center", gap: "8px", marginBottom: "8px" });
		const title = document.createElement("div");
		Object.assign(title.style, { font: "11px ui-monospace, Menlo, monospace", textTransform: "uppercase", letterSpacing: ".08em", flex: "1" });
		title.textContent = `Notes · ${open.length} open${all.length > open.length ? `, ${all.length - open.length} resolved` : ""}`;
		head.append(title, button("✕", "Close the notes", () => setPanel(false), "close-list"));
		panel.appendChild(head);
		const tools = document.createElement("div");
		Object.assign(tools.style, { display: "flex", gap: "6px", marginBottom: "8px", flexWrap: "wrap" });
		tools.append(
			button(showResolved ? "Hide resolved" : "Show resolved", "Show or hide the notes already dealt with", () => {
				showResolved = !showResolved;
				renderPanel();
			}, "toggle-resolved")
		);
		if (open.length) {
			tools.append(
				button("Ask AI to apply", "Ask the AI to work through the open notes and resolve each", () =>
					host.askAi("Apply the open notes left on this diagram: read them with drawio_get_notes, act on each within the diagram, and resolve each with drawio_resolve_note saying what you did."),
					"ask-ai")
			);
		}
		panel.appendChild(tools);
		if (!shown.length) {
			const empty = document.createElement("div");
			Object.assign(empty.style, { opacity: ".7", padding: "8px 0", lineHeight: "1.4" });
			empty.textContent = all.length ? "Every note is resolved." : "No notes yet. Right-click a shape (or empty space) and choose Add note….";
			panel.appendChild(empty);
			return;
		}
		const pageNumbers = new Map<string, number>();
		for (const note of shown) {
			const row = document.createElement("div");
			row.setAttribute("data-ai-note-row", note.id);
			Object.assign(row.style, {
				padding: "8px 0", borderTop: `1px solid ${host.isDark() ? "#2a2a2e" : "#e6e4df"}`, opacity: note.resolved ? ".6" : "1",
			});
			const n = note.resolved ? undefined : (pageNumbers.get(note.page) ?? 0) + 1;
			if (n) pageNumbers.set(note.page, n);
			const where = document.createElement("div");
			Object.assign(where.style, { fontSize: "11px", opacity: ".7", marginBottom: "2px" });
			where.textContent = `${n ? `${n} · ` : ""}${note.pageName || "Page"}`;
			row.appendChild(where);
			noteBody(note, row);
			const actions = document.createElement("div");
			Object.assign(actions.style, { display: "flex", gap: "6px", marginTop: "6px" });
			actions.append(button("Show", "Go to the note", () => showNote(note), "show"));
			const here = !note.page || note.page === ui.currentPage?.getId?.();
			if (here) {
				actions.append(
					note.resolved
						? button("Reopen", "Put it back among the open notes", () => void run({ op: "reopen", id: note.id }), "reopen")
						: button("Resolve", "Mark it done", () => void run({ op: "resolve", id: note.id, by: author || undefined }), "resolve"),
					button("Delete", "Delete this note", () => void run({ op: "delete", id: note.id }), "delete")
				);
			}
			row.appendChild(actions);
			panel.appendChild(row);
		}
	}

	function setPanel(show: boolean) {
		if (!show || !enabled) {
			panel?.remove();
			panel = undefined;
			return;
		}
		if (panel) return renderPanel();
		const rect = graph.container.getBoundingClientRect();
		const box = document.createElement("div");
		box.setAttribute("data-ai-notes-panel", "");
		Object.assign(box.style, {
			position: "fixed", zIndex: "10003", top: `${rect.top + 12}px`, right: `${Math.max(12, window.innerWidth - rect.right + 12)}px`,
			width: "300px", maxHeight: `${Math.max(200, rect.height - 24)}px`, overflowY: "auto", padding: "10px 12px", borderRadius: "14px",
			font: "13px system-ui, sans-serif", boxShadow: "0 18px 48px rgba(20,20,20,.14), 0 2px 6px rgba(20,20,20,.08)",
		});
		stop(box);
		document.body.appendChild(box);
		panel = box;
		renderPanel();
	}

	// ----- leaving a note by hand -----

	function closeAsk() {
		asking?.remove();
		asking = undefined;
	}

	/** Asks for a note's text by the pointer, and leaves it on the shapes given (or at the spot). */
	function addNote(cells: any[], clientX: number, clientY: number) {
		if (!enabled) return;
		closeAsk();
		const ids = cells.filter((c) => c && !host.notes.inNotes(c) && c !== model.getRoot()).map((c) => c.id);
		const spot = ids.length ? undefined : graph.getPointForEvent({ clientX, clientY } as any, false);
		const box = document.createElement("div");
		box.setAttribute("data-ai-note-new", "");
		host.themed(box);
		Object.assign(box.style, {
			position: "fixed", zIndex: "10004", left: `${Math.min(clientX + 8, window.innerWidth - 300)}px`, top: `${Math.min(clientY + 8, window.innerHeight - 150)}px`,
			width: "280px", padding: "8px", borderRadius: "12px", boxShadow: "0 18px 48px rgba(20,20,20,.14)", font: "12px system-ui, sans-serif",
		});
		stop(box);
		const field = document.createElement("textarea");
		field.placeholder = ids.length ? "A note on this, for later (Enter saves, Shift+Enter is a new line)" : "A note here, for later (Enter saves)";
		field.rows = 3;
		field.maxLength = 4000;
		Object.assign(field.style, { width: "100%", boxSizing: "border-box", font: "13px system-ui, sans-serif", border: "none", outline: "none", resize: "none", background: "transparent", color: "inherit" });
		let saving = false;
		const save = async () => {
			const text = field.value.trim();
			if (!text) return closeAsk();
			if (saving) return;
			saving = true;
			// (closed once it is kept: a note that could not be is still here to try again)
			const r = await run({ op: "add", text, cellIds: ids, ...(spot ? { x: Math.round(spot.x), y: Math.round(spot.y) } : {}), author: author || undefined });
			saving = false;
			if (!r.error && asking === box) closeAsk();
		};
		field.addEventListener("keydown", (e) => {
			e.stopPropagation();
			if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
				e.preventDefault();
				void save();
			} else if (e.key === "Escape") {
				e.preventDefault();
				closeAsk();
			}
		});
		const actions = document.createElement("div");
		Object.assign(actions.style, { display: "flex", gap: "6px", justifyContent: "flex-end" });
		actions.append(button("Cancel", "Leave no note", closeAsk), button("Save note", "Keep it in the diagram (Enter)", () => void save(), "save-note"));
		box.append(field, actions);
		document.body.appendChild(box);
		asking = box;
		field.focus();
		setTimeout(() => field.focus(), 0);
	}

	/**
	 * Markup's marks, kept as notes (one undo step each). Returns the indexes of the drafts that
	 * could not be kept, after saying why: the caller keeps those marks.
	 */
	async function saveDrafts(drafts: DraftNote[]): Promise<number[]> {
		const failed: number[] = [];
		let why = "";
		const page = ui.currentPage;
		await host.serialize(() => {
			drafts.forEach((d, i) => {
				if (ui.currentPage !== page) {
					failed.push(i);
					why ||= PAGE_CHANGED;
					return;
				}
				const r = host.notes.run({ action: "aiNotes", op: "add", text: d.text, cellIds: d.cellIds, x: d.x, y: d.y, author: author || undefined });
				if (r.error) {
					failed.push(i);
					why ||= r.error;
				}
			});
		});
		refresh();
		if (failed.length) say(`${failed.length === drafts.length ? "No mark was" : `${failed.length} of the ${drafts.length} marks were not`} kept as a note: ${why} The marks not kept are still there.`);
		if (failed.length < drafts.length) setPanel(true);
		return failed;
	}

	// Pins follow the view, the diagram and the page.
	for (const name of [W.mxEvent.SCALE, W.mxEvent.TRANSLATE, W.mxEvent.SCALE_AND_TRANSLATE]) graph.view.addListener(name, refresh);
	model.addListener(W.mxEvent.CHANGE, refresh);
	ui.editor.addListener("pageSelected", () => {
		closeCard();
		// (what a note being written is about, and where, is on the page it was begun on)
		closeAsk();
		refresh();
	});
	document.addEventListener("mousedown", (e) => {
		if (card && !card.contains(e.target as Node)) closeCard();
	});

	return {
		get enabled() {
			return enabled;
		},
		configure(cfg: { enabled?: boolean; author?: string; showList?: boolean | "toggle"; request?: number }) {
			if (cfg.showList === "toggle" && cfg.request !== undefined) {
				if (cfg.request === lastToggle) cfg = { ...cfg, showList: undefined };
				else lastToggle = cfg.request;
			}
			if (cfg.enabled !== undefined) enabled = cfg.enabled;
			if (cfg.author !== undefined) author = String(cfg.author).trim().slice(0, 80);
			if (!enabled) {
				closeCard();
				closeAsk();
				setPanel(false);
			}
			if (cfg.showList !== undefined) setPanel(cfg.showList === "toggle" ? !panel : cfg.showList);
			refresh();
		},
		addNote,
		saveDrafts,
		togglePanel: () => setPanel(!panel),
	};
}
