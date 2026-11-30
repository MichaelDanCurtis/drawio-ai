/*
 * OmniDraw: the menu bar inside a document's window. Clicking the logo shows the Mac's menus
 * (OmniDraw, File, Edit, View, …) as a bar under it; each opens like the menu bar's own, with its
 * submenus, ticks, shortcuts and disabled items. The menus come from the app as they are at that
 * moment (src/main/appMenu.ts), and a pick runs that very item, so the two always agree.
 *
 * A classic script for both pages that show it: draw.io's editor (desktop-toolbar.js loads it) and
 * the Excalidraw page. Colours are the theme's: draw.io's page has them as --drawai-*, the app's
 * pages as tokens (ui/tokens.css), and both fall back to the Omni look.
 *
 *   OmniAppMenu.open({ anchor, load: () => Promise<menus>, pick: (node) => void, keyboard?: boolean })
 */
(function (root) {
	"use strict";
	if (!root.document || root.OmniAppMenu) return;
	var doc = root.document;
	var C = function (name, fallback) { return "var(--drawai-" + name + ", var(--" + name + ", " + fallback + "))"; };
	var CSS = [
		".omni-appmenu, .omni-appmenu-panel { position: fixed; z-index: 2147483100; font: 13px/1.3 'Space Grotesk', -apple-system, system-ui, sans-serif; color: " + C("ink", "light-dark(#141414, #ededed)") + "; }",
		".omni-appmenu { display: flex; flex-wrap: wrap; gap: 1px; padding: 4px; max-width: calc(100vw - 16px); box-sizing: border-box; }",
		".omni-appmenu, .omni-appmenu-panel { background: " + C("surface", "light-dark(#ffffff, #0f0f0f)") + "; border: 1px solid " + C("border-strong", "light-dark(#d2cfc8, #333333)") + "; border-radius: 10px; box-shadow: 0 14px 36px rgb(0 0 0 / 20%), 0 2px 6px rgb(0 0 0 / 10%); animation: omni-appmenu-rise 160ms cubic-bezier(0.16, 0.84, 0.3, 1); }",
		"@keyframes omni-appmenu-rise { from { opacity: 0; transform: translateY(-4px); } }",
		"@media (prefers-reduced-motion: reduce) { .omni-appmenu, .omni-appmenu-panel { animation: none; } }",
		".omni-appmenu button { border: 0; background: none; color: inherit; font: inherit; padding: 5px 10px; border-radius: 6px; cursor: default; white-space: nowrap; }",
		".omni-appmenu button:first-child { font-weight: 600; }",
		".omni-appmenu button:hover, .omni-appmenu button[aria-expanded='true'], .omni-appmenu button:focus-visible { background: color-mix(in srgb, " + C("accent", "light-dark(#141414, #ededed)") + " 16%, transparent); outline: none; }",
		".omni-appmenu-panel { min-width: 230px; max-width: 420px; max-height: calc(100vh - 16px); overflow-y: auto; padding: 4px; outline: none; }",
		".omni-appmenu-panel .row { display: grid; grid-template-columns: 14px 1fr auto 10px; gap: 8px; align-items: center; padding: 5px 8px; border-radius: 6px; cursor: default; white-space: nowrap; }",
		".omni-appmenu-panel .row .keys { color: " + C("muted", "light-dark(#5f5d59, #9b9b9b)") + "; font-size: 12px; letter-spacing: 0.04em; }",
		".omni-appmenu-panel .row .more { color: " + C("muted", "light-dark(#5f5d59, #9b9b9b)") + "; font-size: 10px; }",
		".omni-appmenu-panel .row[aria-disabled='true'] { color: " + C("faint", "light-dark(#8b8984, #6b6b6b)") + "; }",
		".omni-appmenu-panel .row[aria-disabled='true'] .keys { color: inherit; }",
		".omni-appmenu-panel .row.on { background: " + C("accent", "light-dark(#141414, #ededed)") + "; color: " + C("accent-ink", "light-dark(#ffffff, #000000)") + "; }",
		".omni-appmenu-panel .row.on .keys, .omni-appmenu-panel .row.on .more { color: inherit; }",
		".omni-appmenu-panel .sep { height: 1px; margin: 4px 6px; background: " + C("border", "light-dark(#e6e4df, #222222)") + "; }",
	].join("\n");

	var bar = null, panels = [], topButtons = [], menus = [], opts = null, openIndex = -1, loading = 0, before = null;

	/** What had the keyboard when the menu opened (inside shadow roots too), and its selection. */
	function remember() {
		var a = doc.activeElement;
		while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement;
		if (!a || a === doc.body || a === doc.documentElement) return null;
		var kept = { el: a, ranges: [] };
		if (typeof a.selectionStart === "number") {
			kept.field = [a.selectionStart, a.selectionEnd, a.selectionDirection];
		} else {
			var sel = root.getSelection ? root.getSelection() : null;
			for (var i = 0; sel && i < sel.rangeCount; i++) kept.ranges.push(sel.getRangeAt(i).cloneRange());
		}
		return kept;
	}
	/** Gives it back, so that Undo, Select All and the like act where they would from the menu bar. */
	function restore(kept) {
		if (!kept || !kept.el.isConnected) return false;
		try {
			kept.el.focus({ preventScroll: true });
			if (kept.field) kept.el.setSelectionRange(kept.field[0], kept.field[1], kept.field[2] || "none");
			else if (kept.ranges.length) {
				var sel = root.getSelection();
				sel.removeAllRanges();
				kept.ranges.forEach(function (r) { sel.addRange(r); });
			}
			return true;
		} catch (e) {
			return false;
		}
	}

	function el(tag, cls, text) {
		var e = doc.createElement(tag);
		if (cls) e.className = cls;
		if (text != null) e.textContent = text;
		return e;
	}
	function style() {
		if (doc.getElementById("omni-appmenu-style")) return;
		var s = el("style");
		s.id = "omni-appmenu-style";
		s.textContent = CSS;
		(doc.head || doc.documentElement).appendChild(s);
	}
	function place(box, x, y, flipFrom) {
		var w = root.innerWidth, h = root.innerHeight, r = box.getBoundingClientRect();
		if (x + r.width > w - 8) x = flipFrom != null ? flipFrom - r.width : w - 8 - r.width;
		box.style.left = Math.max(8, x) + "px";
		box.style.top = Math.max(8, Math.min(y, h - 8 - r.height)) + "px";
	}

	// ----- the dropdowns: one panel per level, the deeper ones to the right -----
	function closeFrom(level) {
		while (panels.length > level) {
			var p = panels.pop();
			if (p.el.parentNode) p.el.parentNode.removeChild(p.el);
		}
	}
	function rowsOf(level) { return panels[level] ? panels[level].rows : []; }
	function selectable(row) { return row && row.node.type !== "separator" && row.node.enabled; }
	function highlight(level, index) {
		var rows = rowsOf(level);
		rows.forEach(function (r, i) { r.el.classList.toggle("on", i === index); });
		if (panels[level]) panels[level].index = index;
		if (rows[index]) rows[index].el.scrollIntoView({ block: "nearest" });
	}
	function openPanel(items, level, x, y, flipFrom) {
		closeFrom(level);
		var box = el("div", "omni-appmenu-panel");
		box.setAttribute("role", "menu");
		box.tabIndex = -1;
		var rows = [];
		items.forEach(function (node) {
			if (node.type === "separator") {
				var s = el("div", "sep");
				s.setAttribute("role", "separator");
				box.appendChild(s);
				return;
			}
			var row = el("div", "row");
			row.setAttribute("role", node.type === "checkbox" ? "menuitemcheckbox" : node.type === "radio" ? "menuitemradio" : "menuitem");
			if (!node.enabled) row.setAttribute("aria-disabled", "true");
			if (node.type === "checkbox" || node.type === "radio") row.setAttribute("aria-checked", String(!!node.checked));
			if (node.submenu) row.setAttribute("aria-haspopup", "menu");
			row.appendChild(el("span", "tick", node.checked ? (node.type === "radio" ? "•" : "✓") : ""));
			row.appendChild(el("span", "label", node.label));
			row.appendChild(el("span", "keys", node.keys || ""));
			row.appendChild(el("span", "more", node.submenu ? "▶" : ""));
			var entry = { el: row, node: node };
			var at = rows.length;
			rows.push(entry);
			row.addEventListener("mouseenter", function () {
				highlight(level, selectable(entry) ? at : -1);
				if (node.submenu && node.enabled) openSub(level, at);
				else closeFrom(level + 1);
			});
			row.addEventListener("click", function (evt) {
				evt.stopPropagation();
				if (!selectable(entry)) return;
				if (node.submenu) openSub(level, at);
				else choose(node);
			});
			box.appendChild(row);
		});
		(doc.body || doc.documentElement).appendChild(box);
		panels[level] = { el: box, rows: rows, index: -1 };
		place(box, x, y, flipFrom);
		return box;
	}
	function openSub(level, index) {
		var row = rowsOf(level)[index];
		if (!row || !row.node.submenu) return;
		if (panels[level + 1] && panels[level + 1].from === index) return;
		var r = row.el.getBoundingClientRect();
		openPanel(row.node.submenu, level + 1, r.right + 2, r.top - 5, r.left - 2);
		panels[level + 1].from = index;
	}
	function first(level, dir) {
		var rows = rowsOf(level), n = rows.length, i = panels[level] ? panels[level].index : -1;
		for (var k = 0; k < n; k++) {
			i = (i + dir + n) % n;
			if (selectable(rows[i])) return i;
		}
		return -1;
	}

	// ----- the bar -----
	function openMenu(index) {
		if (index < 0 || index >= topButtons.length) return;
		openIndex = index;
		topButtons.forEach(function (b, i) { b.setAttribute("aria-expanded", String(i === index)); });
		var r = topButtons[index].getBoundingClientRect(), b = bar.getBoundingClientRect();
		openPanel(menus[index].submenu || [], 0, r.left, b.bottom + 4);
	}
	function choose(node) {
		var pick = opts && opts.pick;
		close();
		if (pick) pick(node);
	}
	function close() {
		closeFrom(0);
		if (bar && bar.parentNode) bar.parentNode.removeChild(bar);
		bar = null;
		topButtons = [];
		openIndex = -1;
		doc.removeEventListener("mousedown", away, true);
		doc.removeEventListener("keydown", keys, true);
		root.removeEventListener("blur", close);
		root.removeEventListener("resize", close);
		var back = opts && opts.anchor, kept = before;
		opts = null;
		before = null;
		// the keyboard goes back where it was (a text being edited keeps its selection), or to the logo
		if (!restore(kept) && back && back.focus && doc.activeElement === doc.body) try { back.focus(); } catch (e) { /* not focusable */ }
	}
	function away(evt) {
		var t = evt.target;
		if (bar && bar.contains(t)) return;
		for (var i = 0; i < panels.length; i++) if (panels[i].el.contains(t)) return;
		// (the logo itself toggles the bar; it may be inside a shadow root, where the target is its host)
		var through = evt.composedPath ? evt.composedPath() : [t];
		if (opts && opts.anchor && through.indexOf(opts.anchor) >= 0) return;
		close();
	}
	function keys(evt) {
		if (!bar) return;
		var deepest = panels.length - 1, k = evt.key, handled = true;
		if (k === "Escape") {
			if (deepest > 0) closeFrom(deepest);
			else if (deepest === 0) { closeFrom(0); topButtons[openIndex].setAttribute("aria-expanded", "false"); if (topButtons.indexOf(doc.activeElement) >= 0 || (opts && opts.keyboard)) topButtons[openIndex].focus(); }
			else close();
		} else if (deepest < 0) {
			// on the bar itself
			// (only while the bar has the keyboard: opened with the pointer over a text being edited, keys are the text's)
			var at = topButtons.indexOf(doc.activeElement);
			if (at < 0) handled = false;
			else if (k === "ArrowRight" || k === "ArrowLeft") topButtons[(Math.max(0, at) + (k === "ArrowRight" ? 1 : -1) + topButtons.length) % topButtons.length].focus();
			else if (k === "ArrowDown" || k === "Enter" || k === " ") { openMenu(Math.max(0, at)); highlight(0, first(0, 1)); }
			else handled = false;
		} else if (k === "ArrowDown" || k === "ArrowUp") {
			highlight(deepest, first(deepest, k === "ArrowDown" ? 1 : -1));
		} else if (k === "ArrowRight") {
			var row = rowsOf(deepest)[panels[deepest].index];
			if (row && row.node.submenu && selectable(row)) { openSub(deepest, panels[deepest].index); highlight(deepest + 1, first(deepest + 1, 1)); }
			else { openMenu((openIndex + 1) % topButtons.length); highlight(0, first(0, 1)); }
		} else if (k === "ArrowLeft") {
			if (deepest > 0) closeFrom(deepest);
			else { openMenu((openIndex - 1 + topButtons.length) % topButtons.length); highlight(0, first(0, 1)); }
		} else if ((k === "Enter" || k === " ") && selectable(rowsOf(deepest)[panels[deepest].index])) {
			var r = rowsOf(deepest)[panels[deepest].index];
			if (r) {
				if (r.node.submenu) { openSub(deepest, panels[deepest].index); highlight(deepest + 1, first(deepest + 1, 1)); }
				else choose(r.node);
			}
		} else handled = false;
		if (handled) { evt.preventDefault(); evt.stopPropagation(); }
	}

	function show(list) {
		menus = (list || []).filter(function (m) { return m && m.submenu && m.submenu.length; });
		if (!menus.length) return close();
		style();
		bar = el("div", "omni-appmenu");
		bar.setAttribute("role", "menubar");
		bar.setAttribute("aria-label", "Menus");
		topButtons = menus.map(function (m, i) {
			var b = el("button", null, m.label);
			b.type = "button";
			b.setAttribute("aria-haspopup", "menu");
			b.setAttribute("aria-expanded", "false");
			b.addEventListener("click", function (evt) {
				evt.stopPropagation();
				if (openIndex === i && panels.length) { closeFrom(0); b.setAttribute("aria-expanded", "false"); openIndex = -1; }
				else openMenu(i);
			});
			// moving along the bar with a menu open opens the one under the pointer, as the Mac's does
			b.addEventListener("mouseenter", function () { if (openIndex >= 0 && openIndex !== i) openMenu(i); });
			bar.appendChild(b);
			return b;
		});
		(doc.body || doc.documentElement).appendChild(bar);
		var a = opts.anchor.getBoundingClientRect();
		place(bar, a.left, a.bottom + 6);
		doc.addEventListener("mousedown", away, true);
		doc.addEventListener("keydown", keys, true);
		root.addEventListener("blur", close);
		root.addEventListener("resize", close);
		// (opened with the keyboard, the bar takes it; opened with the pointer, the keyboard stays where it
		// was: a text being edited is not ended by the menu opening, and the arrow keys still work)
		if (opts.keyboard) topButtons[0].focus();
	}

	root.OmniAppMenu = {
		/** Shows the bar under `anchor` (or closes it when it is open): the menus are asked for afresh each time. */
		open: function (o) {
			if (bar) return close();
			opts = o;
			before = remember();
			var mine = ++loading;
			Promise.resolve(o.load()).then(function (list) {
				if (mine === loading && opts === o && !bar) show(list);
			}, function () { if (opts === o) opts = null; });
		},
		close: close,
		isOpen: function () { return !!bar; },
	};
})(typeof window !== "undefined" ? window : this);
