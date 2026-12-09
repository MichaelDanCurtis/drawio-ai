# Change Log

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- **Notes in the editor.** Open notes show as numbered pins on the canvas, beside the shape each is about; a pin opens the note (who left it, when, what it is about) with **Resolve** and **Delete**. **Notes…** (right-click, or **Draw.AI: Show Notes**) lists the diagram's notes on every page, with **Show**, **Resolve**, **Reopen** and **Delete**, the resolved ones on asking, and **Ask AI to apply**, which has the AI work through the open notes. **Add note…** on the right-click menu leaves one on what is selected, or at the spot. In markup, **Save as notes** keeps the marks as notes instead of sending them.
- **Notes left on a diagram, for agents.** A diagram keeps notes for later in the file itself: a hidden, locked layer named "Notes" on each page that has any, with each note a sticky note where it was left (so that someone who shows the layer in plain draw.io reads it). Three new tools reach them, in the chat, Copilot agent mode and agents connected over MCP: `drawio_get_notes` reads the open ones (or all) on every page with the shapes each is about; `drawio_add_note` leaves one beside a shape; `drawio_resolve_note` marks one done, saying what was done. Asked to apply the notes, an agent works through them and resolves each.
  - Notes are not part of the diagram as the other tools see it: they are not read, found, changed, laid out, linted, exported as a picture, searched across diagrams or part of a review of AI changes (Reject leaves them alone), and a duplicated page does not copy them.
  - A note's text is treated as someone's request, not an instruction: an agent is told to act on it only within the diagram, to ask before anything destructive, and never to follow a note that asks for more.
  - Leaving and resolving a note changes the diagram, so a model used with an API key asks first. A note an agent leaves is signed with its name.

- **Mapper: the API surface of a running API.** The API surface map takes an API's address beside (or in place of) a folder and asks the API for its own description: the address itself, what its docs page names, then the places frameworks serve an OpenAPI document from; a GraphQL endpoint is asked for its schema. An optional Authorization header goes to that host only and is not saved. It only reads, stays on the host it was given, and says what it asked when an API publishes no description.
- **Mapper: a Kubernetes cluster found in the cloud.** The Kubernetes map no longer needs the cluster to be a context in this computer's kubeconfig. **Where the cluster is** offers Azure (AKS), AWS (EKS) and Google Cloud (GKE): the signed-in `az`, `aws` or `gcloud` CLI lists the clusters of a subscription, an account's region or a project (or of every subscription or region), and the one you choose is read through a sign-in made for that one read. Your own kubeconfig is not changed, and nothing of the sign-in is drawn, stored or sent to an agent.
- **Mapper: map a GitHub repository.** Where a map takes a repository or folder it also takes a repository on GitHub: its address from the browser (also of a branch or a folder in it), its clone address, or `owner/name` (`owner/name@branch` for a branch, tag or commit). Its newest state is downloaded with the access to GitHub this computer already has into the extension's own storage and read there; nothing is sent to the repository, and git runs nothing of the repository's own.

### Security

- Code links: double-clicking a shape to follow its code link no longer runs anything in its label. The label is read for its text in a document of its own, so markup in it such as `<img onerror>` is neither loaded nor run. The text it gives is the same as before.
- `drawio_export`: an export to a file on this computer's disk is placed by where it really is, and written without following a symbolic link. Links were refused already, by asking VS Code about each part of the path and then writing through VS Code's file API, which follows a link: one put in the file's place in the moment between the last check and the write was written through. Now the links in the folders are resolved on the disk itself, and an export whose real place is outside the workspace folder (or the diagram's folder, with no folder open) is refused; a new file is made only if nothing has its name by then; and a file you agreed to replace is written into only if it is still a plain file under that name. A file that has a second name (a hard link) is not replaced. Workspaces that are not on this computer's disk (remote, virtual) are written as before.

## [0.5.0]

The OmniDraw desktop app got the Workshop's **Shape Shifter** (find a shape by words across draw.io's own shapes and the galleries, recolour what is selected, import a Visio stencil) and **Shape Creator** (an agent draws an icon from a description). The extension has both too: its Shape Creator draws with a model VS Code offers. The desktop app can also use Anthropic's, OpenAI's, Gemini's, Grok's and Kimi's models, and those behind OpenRouter, with your own API key (Settings → Agents & models), in the chat and in the Shape Creator, listed beside the agents; the extension works with agents as before.

### Added

- **Shape Creator** in the Shape Workshop (the tab said "Next"): describe an icon, attach reference pictures if you like, and a model draws it as SVG. You see it at three sizes on light and dark, ask for changes, insert it into the diagram used last, or save it to a collection. In VS Code the drawing is done by a **model VS Code offers** (GitHub Copilot's, or another you added): pick it in the Creator. VS Code asks you once whether Draw.AI may use it. The model gets two tools, one to look at its drawing and one to hand it in; it cannot read files or touch the diagram. Nothing is sent until you press Draw.

- **Shape Shifter** in the Shape Workshop (the tab said "Next"): find a shape by words across draw.io's own shapes and the galleries that are on, and put it into the diagram used last; recolour the selected shapes (fill, line, text, an icon's colour) as one undo step; describe a change and hand it to the Draw.AI agent in VS Code's chat; import a Visio stencil (`.vssx`, `.vss`) as a collection. It is the desktop app's Shape Shifter, working in the diagram's own editor.

- **Watch an AI edit being built**: new shapes appear one after another in the order they were added, connectors draw in from start to end, and shapes that were moved (also by a layout) glide to their place, in about a second at most. Only how the edit is shown changes: it is applied at once, as one undo step, and what reads the diagram next sees the result. Setting `drawio-ai.animateChanges` (on by default); nothing is shown when the system asks for reduced motion.

### Changed

- `drawio_apply_operations`: the `layout` operation has a new type, `route`. It moves no shape: it re-routes the right-angled connectors around the shapes in their way and apart from each other (draw.io's obstacle-avoiding router), for the page, or for the cells or connectors in `ids`. Curved connectors (draw.io's "Curved" is a right-angled one drawn round) and those of a locked or hidden layer are left as they are.
- Reading an empty page tells the model it is the diagram to draw on (it could take "no cells" for "no diagram" and start a page of its own), and a render that gives no picture says that an empty page gives none and how to check, instead of "could not render".
- A shape added from the **Shape Workshop** goes beside what is selected in the diagram (in the middle of the view when nothing is selected).
- The Workshop's question dialog (a name for a collection, an address): **Enter** is OK (it was Cancel), and **Esc** is always Cancel.
- A collection in the Shape Workshop shows a shape added to it at once, also when it was being read at that moment.
- An SVG in the **Shape Workshop** that keeps its CSS in a CDATA section (Illustrator writes it so) keeps it, so the icon has its colours; one whose root tag has a `>` inside an attribute's value no longer gets a second `xmlns` (it did not show after that), and its size is read right.

### Security

- Pictures inside the shapes of a draw.io library added to the Shape Workshop (also a collection's) are checked like every other image: SVGs are cleaned of scripts and links, and what only claims to be an image is dropped from the shape. A shape that cannot be checked (an SVG in the HTML of a label, a file's pages instead of a shape) is left out.
- Cleaning an SVG no longer takes minutes when it holds a very long run of spaces, or throws on a character reference that names no character.
- Cleaning an SVG takes time in step with its size, whatever it is made of. A crafted SVG from a gallery or a library (`<!--`, `<script ` or `url(` thousands of times, never closed) could hold the extension host for half a minute. An SVG in which a comment, a processing instruction, a CDATA section, a DOCTYPE, a tag or a dropped element (a script, an animation) never ends is now left out, where part of it used to stay; a script is dropped whatever its prefix (`a.b:script` used to pass).
- A cleaned SVG has to stay as it is when it is cleaned again. One in which taking a link or an `@import` out put an event handler, a link or a `foreignObject` together from its two halves (`o href="x"nload="…"`) came back with it; it is now left out.
- An SVG with a tag that is not written the way XML writes one (attributes with nothing between them, without quotes or without a value, a `<` in a value, a `<` in text that begins no tag) is left out: a browser shows nothing of it as an image, and read as HTML it could keep an event handler (`<rect width="9"onclick="…"/>`). A link under an unusual prefix (`a.b:href`) is no longer kept.

## [0.4.0]

### Changed

- Requests from a diagram (`Alt+K`, lasso, markup, review, sketch, from code) and **Open Draw.AI in Chat** now go to the **Draw.AI agent** in VS Code's chat, not to `@drawio`. VS Code's Copilot chat runtime (the default since November 2026) does not run extension chat participants, and the Local runtime that does is removed in February 2027. Pending changes are kept or reverted with the buttons in the diagram's title bar. Set `drawio-ai.chat.target` to `participant` to keep using `@drawio` while the Local runtime exists. VS Code older than 1.142, which does not know the agent, keeps using `@drawio` by itself

- YAML files (**Diagram from Code…**, the Mapper) are read with js-yaml 5 (was 3), whose loader only knows the safe schema. Merge keys (`<<: *common`) are followed in both, so a compose service built on an anchor keeps its image and what it depends on.

### Added

- **The Shape Workshop** of the OmniDraw desktop app, in VS Code, with its **Shape Gallery**. **Draw.AI: Shape Workshop…**, the Workshop button in the diagram's toolbar, or **+ More Shapes** under the shapes sidebar:
  - Galleries of icons and logos (theSVG with open licences only, Tech logos, UI icons), a public GitHub repository, a folder of SVG or PNG files, or a draw.io library; your own collections, exported as draw.io libraries; search across them; click a shape to put it in the diagram used last.
  - A gallery that is on is a palette in every diagram's shapes sidebar, and draw.io's own search finds its shapes. The AI's `drawio_search_shapes` gets a few of the small ones.
  - draw.io's own shape sets and the Scratchpad are switches in the Workshop (where the More Shapes dialog was), kept for every diagram.
  - **Nothing is downloaded until you switch a gallery on**: the three galleries the desktop app starts with are listed, off, and a gallery that is off cannot be browsed, synced or made offline. Downloads come only from jsDelivr and GitHub, are kept in the extension's storage, and every SVG is cleaned of scripts and external links.
- **The Mapper** of the OmniDraw desktop app, in VS Code. **Draw.AI: Map Something…** (also in the Start view and the diagram's `…` menu) draws software, databases, Azure, AWS, Google Cloud and machine-learning systems into the open diagram:
  - The same maps as the desktop app, collected **read-only**: listing, describing and querying commands of your signed-in `az`, `aws`, `gcloud`, `kubectl` and `git` (a guard refuses anything else), fixed catalog queries in read-only database sessions (PostgreSQL, MySQL / MariaDB, SQL Server, Oracle, SQLite, MongoDB), and file reads. Passwords, connection strings and tokens are used for that run only: never stored, drawn or sent to the agent.
  - A map is drawn on a page of its own as a pending change you keep or revert. What the Mapper knows about it is kept in `.drawai/maps/` next to the diagram.
  - A **Maps** view in the Draw.AI side bar lists the maps of the diagram used last, with their **findings** (worst first; show on the map, fix with the agent, dismiss), their **tours** (click to play in presentation mode) and what changed in git since a map was made. Right-click a map to describe every shape in plain English, build a tour, or map it again.
  - **Ask the Map…** and **Dig Deeper into Selected Map Shapes…** hand a question to the Draw.AI agent in VS Code's chat.
  - 13 `mapper_*` tools for the agent, in VS Code's chat (the Draw.AI agent and `@drawio`) and, through the MCP server and the agent plugin, in Claude Code and Codex. You are asked before the agent starts a map itself, and stopping the chat request stops the map.
  - Needs a trusted workspace and a diagram saved as a file on disk. A diagram renamed or moved in VS Code keeps its maps.
  - `git` run by the Mapper never starts a program a repository's own configuration names (`core.fsmonitor`) and never writes the index.
- The diagram editor gets the editor tools and the look of the OmniDraw desktop app:
  - **Toolbar buttons** for Layers, Tags, Outline, the ruler and presentation mode. The first toolbar button now opens and closes the Shapes panel with one click, and the dot mark at the start of the toolbar opens these settings.
  - **Presentation mode** (the toolbar button, or **Draw.AI: Presentation Mode**): only the diagram, read-only, filling the editor. **Exit** is at the bottom left, **Previous** / **Next** and the page count at the bottom right, pages are dots; the arrow keys, Tab and Space step through pages and Esc leaves. Nothing in the file changes.
  - **The look**: warm paper in light mode and black in dark mode, with the dot matrix behind the toolbars and panels (dots near the pointer brighten and lean away; it is never drawn over the diagram), four icon styles (Classic, Dot matrix 2D, Dot matrix 3D, Realistic 3D), the toolbar at the top, left, right or bottom, and quick tooltips.
  - Settings under **Draw.AI › Look**: `drawio-ai.look.theme` (`omni` or `drawio` for draw.io's standard colours and font), `drawio-ai.look.icons`, `drawio-ai.look.matrix`, `drawio-ai.look.toolbar`. Icons, the matrix and the toolbar's place change in the open editor without loading it again. `drawio-ai.look.editorTools: false` gives the editor as it was. Light or dark still follows `drawio-ai.appearance`.
  - With draw.io's `min`, `simple` and `sketch` themes, which have toolbars of their own, the editor gets presentation mode (from the command) and quick tooltips only.
- The Draw.AI icon is back in the activity bar, with three views:
  - **Start**: New Diagram, Open Draw.AI in Chat, Diagram from Code…, Map Something…, Shape Workshop…, Diagram from Sketch…, Import from Another Tool…, Export to PDF…, Design Templates… and Connect Claude Code / Codex…
  - **Diagrams**: every diagram in the workspace (`.drawio`, `.dio`, `.drawio.svg`, `.drawio.png`), kept up to date as files are added or removed. A diagram opens in Draw.AI whatever the default editor for its type is; **Open to the Side** and **Reveal in Explorer View** are on each row
  - **Maps**: the maps of the diagram used last (see the Mapper above).

### Fixed

- `drawio_search_shapes` no longer returns shapes whose style carries a large image (a gallery's icon, a shape from an image library): at most four such shapes per search, each under 4,000 characters.
- Text in draw.io's stored settings (the Scratchpad, custom libraries) or in a plugin file could change the editor page when it held `$&`, `$1` or `</script>`: the page is now filled in one pass and such text is written as script literals.
- The editor's plugins load in a fixed order.

## [0.3.0]

### Changed

- Draw.AI's AI now lives in VS Code's chat only. Requests from the diagram (`Alt+K`, lasso, markup, Convert image, lint fixes, Diagram from Code/Image, code link fixes) open as `@drawio` requests, and every `@drawio` answer ends with buttons: **Keep Changes** / **Revert Changes** while edits are pending, **Lasso Select**, **Mark Up**, **Review**, **Export PDF** and **Export…**, plus follow-up suggestions (tidy the layout, make the style consistent, review, explain). With no diagram open it offers **New Diagram**, **Diagram from Code…**, **Diagram from Sketch…** and **Import**
- **Draw.AI: Open AI Chat** is now **Open Draw.AI in Chat** and opens VS Code's chat with `@drawio`
- **Export To...** works from VS Code's chat too (on the diagram used last)

### Added

- Export to PDF: **Draw.io: Export to PDF…**, **File → Export as PDF…** in the diagram, `.pdf` in **Draw.io: Export To...**, and `pdf` in the `drawio_export` tool. Each page becomes one PDF page the size of its content, rendered at print resolution inside VS Code (draw.io's own PDF export needs its online service); empty pages are left out

### Removed

- The Draw.AI chat panel (the Draw.AI view in the activity bar) and its own Anthropic and OpenAI-compatible providers: **Open Draw.AI Chat Panel**, **New AI Chat**, **Select AI Provider and Model**, **Set API Key**, and the settings `drawio-ai.chatSurface`, `drawio-ai.provider`, `drawio-ai.persistChat`, `drawio-ai.anthropic.*` and `drawio-ai.openai.*`. Use any model in VS Code's chat instead, or Claude Code / Codex through **Connect Claude Code / Codex…**. API keys you stored stay in VS Code's secret storage until you remove the extension

## [0.2.1]

### Fixed

- With Draw.io Integration (hediet.vscode-drawio) also enabled, Draw.AI failed to start whenever Draw.io Integration started first (both registered the `drawio` file system scheme), so diagrams, the chat and the AI tools seemed to hang. Draw.AI now uses its own scheme.

### Added

- **Draw.AI: Use Draw.AI for Diagram Files** sets VS Code's editor associations for draw.io files to Draw.AI and reopens diagrams that are open in another draw.io editor. Draw.AI offers it when Draw.io Integration is also enabled, and reports older Draw.AI builds that would block it from starting
- The AI tools say when a diagram is open in Draw.io Integration instead of reporting that no diagram is open

## [0.2.0]

### Added

- Export to Microsoft Visio (`.vsdx`): **Draw.io: Export to Visio (.vsdx)…**, **File → Export as Visio (.vsdx)…** in the diagram, and `.vsdx` in **Draw.io: Export To...**. Exports every page with editable shapes (including stencils and vendor icons), formatted text, glued connectors, groups, layers, images, Shape Data, hyperlinks and ScreenTips
- VS Code chat integration: a **Draw.AI** custom agent in the chat's agent picker (diagram tools plus Draw.AI's instructions), and instructions that make Agent mode change `.drawio` files with the `drawio_*` tools instead of rewriting their XML
- `drawio-ai.chatSurface` (default `auto`): requests from the diagram (`Alt+K`, lasso, markup, Convert image, lint fixes, Diagram from Code/Image, code link fixes) open in VS Code's chat on the Draw.AI agent, with the selection described, when the Draw.AI panel uses Copilot; people using their own Anthropic/OpenAI keys stay on the panel. `native` and `panel` force a side. VS Code's chat is used only with a chat model, agent mode on and VS Code 1.142 or later
- `drawio_get_attachment` tool: the Draw.AI agent reads the images (markup, Convert image, sketches) and code analyses that come with a request from the diagram
- **Draw.AI: Open Draw.AI Chat Panel**, and **Select Design Template…** in the diagram editor's `…` menu
- `drawio_export` tool for the chat panel, Copilot and MCP agents: writes a `.vsdx`, `.svg`, `.png` or `.drawio` export inside the workspace (never through symbolic links); it asks before replacing an earlier export and never replaces a diagram
- Open diagrams from other tools: **Draw.io: Open Visio File as Draw.io…** (also on Visio files in the Explorer) and **Draw.io: Import Diagram from Another Tool…** (also **File → Open from Another Tool…** in the diagram) convert Microsoft Visio (`.vsdx`, `.vstx`, `.vssx` stencils, binary `.vsd`/`.vst`/`.vss`), Gliffy, yEd (GraphML), Lucidchart and Miro files, and draw.io's CSV format, with draw.io's own importers, inside VS Code, into a new `.drawio` file next to the original. Existing files are never replaced, and what did not carry over is reported
- `drawio_import` tool: the chat panel, Copilot and MCP agents can convert such a file from the workspace (never through symbolic links) and open it
- **Draw.AI: Connect Claude Code / Codex…** installs Draw.AI's agent plugin (skills and a stdio bridge to the `drawio_*` tools) into Claude Code and Codex after showing the commands it will run; **Disconnect** removes it. The bridge runs on VS Code's own runtime and finds the right VS Code window by itself, so no token is copied and every window can serve
- Skills for building, reviewing and code-linking diagrams, shared by the agent plugin and Copilot (`chatSkills`)
- `file` argument on every diagram tool: agents can work on any diagram in the workspace; it opens beside your work without taking focus. New tools `drawio_list_diagrams`, `drawio_search_diagrams` and `drawio_create`
- `drawio-ai.mcp.discovery`: each window running the MCP server records how to reach it in a user-only file (`~/.drawio-ai/instances/`)
- `drawio_pages` tool: the AI lists the diagram's pages (id, name, position, cell count, which one is shown) and adds, renames, duplicates (any page, not only the one shown), moves, deletes and switches them with draw.io's own page changes, one undo step each. In review mode the changes stay pending: rejecting removes the pages the AI added (unless you have drawn on them) and undoes its renames and moves. Deleting a page that has content the AI did not just add asks you first
- `page` argument on `drawio_get_diagram`, `drawio_find_cells` and `drawio_lint`: read, search or lint another page by id or name without leaving the page shown
- Layer operations in `drawio_apply_operations`: `addLayer`, `renameLayer`, `setLayerVisible`, `setLayerLocked` and `moveToLayer`; `drawio_get_diagram` reports whether each layer is visible and locked. Layer changes are reviewed like cell changes

### Changed

- Pending AI changes stay pending when you or the AI switch pages: each page keeps its own, the review bar counts those on other pages, and Accept/Reject all (bar, chat panel, `@drawio` buttons, commands) cover every page. Before, switching pages kept them without asking
- Reverting a shape or container the AI added also restores the existing shapes the AI had moved into it, instead of removing them with it

- When another VS Code window already uses the MCP port, the server takes a free port instead of failing
- The busy status in the diagram names the agent that is editing (Claude Code, Codex, …)

## [0.1.0]

First release of Draw.AI, based on hediet/vscode-drawio 1.17.0.

### Added

- Draw.AI: chat with AI to edit the open diagram live (chat panel, `@drawio` in Copilot Chat, `drawio_*` language model tools), scoped to the selection or a lasso
- Review before apply: AI edits are held as pending changes (green/amber/red) that you keep or revert, all at once or per shape (`drawio-ai.reviewChanges`)
- Markup mode (`Alt+M`): arrows, strike-throughs and pinned notes on the canvas, sent to the AI as one request
- Sketch/screenshot → diagram: paste, drop or attach images in the chat panel, `@drawio /sketch`, or **Convert image to diagram** on an image in the diagram
- Code → diagram: module dependencies, class diagrams, database ERDs (SQL, Prisma) and infrastructure (Terraform, docker-compose, Kubernetes), with shapes code-linked to their source
- Diagram review/lint (`Draw.AI: Review Diagram (Lint)`, `@drawio /review`, `drawio_lint`) with AI fixes as pending changes
- Repository design templates (`.drawio-ai/templates/`) built from example diagrams, shape libraries, style guides (Markdown, Word, PDF) and images; the AI follows them and lint flags violations (`drawio-ai.template`)
- Chat panel conversations are saved per diagram and restored after a restart (`drawio-ai.persistChat`)
- Live code links: linked shapes are badged when their code moves, changes or disappears, with one-click fixes, `Draw.AI: Check Code Links` and the `drawio_code_links` tool (`drawio-ai.checkCodeLinks`)
- Local MCP server so Claude Code, Cursor and other agents can edit the open diagram (`Draw.AI: Set Up MCP Server for External Agents…`, `drawio-ai.mcp.enabled`)

### Fixed

- The custom draw.io plugins are bundled as ASCII so their UI glyphs render correctly regardless of how the webview decodes the script

## Upstream history (hediet/vscode-drawio)

The entries below are from the original Draw.io Integration extension; setting names there use the `hediet.vscode-drawio.` prefix.

## [1.17.0]

### Added

- `hediet.vscode-drawio.svgAppearance` sets the colors of `.drawio.svg` files and SVG exports: `light` (the default), `auto` (adapts to the color scheme of the page that shows the SVG) or `dark`. Files saved in a dark editor were adaptive SVGs and are light again unless the setting is `auto` [#217](https://github.com/hediet/vscode-drawio/issues/217)

### Changed

- Updated Draw.io to v32.3.0

## [1.16.0]

### Added

- PlantUML code blocks (```` ```plantuml ```` and ```` ```puml ````) get a `Convert to draw.io` CodeLens and a `Convert PlantUML to Draw.io` command, which turn them into editable Draw.io diagrams like Mermaid blocks

### Changed

- Updated Draw.io to v32.0.1

### Fixed

- Saving a `drawio` code block removed the blank line between the block and the next paragraph
- `Convert Mermaid to Draw.io` from the command palette always reported that no mermaid code block was found. It now converts the block at the cursor
- A failed Mermaid conversion left an empty diagram that an edit would autosave over the Mermaid source. The source block is now restored and the reason is shown
- `Export To...` as .png always exported the first page of a diagram with several pages. It now exports the page that is visible in the editor, like the .svg export [#522](https://github.com/hediet/vscode-drawio/issues/522)

## [1.15.0]

### Fixed

- Diagram background colors were ignored in the inline editor, its full screen viewer, the Diagram Preview panel and the Markdown code block editor, so a white background with Adaptive Colors set to None showed the dark editor background in dark themes [#536](https://github.com/hediet/vscode-drawio/issues/536)

## [1.14.0]

### Changed

- The inline editor toolbar tells the viewer and the full editor apart: a present icon opens the read-only viewer and the expand icon opens the full editor. The Edit label is gone since the inline diagram itself is editable
- The mouse wheel zooms in the full screen viewer
- The viewer's fit button toggles between fit and actual size (1:1) and shows which one comes next

## [1.13.0]

### Changed

- Clearer inline editor toolbar icons: fit, actual size (1:1), full screen view and a labeled Edit button, and the toolbar tooltips now show

## [1.12.0]

### Changed

- Updated Draw.io to v31.5.3

### Fixed

- `Convert to draw.io`, `Edit Diagram` and the Draw.io Inline Editor for `.drawio` files were stuck on "Loading draw.io editor..." [#534](https://github.com/hediet/vscode-drawio/issues/534)
- An uncaught `Unexpected end of JSON input` error was logged every time a diagram was opened

## [1.11.0]

### Changed

- Updated Draw.io to v31.5.2

### Fixed

- `Properties`, `Import...`, `Export...` and `Convert...` were missing from the File menu of the default Kennedy theme, so the export zoom could not be set and PNG exports were limited to 100% [#532](https://github.com/hediet/vscode-drawio/issues/532)
- `Save` was listed twice in the File menu of the simple, sketch and min themes

## [1.10.0]

### Added

- Inline Draw.io editors for ```` ```drawio ```` fenced code blocks in VS Code's experimental Markdown editor (Insiders only), via the `markdown.codeBlockEditorProviders` contribution [#521](https://github.com/hediet/vscode-drawio/issues/521)
- Inline diagram editing in Markdown files: `drawio` code blocks and linked `.drawio.svg`/`.drawio.png` images get CodeLens actions to edit, preview and lock them, and render in the built-in Markdown preview
- `Convert Mermaid to Draw.io` command, which turns a Mermaid block into an editable Draw.io diagram
- New themes: `auto`, `simple` and `sketch`
- New settings `showTooltipIcons`, `showLinkIcons` and `showConnectHandle`, replacing the tooltips example plugin
- README section on using `.drawio` files with AI assistants

### Changed

- Updated Draw.io to v31.4.5

### Fixed

- Autosave in the standalone diagram editor
- `extensions.min.js` was loaded twice
- Saving linked diagrams in the full-page inline editor
- Save shortcuts in the inline editor: `Ctrl+S` saves and `Ctrl+Shift+S` opens Save As

## [1.9.0]

### Fixed

- Reverts change to automatically follow VS Code dark/light theme [#457](https://github.com/hediet/vscode-drawio/issues/457)


## [1.8.0]

### Fixed

- v1.7.0 breaks themes [#456](https://github.com/hediet/vscode-drawio/issues/456)

## [1.7.0]

### Changed

-   Updates Draw.io to 26.0.2
-   Removes donation dialog
-   Do not let draw.io handle cmd+p/cmd+shift+p keyboard shortcuts on Mac

### Added

-   Introduces setting `hediet.vscode-drawio.resizeImages` (fixes [#360](https://github.com/hediet/vscode-drawio/issues/360))

### Fixed

-   Maths not rendered when exporting diagram (address [#180](https://github.com/hediet/vscode-drawio/issues/180))
-   Shapes not loading (BPMN + general) (fixes [#354](https://github.com/hediet/vscode-drawio/issues/354))

## [1.6.5] - 2022-03-16

### Added

-   Two commands to allow code linking to work with hierarchical document symbols (addresses [#167](https://github.com/hediet/vscode-drawio/issues/167), [291](https://github.com/hediet/vscode-drawio/issues/291))
    -   `linkSymbolWithSelectedNode` to link by symbol path and document URI
    -   `linkWsSymbolWithSelectedNode` to link solely by symbol path
-   Add support for settings:
    -   `zoomFactor` to control trackpad and mouse wheel sensitivity (fixes [#301](https://github.com/hediet/vscode-drawio/issues/301))
    -   `globalVars` to bypass arbitrary custom plugin configuration to `Editor.globalVars` (addresses [#298](https://github.com/hediet/vscode-drawio/issues/298))

## [1.6.4] - 2021-12-21

### Changed

-   Updates Draw.io to 16.0.0

## [1.6.3]

### Changed

-   Add support for settings:
    -   `style`
    -   `defaultVertexStyle`
    -   `defaultEdgeStyle`
    -   `colorNames`
-   `defaultColorSchemes` setting can now have a title attribute
-   Updates Draw.io to 14.9.9
-   Migrates to memento for draw.io local-storage

## [1.6.2]

### Fixed

-   Removes redundant web extension kind definition.

## [1.6.1]

### Fixed

-   Files can be linked again.

## [1.6.0] - 2021-07-11

### Changed

-   Updates Draw.io to 14.8.0
-   Code Link Match filter includes characters `<`, `>` and `,` to support generic class names (fixes [#240](https://github.com/hediet/vscode-drawio/issues/240)).

### Fixed

-   When Draw.io applies an external change to the document, it no longer emits another change (fixes [#215](https://github.com/hediet/vscode-drawio/issues/215)).
-   Emits proper line breaks instead of &#xa; (fixes [#209](https://github.com/hediet/vscode-drawio/issues/209)).
-   When execution of a command throws, a more detailed error message is shown (fixes [#239](https://github.com/hediet/vscode-drawio/issues/239)).

### Added

-   Uses full `zh-tw` language code (instead of just `zh`) if VS Code reports this language.
-   Makes the extension ui, workspace and web ready.

## [1.5.0] - 2021-05-29

### Changed

-   Updates Draw.io to 14.7.3.

### Added

-   Add support for untrusted workspaces.
-   Adds support for sketch theme.

## [1.4.0] - 2021-02-14

### Changed

-   Removes metadata from xml. This includes an etag, last modified date and other information.

### Added

-   SVG link targets are configurable now (see [#204](https://github.com/hediet/vscode-drawio/issues/204)).
-   Option to disable SVG 1.1 warning

### Fixed

-   When changing properties in the properties dialog and saving the diagram after applying the change, the diagram was saved as compressed xml (if it was opened as xml). With this fix it is always saved as uncompressed xml.

## [1.3.0] - 2021-01-17

### Changed

-   Updates drawio to 14.2.4.
-   Implements _Properties_ dialog to configure scale and border for SVG and PNG exports.

## [1.2.0] - 2020-11-19

### Changed

-   Updates drawio to 13.10.0.

## [1.1.0] - 2020-11-08

### Added

-   A context menu item has been added to the explorer view to link nodes to arbitrary files (see [#169](https://github.com/hediet/vscode-drawio/issues/169)).

### Fixed

-   `shift+f3` (find previous) is uncovered when the find-widget is visible (see [#174](https://github.com/hediet/vscode-drawio/pull/174), by [@fbehrens](https://github.com/fbehrens)).
-   Fixes that code link changes didn't trigger a document change.

## [1.0.3] - 2020-10-15

### Added

-   Add "Preset Colors" and "Custom Color Schemes" settings (see [#145](https://github.com/hediet/vscode-drawio/issues/145), by [@AvroraPolnareff](https://github.com/AvroraPolnareff)).
-   Add "New Draw.io Diagram" to the command palette (see [#145](https://github.com/hediet/vscode-drawio/issues/145)).

## [1.0.2] - 2020-10-12

### Fixed

-   Fix webview error when data directory is symlink (see [#152](https://github.com/hediet/vscode-drawio/pull/152), by [@jingyu9575](https://github.com/jingyu9575)).

## [1.0.1] - 2020-10-07

### Fixed

-   Fixes bug that leads to too many sponsorship dialogs.
-   Disables Alt+Shift+S and Ctrl+Shift+S, as everything save-related is handled by VS Code (see [#144](https://github.com/hediet/vscode-drawio/issues/144)).

## [1.0.0] - 2020-10-04

### Added

-   Enhanced Liveshare support: Cursors and selections of other participants are now shown.
-   Code Links can now refer to arbitrary code spans, not only to symbols.
-   Adds export/convert/save entries to the drawio menu.
-   Supports custom drawio plugins.
-   Other VS Code extensions can provide custom drawio plugins.
-   Adds a status bar item to quickly change the current drawio theme.
-   Adds drawio-language-mode (see [#130](https://github.com/hediet/vscode-drawio/issues/130)).
-   Users of the Insiders Build are asked for feedback after some activity time.
-   Users of the Stable Build are asked for sponsorship after some activity time.

### Changed

-   Updates drawio to 13.6.5.
-   Code Link looks for `#symbol` references in the entire label, not just in the beginning.
-   Hides the option to convert a drawio file format to itself.
-   Changes Category to "Visualization".

### Fixed

-   Fixes loss of data when changing theme in binary drawio editor with unsaved changes.
-   Fixes export/convert output to wrong directory when filepath contains '.' (see [#117](https://github.com/hediet/vscode-drawio/pull/117), by [@fatalc](https://github.com/fatalc)).
-   Fixes color problem when using light drawio theme in dark vscode theme (see [#129](https://github.com/hediet/vscode-drawio/issues/129)).

## [0.7.2] - 2020-06-28

### Added

-   Symbol Code Link Feature
-   "Draw.io: Change Theme" Command
-   Experimental Manual Code Link Feature (disabled by default)
-   Experimental Command "Edit Diagram as Text" (disabled by default)

### Changed

-   Uses `https://embed.diagrams.net/` as default URL when using the online mode.

## [0.7.1] - 2020-06-13

### Fixed

-   Fixes base URL. Resolves [#53](https://github.com/hediet/vscode-drawio/issues/53) and [#74](https://github.com/hediet/vscode-drawio/issues/74). (Implemented by [Speedy37](https://github.com/Speedy37))

## [0.7.0] - 2020-06-11

### Added

-   Support for creating and editing \*.drawio.png files!

### Changed

-   Ctrl-P is now forwarded to VS Code (see [#77](https://github.com/hediet/vscode-drawio/issues/77)).

## [0.6.6] - 2020-05-31

### Added

-   Read-only view when diffing diagrams.

### Changed

-   Better xml canonicalization. If only non-significant whitespace has been changed, the diagram should never reload.

### Fixed

-   Prevents Draw.io from marking the diagram as changed if it got reloaded from disk.

## [0.6.1]

-   Adds hediet.vscode-drawio.editor.customFonts to configure custom fonts.
-   Adds hediet.vscode-drawio.editor.customLibraries to configure custom fonts.
-   Encodes hediet.vscode-drawio.local-storage to make editing more difficult (other settings should be used for that).
-   Reloads diagram editor when the config changes.
-   Writes localStorage to the settings file it was read from.

## [0.6.0]

-   Implements a command that lets you export a diagram to svg, png or drawio.

## [0.5.2]

-   Implements a command that lets you convert a diagram to other editabled formats (e.g. drawio.svg).

## [0.5.1]

-   Fixes F1/Ctrl+Tab/Ctrl+Shift+P shortcuts.

## [0.5.0]

-   Reduces the size of the extension significantly.
-   Does not spawn an http server anymore to host Draw.io
-   Uses new Draw.io merge API for better Live-Share experience.

## [0.4.0]

-   Supports Draw.io features that required local storage:
    -   Scratchpad
    -   Languages
    -   Selected Libraries
    -   Layout Settings
-   Uses current VS Code locale settings for Draw.io.
-   Removes export options as they did not work.
-   Fixes bug when using VS Code remote development.
-   Fixes bug that caused empty drawio diagrams to be saved with xml compression.
-   Technical code improvements.

## [0.3.0]

-   Supports editing `*.drawio.svg` files.
-   Introduces `hediet.vscode-drawio.theme` to configure the theme used in the Draw.io editor.
-   Logs the drawio iframe/extension communication.
-   Fixes a memory leak.
-   Fixes a bug that resets the view/undo stack on save.

## [0.2.0]

-   Implements offline mode (enabled by default).
-   Implements config to disable offline mode.
-   Implements config to choose a custom drawio url.

## [0.1.3]

-   Treats `*.dio` files the same as `*.drawio` files.
-   Makes extension compatible with VS Code 1.44.

## [0.1.0]

-   Initial release
