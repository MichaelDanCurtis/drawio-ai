import { app, nativeTheme, webContents, type WebContents } from "electron";
import { cleanHex, isPaletteId, windowBackground, type Look } from "../palettes/palettes";
import { onSettingsChanged, settings } from "./settings";

/** The colour theme and accent of Settings → Appearance, checked (see settings.ts). */
export function currentLook(): Look {
	const a = settings().appearance;
	return { palette: isPaletteId(a.palette) ? a.palette : "omni", accent: cleanHex(a.accent) };
}

/** What a window of one of the app's pages shows before the page paints: the theme's paper or black. */
export function pageBackground(): string {
	return windowBackground(currentLook().palette, nativeTheme.shouldUseDarkColors);
}

/** The same for a window that shows draw.io (its own grey and white with the Omni theme, as before themes). */
export function editorBackground(): string {
	const { palette } = currentLook();
	if (palette === "omni") return nativeTheme.shouldUseDarkColors ? "#1e1e22" : "#ffffff";
	return windowBackground(palette, nativeTheme.shouldUseDarkColors);
}

/** The theme and accent as the editor page's address takes them (theme.js reads them). */
export function lookQuery(): string {
	const { palette, accent } = currentLook();
	return `palette=${palette}${accent ? `&accent=${encodeURIComponent(accent)}` : ""}`;
}

/**
 * Keeps every page of the app on the chosen theme: a change in Settings reaches the pages that are
 * open (they apply it with window.omnidrawApplyLook, from ui/palettes.js or theme.js), and a page
 * that loads again gets it too (an editor page's address may name the one it was opened with).
 */
export function installLook(ours: (url: string) => boolean): void {
	const push = (wc: WebContents) => {
		if (wc.isDestroyed() || !ours(wc.getURL())) return;
		void wc.executeJavaScript(`window.omnidrawApplyLook && window.omnidrawApplyLook(${JSON.stringify(currentLook())})`, false).catch(() => undefined);
	};
	let last = JSON.stringify(currentLook());
	onSettingsChanged((_s, patch) => {
		if (!("appearance" in patch)) return;
		const now = JSON.stringify(currentLook());
		if (now === last) return;
		last = now;
		for (const wc of webContents.getAllWebContents()) push(wc);
	});
	app.on("web-contents-created", (_e, wc) => wc.on("did-finish-load", () => push(wc)));
}
