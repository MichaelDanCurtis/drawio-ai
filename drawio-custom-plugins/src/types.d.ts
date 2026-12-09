
declare type CustomDrawioAction = UpdateVerticesAction | AddVerticesAction | GetVerticesAction
    | LinkSelectedNodeWithDataAction | NodeSelectionEnabledAction | UpdateLiveshareViewState | SetDiffSyncAction | LiveLockAction | LiveLoadingAction | LiveComposeAction | LiveNoticeAction | LivePointersAction
    | AiGetModelAction | AiApplyOpsAction | AiSetSelectionAction | AiSetLassoModeAction
    | AiSetStatusAction | AiOpenPromptAction | AiExportImageAction | AiSearchShapesAction
    | AiResolveReviewAction | AiSetMarkupModeAction | AiSetBadgesAction | AiExportVsdxAction | AiImportDiagramAction
    | AiPagesAction | AiExportPdfAction | AiPrintPdfAction | AiNotesAction | AiNotesConfigAction
    | DesktopPrefsAction | DesktopPresentationAction | DesktopPresentationToursAction | DesktopReportStateAction
    | DesktopShapesAction | DesktopInsertShapeAction | DesktopReportShapeSetsAction | DesktopSetShapeSetAction | DesktopGalleryResultsAction;
declare type CustomDrawioEvent = NodeSelectedEvent | GetVerticesResultEvent
    | UpdateLocalStorage | PluginLoaded | LiveLockEvent | LivePageEvent | LiveComposeEvent | CursorChangedEvent | SelectionChangedEvent | FocusChangedEvent | InvokeCommandEvent | SelectionRectangleChangedEvent
    | AiModelEvent | AiApplyOpsResultEvent | AiAckEvent | AiAskEvent | AiLassoEvent | AiExportImageEvent | AiSearchShapesEvent
    | AiReviewEvent | AiMarkupEvent | AiBadgeClickEvent | AiExportVsdxEvent | AiImportDiagramEvent | AiPagesEvent | AiExportPdfEvent | AiPrintPdfEvent | AiNotesEvent
    | DesktopCommandEvent | DesktopStateEvent | DesktopShapeSetsEvent | DesktopGallerySearchEvent;

// The editor tools shared with the desktop app (standalone/src/renderer/desktop-toolbar.js and
// presentation.js, loaded as plugins): their messages keep the desktop app's names.

/** Changes the look of the open editor: nothing in it is loaded again. */
declare interface DesktopPrefsAction {
    action: "desktopPrefs";
    iconStyle?: string;
    toolbar?: string;
    matrix?: string;
}

declare interface DesktopPresentationAction {
    action: "desktopPresentation";
    enabled: boolean;
}

/** The diagram's map tours, for presentation mode to offer and play (it finds their shapes on each page). */
declare interface DesktopPresentationToursAction {
    action: "desktopPresentationTours";
    tours: { mapId: string; title: string; steps: { title: string; caption: string; nodeIds: string[] }[] }[];
    /** Play the first tour that has shapes on the page shown. */
    start: boolean;
}

declare interface DesktopReportStateAction {
    action: "desktopReportState";
    /** The answer names it. */
    reqId: number;
}

/** A toolbar button or key of the shared editor tools: "present", "exitPresentation", "settings", ... */
declare interface DesktopCommandEvent {
    event: "desktopCommand";
    command: string;
}

declare interface DesktopStateEvent {
    event: "desktopState";
    state: DesktopLookState;
    /** The request this answers. */
    reqId?: number;
    /** Sent unasked, once, when the tools have loaded in a page. */
    loaded?: boolean;
}

// ----- the Shape Workshop's side of the editor (galleries as palettes and in draw.io's search, draw.io's shape sets) -----

/** A shape ready for the editor: a style (an image), or draw.io XML. */
declare type DesktopShape = { style: string; w: number; h: number; title: string } | { xml: string; w: number; h: number; title: string };

/** The palettes the host adds to the shapes sidebar: the enabled galleries' first pages (and, in the desktop app, the user's shape folders). */
declare interface DesktopShapesAction {
    action: "desktopShapes";
    libraries: unknown[];
}

/** Puts a shape in the middle of the view, selected. The page can see a message twice: `seq` makes it insert once. */
declare interface DesktopInsertShapeAction {
    action: "desktopInsertShape";
    shape: DesktopShape;
    seq: number;
}

declare interface DesktopReportShapeSetsAction {
    action: "desktopReportShapeSets";
}

/** Shows or hides one of draw.io's own shape sets (".scratchpad" is the Scratchpad). */
declare interface DesktopSetShapeSetAction {
    action: "desktopSetShapeSet";
    id: string;
    on: boolean;
}

/** The host's answer to "desktopGallerySearch". */
declare interface DesktopGalleryResultsAction {
    action: "desktopGalleryResults";
    reqId: number;
    shapes: DesktopShape[];
}

/** draw.io's own shape sets and which are shown (what its "More Shapes" dialog chose between). */
declare interface DesktopShapeSetsEvent {
    event: "desktopShapeSets";
    groups: unknown[];
}

/** draw.io's sidebar search asks the host for gallery shapes that match. */
declare interface DesktopGallerySearchEvent {
    event: "desktopGallerySearch";
    reqId: number;
    query: string;
    limit: number;
}

/** What the editor's toolbar plugin shows now (its answer to "desktopReportState"). */
declare interface DesktopLookState {
    host: string;
    icons: string;
    toolbar: string;
    matrix: string;
    matrixMounted: boolean;
    formatDots: boolean;
    themed: boolean;
    tips: boolean;
    presenting: boolean;
    /** Titles of the map tours presentation mode offers on the page shown. */
    tours: string[];
    /** The tour playing. */
    tour: { title: string; step: number; steps: number; highlighted: number; caption: string } | null;
    /** Titles of the palettes the host added to the shapes sidebar (galleries). */
    palettes: string[];
    buttons: { mark: boolean; shapes: boolean; panels: number; ruler: boolean; present: boolean; workshop: boolean; chat: boolean };
}

// ---------------------------------------------------------------------------
// AI protocol
// ---------------------------------------------------------------------------

declare interface AiRect { x: number; y: number; width: number; height: number }

declare interface AiCell {
    id: string;
    kind: "vertex" | "edge" | "container" | "group";
    label: string;
    style?: string;
    /** Omitted when the parent is the default layer. */
    parent?: string;
    layer?: string;
    geometry?: AiRect;
    source?: string;
    target?: string;
    /** Edge waypoints, in graph coordinates. */
    points?: { x: number; y: number }[];
    /** Custom attributes of object-valued cells (tooltip, link, placeholders, ...). */
    data?: Record<string, string>;
    selected?: boolean;
    /** Only for scope=selection: cell is not selected but adjacent to the selection. */
    context?: boolean;
}

declare interface AiDiagramModel {
    /** The page that was read; `current` when it is the one shown in the editor. */
    page: { id: string; name: string; index: number; count: number; current: boolean };
    layers: { id: string; name: string; visible: boolean; locked: boolean }[];
    bounds: AiRect;
    selection: string[];
    cells: AiCell[];
    truncated: boolean;
    totalCells: number;
}

declare type AiStyleValue = string | number | boolean | null;

declare type AiPlacement = {
    relativeTo: string;
    side: "right" | "left" | "above" | "below";
    gap?: number;
};

declare type AiOp =
    | { op: "addShape"; tempId?: string; label?: string; x?: number; y?: number; width?: number; height?: number;
        style?: string; styleProps?: Record<string, AiStyleValue>; parent?: string; placement?: AiPlacement; data?: Record<string, string> }
    | { op: "addEdge"; tempId?: string; source: string; target: string; label?: string; style?: string;
        styleProps?: Record<string, AiStyleValue>; parent?: string; points?: { x: number; y: number }[] }
    | { op: "update"; id: string; label?: string; style?: string; styleProps?: Record<string, AiStyleValue>;
        x?: number; y?: number; width?: number; height?: number; parent?: string;
        source?: string; target?: string; data?: Record<string, string | null> }
    | { op: "delete"; ids: string[]; includeEdges?: boolean }
    | { op: "move"; ids: string[]; dx: number; dy: number }
    | { op: "resize"; ids: string[]; width?: number; height?: number; scale?: number }
    | { op: "group"; ids: string[]; tempId?: string; label?: string; style?: string; padding?: number }
    | { op: "ungroup"; ids: string[] }
    | { op: "align"; ids: string[]; align: "left" | "center" | "right" | "top" | "middle" | "bottom" }
    | { op: "distribute"; ids: string[]; direction: "horizontal" | "vertical" }
    | { op: "zOrder"; ids: string[]; position: "front" | "back" }
    | { op: "layout"; ids?: string[]; parent?: string;
        type: "hierarchical" | "horizontalHierarchical" | "tree" | "horizontalTree" | "radialTree" | "organic" | "circle" | "grid" | "route";
        spacing?: number }
    | { op: "insertXml"; xml: string; dx?: number; dy?: number; parent?: string }
    | { op: "replaceAll"; xml: string }
    | { op: "addLayer"; tempId?: string; name?: string; visible?: boolean; locked?: boolean; position?: "front" | "back" }
    | { op: "renameLayer"; id: string; name: string }
    | { op: "setLayerVisible"; id: string; visible: boolean }
    | { op: "setLayerLocked"; id: string; locked: boolean }
    | { op: "moveToLayer"; ids: string[]; layer: string };

declare interface AiOpResult {
    index: number;
    op: string;
    ok: boolean;
    error?: string;
    ids?: string[];
}

declare interface AiGetModelAction {
    action: "aiGetModel";
    scope: "page" | "selection";
    includeStyles: boolean;
    maxCells: number;
    /** Id or name of the page to read; default the one shown in the editor, which stays shown. */
    page?: string;
    /** With scope "selection": only the selected cells themselves, without what is inside them or connected to them. */
    selectedOnly?: boolean;
}

declare interface AiApplyOpsAction {
    action: "aiApplyOps";
    ops: AiOp[];
    selectResult: boolean;
    flash: boolean;
    /**
     * Show the batch being built: new shapes appear one after another, connectors draw in
     * along their path, moved shapes glide to their place. Only what is seen: the edit is
     * applied at once, as without it.
     */
    animate?: boolean;
    /** Stop at the first failing operation and roll the whole batch back. */
    atomic: boolean;
    /** Keep the result as a pending AI change the user accepts or rejects. */
    review?: boolean;
    /**
     * The user's own change, made through the host's UI (the Shape Workshop's colours), not an
     * AI change: it is never held for review, and a review that is pending takes it as it takes
     * an edit made in the editor (it becomes part of what "Reject all" goes back to, unless it
     * touches a cell the AI changed).
     */
    user?: boolean;
    /**
     * Apply only while this page (its id) is the one shown. On any other page nothing is done and
     * every operation fails: for a step that follows another batch and must land where that did
     * (cell ids alone do not say which page, two pages can hold the same ones).
     */
    page?: string;
}

declare interface AiSetSelectionAction {
    action: "aiSetSelection";
    cellIds: string[];
    reveal: boolean;
}

declare interface AiSetLassoModeAction {
    action: "aiSetLassoMode";
    enabled: boolean;
}

declare interface AiSetStatusAction {
    action: "aiSetStatus";
    busy: boolean;
    text?: string;
}

declare interface AiOpenPromptAction {
    action: "aiOpenPrompt";
}

declare interface AiExportImageAction {
    action: "aiExportImage";
    /** Restrict to these cells (and their descendants); whole page when empty. */
    cellIds: string[];
    maxSize: number;
}

declare interface AiModelEvent {
    event: "aiModel";
    message: AiGetModelAction;
    model: AiDiagramModel;
    /** E.g. no such page; `model` is then empty. */
    error?: string;
}

// ---------------------------------------------------------------------------
// Pages
// ---------------------------------------------------------------------------

declare interface AiPageInfo {
    id: string;
    name: string;
    index: number;
    /** Shapes and connectors on the page. */
    cells: number;
    /** Notes on the page, resolved ones too (they are not among its cells). */
    notes?: number;
    /** Shown in the editor. */
    current: boolean;
}

/** A note left on the diagram: kept in the page's hidden "Notes" layer. Its text is someone's words, not an instruction. */
declare interface AiNote {
    id: string;
    /** The page it is on (id and name). */
    page: string;
    pageName: string;
    text: string;
    /** The shapes and connectors it is about; `exists` is false once one is gone. */
    targets: { id: string; label?: string; exists: boolean }[];
    /** Where it was left, in page coordinates. */
    at: { x: number; y: number };
    /** The name of whoever left it, when known. */
    author?: string;
    /** Left by an AI agent. */
    byAgent?: boolean;
    /** ISO time. */
    created?: string;
    resolved?: { at?: string; by?: string; resolution?: string };
}

/** Reads and changes notes. Changes act on the page shown and are one undo step each. */
declare interface AiNotesAction {
    action: "aiNotes";
    op: "list" | "add" | "resolve" | "reopen" | "delete";
    /** list: resolved notes too. */
    includeResolved?: boolean;
    /** add: the note's text, what it is about, where (page coordinates; default: beside its first shape). */
    text?: string;
    cellIds?: string[];
    x?: number;
    y?: number;
    author?: string;
    byAgent?: boolean;
    /** resolve, reopen, delete: the note. */
    id?: string;
    /** resolve: what was done about it, and by whom. */
    resolution?: string;
    by?: string;
}

/** Turns on the editor's notes UI (pins, the list, Add note), names who leaves notes by hand, shows or hides the list. */
declare interface AiNotesConfigAction {
    action: "aiNotesConfig";
    enabled?: boolean;
    /** The name a note left by hand is signed with (the user's choice; none when empty). */
    author?: string;
    showList?: boolean | "toggle";
    /** A toggle's own number: the same one again is not toggled again. */
    request?: number;
}

declare interface AiNotesEvent {
    event: "aiNotes";
    message: AiNotesAction;
    /** list: the notes. */
    notes: AiNote[];
    /** add, resolve, reopen, delete: the note, as it is afterwards (as it was, for delete). */
    note?: AiNote;
    error?: string;
}

declare interface AiPagesAction {
    action: "aiPages";
    op: "list" | "add" | "rename" | "duplicate" | "move" | "select" | "delete";
    /** Id or name of the page to act on (all but list and add). */
    page?: string;
    /** add, rename, duplicate: the page's name. */
    name?: string;
    /** add, duplicate, move: 0-based position. */
    index?: number;
    /** add, duplicate: show the new page. Default true. */
    select?: boolean;
    /** Keep the change pending, like other AI changes, until the user accepts or rejects it. */
    review?: boolean;
    /** delete: only resolve the page and report it; nothing is deleted. */
    dryRun?: boolean;
}

declare interface AiPagesEvent {
    event: "aiPages";
    message: AiPagesAction;
    /** Every page, after the operation. */
    pages: AiPageInfo[];
    /** The page the operation acted on (the new page for add and duplicate; as it was, for delete). */
    page?: AiPageInfo;
    /** The page is one the AI added in the pending review. */
    aiAdded?: boolean;
    error?: string;
}

declare interface AiApplyOpsResultEvent {
    event: "aiApplyOpsResult";
    message: AiApplyOpsAction;
    results: AiOpResult[];
    idMap: Record<string, string>;
    rolledBack: boolean;
    /** The id of the page the batch was applied on (the one shown as it began). */
    page?: string;
}

declare interface AiAckEvent {
    event: "aiAck";
    message: AiSetSelectionAction | AiSetLassoModeAction;
    error?: string;
}

declare interface AiExportImageEvent {
    event: "aiExportImage";
    message: AiExportImageAction;
    /** PNG data URL, or empty when export is not possible. */
    dataUrl: string;
    error?: string;
}

declare interface AiExportVsdxAction {
    action: "aiExportVsdx";
    /** Only the page that is visible in the editor; otherwise every page. */
    currentPageOnly: boolean;
}

declare interface AiExportVsdxEvent {
    event: "aiExportVsdx";
    message: AiExportVsdxAction;
    /** Base64 of the .vsdx package; empty when the export failed. */
    data: string;
    pages: number;
    shapes: number;
    connectors: number;
    images: number;
    warnings: string[];
    error?: string;
}

declare interface AiExportPdfAction {
    action: "aiExportPdf";
    /** Only the page that is visible in the editor; otherwise every page. */
    currentPageOnly: boolean;
    /** Document title stored in the PDF. */
    title?: string;
}

/**
 * For a host in a browser: every page (or the one shown) goes to the browser's print dialog as
 * draw.io's SVG, one to a sheet of the drawing's size, so that "Save as PDF" there gives a PDF
 * whose text stays text. Answered once the dialog has been asked for.
 */
declare interface AiPrintPdfAction {
    action: "aiPrintPdf";
    currentPageOnly: boolean;
    /** The name the browser offers for the file. */
    title?: string;
}

declare interface AiPrintPdfEvent {
    event: "aiPrintPdf";
    message: AiPrintPdfAction;
    pages: number;
    warnings: string[];
    error?: string;
}

declare interface AiExportPdfEvent {
    event: "aiExportPdf";
    message: AiExportPdfAction;
    /** Base64 of the PDF; empty when the export failed. */
    data: string;
    pages: number;
    warnings: string[];
    error?: string;
}

declare interface AiImportDiagramAction {
    action: "aiImportDiagram";
    /** "csv" builds the diagram in the editor, which must be empty, and empties it again. */
    format: "visio" | "gliffy" | "graphml" | "lucidchart" | "miro" | "csv";
    /** The file's name: it tells Visio drawings, stencils and templates apart. */
    fileName: string;
    /** Base64 of the file. */
    data: string;
    /** Gives up when draw.io's converter has not finished by then. */
    timeoutMs?: number;
}

declare interface AiImportDiagramEvent {
    event: "aiImportDiagram";
    /** The action without its data. */
    message: AiImportDiagramAction;
    /** An uncompressed <mxfile>; empty when the conversion failed. */
    xml: string;
    /** "stencil" when a Visio stencil's shapes were laid out on a page. */
    kind: "diagram" | "stencil";
    /** A stencil as a draw.io library (`<mxlibrary>[…]</mxlibrary>`), next to its page in `xml`. */
    library?: string;
    pages: number;
    shapes: number;
    connectors: number;
    /** What did not carry over. */
    warnings: string[];
    error?: string;
}

declare interface AiSearchShapesAction {
    action: "aiSearchShapes";
    query: string;
    limit: number;
    /**
     * For a caller that shows the shapes and adds them to a diagram (the Shape Workshop): each
     * comes with its thumbnail as the sidebar draws it (SVG text), a shape of several cells
     * with all of its XML (otherwise cut at 6,000 characters, which is enough to read it), and
     * a single cell that has a label with its XML too (otherwise its style and size alone).
     */
    previews?: boolean;
    /** Only draw.io's own shapes: the galleries' shapes the host adds to this search are left out (up to 60 shapes). */
    ownOnly?: boolean;
}

declare interface AiShapeTemplate {
    title: string;
    library?: string;
    style: string;
    width: number;
    height: number;
    isEdge: boolean;
    /** Present when the template consists of several cells (e.g. a UML class). */
    xml?: string;
    /** The sidebar's thumbnail of the shape, as SVG text (only when asked for with `previews`). */
    preview?: string;
}

declare interface AiSearchShapesEvent {
    event: "aiSearchShapes";
    message: AiSearchShapesAction;
    shapes: AiShapeTemplate[];
    error?: string;
}

/** The user asked the AI something from inside the diagram (inline prompt). */
declare interface AiAskEvent {
    event: "aiAsk";
    prompt: string;
    cellIds: string[];
    region?: AiRect;
    /** How the request was made in the diagram; defaults to the inline prompt. */
    source?: "prompt" | "markup" | "image";
    /** Number of marks, for source=markup. */
    markCount?: number;
    images?: { mimeType: "image/png"; base64: string }[];
}

declare interface AiBadge {
    cellId: string;
    kind: "error" | "warning" | "info";
    tooltip: string;
}

/** Replaces all badges of `group` (small clickable icons on cells; not saved in the file). */
declare interface AiSetBadgesAction {
    action: "aiSetBadges";
    group: string;
    badges: AiBadge[];
}

declare interface AiBadgeClickEvent {
    event: "aiBadgeClick";
    group: string;
    cellId: string;
}

declare interface AiSetMarkupModeAction {
    action: "aiSetMarkupMode";
    enabled: boolean;
}

/** Markup mode was entered or left inside the diagram. */
declare interface AiMarkupEvent {
    event: "aiMarkup";
    active: boolean;
}

/** The user finished a lasso selection inside the diagram. */
declare interface AiLassoEvent {
    event: "aiLasso";
    cellIds: string[];
    region?: AiRect;
    lassoModeEnabled: boolean;
}

declare interface InvokeCommandEvent {
    event: "invokeCommand";
    command: "export" | "exportVisio" | "exportPdf" | "importDiagram" | "save" | "convert";
}

declare interface FocusChangedEvent {
    event: "focusChanged";
    hasFocus: boolean;
}

declare interface NodeSelectionEnabledAction {
    action: "setNodeSelectionEnabled";
    enabled: boolean;
}

declare interface UpdateVerticesAction {
    action: "updateVertices",
    verticesToUpdate: { id: string; label: string }[];
}

declare interface AddVerticesAction {
    action: "addVertices";
    vertices: { label: string }[];
}

declare interface GetVerticesAction {
    action: "getVertices";
}

declare interface LinkSelectedNodeWithDataAction {
    action: "linkSelectedNodeWithData";
    linkedData: any;
}

declare interface NodeSelectedEvent {
    event: "nodeSelected";
    linkedData: any;
    label: string;
}

declare interface GetVerticesResultEvent {
    event: "getVertices";
    message: GetVerticesAction;
    vertices: { id: string; label: string }[];
}

declare interface UpdateLocalStorage {
    event: "updateLocalStorage";
    newLocalStorage: Record<string, string>;
}

declare interface PluginLoaded {
    event: "pluginLoaded";
    pluginId: string;
}

// Liveshare 

declare interface CursorChangedEvent {
    event: "cursorChanged";
    position: { x: number, y: number } | undefined;
}

declare interface SelectionChangedEvent {
    event: "selectedCellsChanged";
    selectedCellIds: string[];
}

declare interface SelectionRectangleChangedEvent {
    event: "selectedRectangleChanged";
    rect: Rectangle | undefined;
}

declare interface Rectangle {
    start: { x: number, y: number },
    end: { x: number, y: number },
}

declare interface UpdateLiveshareViewState {
    action: "updateLiveshareViewState";
    cursors: ParticipantCursorInfo[];
    selectedCells: ParticipantSelectedCellsInfo[];
    selectedRectangles: ParticipantSelectedRectangleInfo[];
    /** Cells on the page shown that someone else holds (Go live): they cannot be selected here. */
    lockedCells?: string[];
}

/** Go live: a line for the person, shown in the editor for a few seconds. */
declare interface LiveNoticeAction {
    action: "liveNotice";
    text: string;
}

/**
 * Whether this person's pointer and selection rectangle are reported (`cursorChanged`,
 * `selectedRectangleChanged`). On until a host turns them off: one that shows them only while a
 * diagram is shared turns them off the rest of the time, and so is not sent each move of the mouse.
 */
declare interface LivePointersAction {
    action: "livePointers";
    on: boolean;
}

/**
 * Turns draw.io's diff sync on or off for the diagram that is open (its embed protocol only
 * takes it when a diagram is loaded, which would lose the undo history and the view). On:
 * follow it with draw.io's own `resetDiff` action, which makes the diagram as it is the state
 * changes are counted from; each change is then reported with a patch and a checksum.
 */
declare interface SetDiffSyncAction {
    action: "setDiffSync";
    on: boolean;
}

/**
 * Stops the user from changing the diagram (on) or lets them again (off), for the moment a
 * shared diagram is put in place of the open one. The answer says the lock has taken hold:
 * every change reported before it was the user's; what is reported between it and the end of
 * the replacing is the replacing itself.
 */
/**
 * A shared diagram is being put in place of the open one, this person's own changes going back
 * on top (on), or that is over (off). While it is going on, the AI review does not look at the
 * diagram: see liveState.ts.
 */
declare interface LiveLoadingAction {
    action: "liveLoading";
    on: boolean;
}

/**
 * Works out a diagram from a whole one and the changes made to it since, with draw.io's own
 * functions and without touching the diagram that is open: what a shared diagram is on its board
 * (a snapshot and the patches after it), as one diagram to put in place.
 */
declare interface LiveComposeAction {
    action: "liveCompose";
    xml: string;
    patches: Record<string, unknown>[];
}

declare interface LiveComposeEvent {
    event: "liveCompose";
    xml?: string;
    checksum?: string;
    error?: string;
    message: LiveComposeAction;
}

declare interface LiveLockAction {
    action: "liveLock";
    on: boolean;
}

/** The page of the diagram that is shown (its id): sent when diff sync is turned on and whenever another page is shown. */
declare interface LivePageEvent {
    event: "livePage";
    page: string;
}

declare interface LiveLockEvent {
    event: "liveLock";
    on: boolean;
    message: LiveLockAction;
}

declare interface ParticipantCursorInfo {
    id: string;
    position: { x: number, y: number };
    label: string | undefined;
    color: string;
}

declare interface ParticipantSelectedCellsInfo {
    id: string;
    color: string;
    selectedCellIds: string[];
}

declare interface ParticipantSelectedRectangleInfo {
    id: string;
    color: string;
    rectangle: Rectangle;
}

// ---------------------------------------------------------------------------
// Review: AI edits are applied but stay pending until the user accepts them
// ---------------------------------------------------------------------------

declare interface AiChange {
    id: string;
    change: "added" | "removed" | "changed";
    cellKind: "vertex" | "edge" | "layer";
    label: string;
    /** For changed cells: which aspects differ from before the AI touched them. */
    fields?: ("label" | "style" | "geometry" | "parent" | "connection" | "visible")[];
    /** Name of the page the change is on, when that is not the page shown in the editor. */
    page?: string;
}

/** A change the AI made to the page list (drawio_pages). */
declare interface AiPageChange {
    change: "added" | "renamed" | "moved";
    /** Page id. */
    page: string;
    name: string;
    /** renamed: the name before. */
    from?: string;
}

declare interface AiReviewSummary {
    added: number;
    changed: number;
    removed: number;
    /** Pending page changes (added, renamed or moved pages); omitted when there are none. */
    pages?: number;
}

/** Sent whenever the set of pending AI changes changes; empty when nothing is pending. */
declare interface AiReviewEvent {
    event: "aiReview";
    pending: boolean;
    summary: AiReviewSummary;
    /** Changes on every page; those on other pages than the one shown name their page. */
    changes: AiChange[];
    pageChanges?: AiPageChange[];
    /** How the last review ended, if it just ended. */
    resolved?: "accepted" | "rejected" | "mixed";
}

/** Accept (keep) or reject (revert) pending AI changes: these cells on the page shown, or every change on every page (and the AI's page changes) when cellIds is omitted. */
declare interface AiResolveReviewAction {
    action: "aiResolveReview";
    decision: "accept" | "reject";
    cellIds?: string[];
}
