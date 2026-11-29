import * as vscode from "vscode";
import type { DiagramAgent } from "./DiagramAgent";
import type { DiagramToolbox } from "./DiagramToolbox";
import type { ChatMessage, ImageData } from "./providers/types";
import { MAX_IMAGE_BASE64, readImage } from "./images";
import { VsCodeLmClient } from "./providers/VsCodeLmProvider";
import { describeContext, SelectionContext } from "./systemPrompt";
import { getAiSettings } from "./aiSettings";
import { TOOL_SCHEMAS } from "./toolSchemas";
import { splitDiagramRequest } from "./nativeChat";

const COMMAND_PROMPTS: Record<string, string> = {
	layout:
		"Tidy up the layout: remove overlaps, align related shapes, make edges readable. Keep all content and styles. Use a layout op when it fits the diagram type, otherwise move shapes explicitly.",
	explain: "Explain what this diagram shows. Do not modify it.",
	selection: "Apply the following change ONLY to the selected items:",
	style: "Improve the visual style consistently (colours per concept, fonts, edge styles) without changing structure:",
	review:
		"Review this diagram. Call drawio_lint first, then also judge clarity, naming and structure. Fix clear mistakes (dangling or duplicate connectors, overlaps, template violations) directly; list judgement calls as short suggestions instead of applying them.",
	sketch:
		"Recreate the attached sketch/screenshot as an editable diagram: same shapes, labels, connections and layout, using proper draw.io shapes (search the libraries for recognisable icons). Place it in empty space and render it to compare with the original.",
};

export interface ParticipantDeps {
	agent: DiagramAgent;
	toolbox: DiagramToolbox;
	getDiagram():
		| {
				fileName: string;
				selection: SelectionContext;
				setBusy(busy: boolean, text?: string): void;
				reviewPending(): boolean;
				systemExtra(): Promise<string | undefined>;
		  }
		| undefined;
}

/** What a `@drawio` answer reports back, for its follow-up suggestions. */
interface DrawioChatResult extends vscode.ChatResult {
	metadata?: { diagram: boolean; command?: string };
}

/** `@drawio` in VS Code's chat, driven by whichever model the user picked in the chat UI. */
export function registerChatParticipant(deps: ParticipantDeps): vscode.Disposable {
	const participant = vscode.chat.createChatParticipant(
		"drawio-ai.participant",
		async (request, context, response, token): Promise<DrawioChatResult> => {
			const diagram = deps.getDiagram();
			if (!diagram) {
				response.markdown("Open a draw.io diagram (`.drawio`, `.drawio.svg`, `.drawio.png`) first, or start one:");
				startButtons(response);
				return { metadata: { diagram: false } };
			}

			// Requests sent from the diagram (Alt+K, lasso, markup…) describe their selection themselves.
			const sent = splitDiagramRequest(request.prompt);
			const prefix = request.command ? COMMAND_PROMPTS[request.command] : undefined;
			const userText = [prefix, sent.text].filter(Boolean).join("\n") || "Continue.";

			const images = await imagesFromReferences(request.references);
			diagram.setBusy(true, `${request.model.name} is editing…`);
			try {
				const { error } = await deps.agent.run({
					client: new VsCodeLmClient(request.model),
					history: historyFromContext(context),
					userText,
					context: sent.context ?? describeContext(diagram.fileName, diagram.selection),
					systemExtra: await diagram.systemExtra(),
					images,
					maxRounds: getAiSettings().maxToolRounds,
					token,
					sink: {
						text: (t) => response.markdown(t),
						toolStart: (call) => response.progress(progressLabel(call.name)),
						toolEnd: () => {},
					},
				});
				if (error) {
					response.markdown(`\n\n**Error:** ${String((error as any)?.message ?? error)}`);
				}
			} finally {
				diagram.setBusy(false);
			}
			diagramButtons(response, diagram.reviewPending());
			return { metadata: { diagram: true, command: request.command } };
		}
	);
	participant.iconPath = new vscode.ThemeIcon("sparkle");
	participant.followupProvider = {
		provideFollowups: (result: DrawioChatResult) => followups(result),
	};
	return participant;
}

/** The buttons under every answer about an open diagram. */
export function diagramButtons(response: Pick<vscode.ChatResponseStream, "button">, reviewPending: boolean): void {
	if (reviewPending) {
		response.button({ command: "drawio-ai.acceptChanges", title: "Keep Changes" });
		response.button({ command: "drawio-ai.rejectChanges", title: "Revert Changes" });
	}
	response.button({ command: "drawio-ai.lassoSelect", title: "Lasso Select", tooltip: "Circle shapes in the diagram, then say what to change" });
	response.button({ command: "drawio-ai.markup", title: "Mark Up", tooltip: "Draw on the diagram, then send the marks" });
	response.button({ command: "drawio-ai.reviewDiagram", title: "Review", tooltip: "Check for problems and template violations" });
	response.button({ command: "drawio-ai.exportPdf", title: "Export PDF" });
	response.button({ command: "drawio-ai.export", title: "Export…", tooltip: "SVG, PNG, Visio and more" });
}

/** The buttons when no diagram is open. */
export function startButtons(response: Pick<vscode.ChatResponseStream, "button">): void {
	response.button({ command: "drawio-ai.newDiagram", title: "New Diagram" });
	response.button({ command: "drawio-ai.diagramFromCode", title: "Diagram from Code…" });
	response.button({ command: "drawio-ai.diagramFromImage", title: "Diagram from Sketch…" });
	response.button({ command: "drawio-ai.importDiagram", title: "Import (Visio, Gliffy…)" });
}

/** Suggested next requests, shown as chips under the answer. */
export function followups(result: DrawioChatResult): vscode.ChatFollowup[] {
	if (!result.metadata?.diagram) {
		return [];
	}
	const all: vscode.ChatFollowup[] = [
		{ prompt: "", command: "layout", label: "Tidy up the layout" },
		{ prompt: "", command: "style", label: "Make the style consistent" },
		{ prompt: "", command: "review", label: "Review and fix problems" },
		{ prompt: "", command: "explain", label: "Explain this diagram" },
	];
	return all.filter((f) => f.command !== result.metadata?.command);
}

function progressLabel(tool: string): string {
	switch (tool) {
		case "drawio_get_diagram": return "Reading the diagram…";
		case "drawio_apply_operations": return "Editing the diagram…";
		case "drawio_pages": return "Working on the diagram's pages…";
		case "drawio_search_shapes": return "Searching shape libraries…";
		case "drawio_render_image": return "Checking the rendered result…";
		case "drawio_lint": return "Checking the diagram for problems…";
		case "drawio_get_template": return "Reading the design template…";
		case "drawio_get_notes": return "Reading the notes left on the diagram…";
		case "drawio_add_note": return "Leaving a note on the diagram…";
		case "drawio_resolve_note": return "Resolving a note…";
		case "drawio_code_links": return "Checking code links…";
		case "drawio_export": return "Exporting the diagram…";
		case "drawio_import": return "Converting the file to draw.io…";
		case "drawio_get_attachment": return "Reading the attachment…";
		default: return "Working…";
	}
}

/** Images attached in Copilot Chat (pasted images or image files). */
async function imagesFromReferences(refs: readonly vscode.ChatPromptReference[]): Promise<ImageData[]> {
	const out: ImageData[] = [];
	for (const ref of refs) {
		const v: any = ref.value;
		try {
			if (v instanceof vscode.Uri) {
				const img = await readImage(v);
				if (img) out.push(img);
			} else if (v && typeof v.mimeType === "string" && /^image\/(png|jpeg|gif|webp)$/.test(v.mimeType) && typeof v.data === "function") {
				const bytes: Uint8Array = await v.data();
				const base64 = Buffer.from(bytes).toString("base64");
				if (base64.length <= MAX_IMAGE_BASE64) out.push({ mimeType: v.mimeType, base64 });
			}
		} catch {
			// unreadable or too large; ignore
		}
	}
	return out.slice(0, 4);
}

function historyFromContext(context: vscode.ChatContext): ChatMessage[] {
	const out: ChatMessage[] = [];
	for (const turn of context.history) {
		if (turn instanceof vscode.ChatRequestTurn) {
			out.push({ role: "user", parts: [{ type: "text", text: turn.prompt }] });
		} else if (turn instanceof vscode.ChatResponseTurn) {
			const text = turn.response
				.map((p) => (p instanceof vscode.ChatResponseMarkdownPart ? p.value.value : ""))
				.join("");
			if (text) {
				out.push({ role: "assistant", parts: [{ type: "text", text }] });
			}
		}
	}
	return out;
}

/** Exposes the same tools to Copilot agent mode and any other LM tool consumer. */
export function registerLanguageModelTools(toolbox: DiagramToolbox): vscode.Disposable[] {
	const DataPart: any = (vscode as any).LanguageModelDataPart;
	return TOOL_SCHEMAS.map((schema) =>
		vscode.lm.registerTool<Record<string, unknown>>(schema.name, {
			prepareInvocation: () => ({
				invocationMessage: progressLabel(schema.name),
			}),
			invoke: async (options) => {
				const result = await toolbox.invoke(schema.name, options.input);
				const content: unknown[] = [new vscode.LanguageModelTextPart(result.text)];
				if (result.image && DataPart?.image) {
					const bytes = Uint8Array.from(atob(result.image.base64), (c) => c.charCodeAt(0));
					content.push(DataPart.image(bytes, result.image.mimeType));
				}
				return new vscode.LanguageModelToolResult(content as vscode.LanguageModelTextPart[]);
			},
		})
	);
}
