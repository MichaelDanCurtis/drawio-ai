// Whether this page's window is the one in front, as the app says (main/windowFront.ts). A window
// behind others is marked data-window="back" on the page's root, and its dot animations stand still
// (ui/dots.js, watchFront). A page beside another in one window, like the editor and the chat, cannot
// tell this from its own focus, which goes to its neighbour.
import { ipcRenderer } from "electron";

ipcRenderer.on("window:front", (_e, front: unknown) => {
	const root = document.documentElement;
	if (!root) return;
	if (front === false) root.dataset.window = "back";
	else delete root.dataset.window;
});
