/**
 * ui/palettes.js, in the head of each of the app's pages, after tokens.css and palettes.css:
 * puts the theme and accent the server wrote on <html> (data-palette, data-accent) in place
 * before the page paints, and gives the main process window.omnidrawApplyLook to change them
 * live. (draw.io's editor page has palettes.ts built into theme.js instead.)
 */
import { applyLook, type Look } from "./palettes";

export * from "./palettes";

const w = window as unknown as { omnidrawApplyLook?: (look: Partial<Look>) => void };
const root = document.documentElement;
applyLook(document, { palette: root.getAttribute("data-palette") as Look["palette"], accent: root.getAttribute("data-accent") });
if (typeof w.omnidrawApplyLook !== "function") w.omnidrawApplyLook = (look) => applyLook(document, look);
