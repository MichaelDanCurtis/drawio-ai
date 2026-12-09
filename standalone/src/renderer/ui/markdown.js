/*
 * OmniDraw: the chat's markdown, and a reply drawn as it streams in.
 *
 * render(src): a minimal, safe markdown. Everything is escaped first, then a few constructs are
 * brought back: ``` code blocks, paragraphs, lists (- * 1.), `code`, **bold**, *em* and _em_.
 *
 * finishedUpTo(src, from): how much of a reply that is still being written is finished for good:
 * up to the end of its last blank line outside a code block that more text follows. Whatever comes
 * after, render(src) is then render of that part followed by render of the rest. So a reply that
 * streams in is drawn once up to there, and only the paragraph still being written is drawn again
 * with each piece (drawing the whole reply each time costs the square of its length). `from` is
 * an earlier answer for the same reply (0 at first).
 *
 * A classic script: window.DrawAIMarkdown = { render, finishedUpTo }.
 */
(function (root) {
	"use strict";

	function escapeHtml(s) {
		return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
	}

	function inline(s) {
		return escapeHtml(s)
			.replace(/`([^`]+)`/g, "<code>$1</code>")
			.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
			.replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>")
			.replace(/(^|\s)_([^_]+)_(?=\s|$|[.,])/g, "$1<em>$2</em>");
	}

	function render(src) {
		var blocks = src.split(/```/);
		var html = "";
		blocks.forEach(function (block, i) {
			if (i % 2 === 1) {
				var code = block.replace(/^[\w-]*\n/, "");
				html += "<pre><code>" + escapeHtml(code) + "</code></pre>";
				return;
			}
			var paragraphs = block.split(/\n{2,}/);
			for (var p = 0; p < paragraphs.length; p++) {
				var para = paragraphs[p];
				if (!para.trim()) continue;
				var lines = para.split("\n");
				if (lines.every(function (l) { return /^\s*([-*]|\d+\.)\s+/.test(l) || !l.trim(); })) {
					html += "<ul>" + lines.filter(function (l) { return l.trim(); }).map(function (l) { return "<li>" + inline(l.replace(/^\s*([-*]|\d+\.)\s+/, "")) + "</li>"; }).join("") + "</ul>";
				} else {
					html += "<p>" + lines.map(inline).join("<br>") + "</p>";
				}
			}
		});
		return html;
	}

	function finishedUpTo(src, from) {
		var done = from || 0, code = false;
		// (``` is found as render's split finds it: from the left, one after the other; `from` is never
		// inside one, since it follows a line break)
		for (var i = done; i < src.length; ) {
			if (src.charCodeAt(i) === 96 && src.startsWith("```", i)) {
				code = !code;
				i += 3;
			} else if (!code && src.charCodeAt(i) === 10 && src.charCodeAt(i + 1) === 10) {
				var end = i + 2;
				while (src.charCodeAt(end) === 10) end++;
				// (a blank line at the very end may still grow: what follows it decides)
				if (end < src.length) done = end;
				i = end;
			} else i++;
		}
		return done;
	}

	root.DrawAIMarkdown = { render: render, finishedUpTo: finishedUpTo };
})(typeof window !== "undefined" ? window : globalThis);
