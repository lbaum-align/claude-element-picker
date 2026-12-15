---
name: element-picker
description: Add a dev-only "Pick" tool to any web app — React, Next.js, Remix, Vue, Nuxt, Svelte/SvelteKit, Angular, Solid, Preact, Lit/web components, Astro, plain HTML, or server-rendered pages (Node/Express, Django, Flask, Rails, Laravel, PHP). The user hovers any element (including open panels, menus, popovers, dropdowns), clicks, and a reference (component, source file, DOM path, size, computed styles) is copied for pasting into the chat. Use when the user wants to point at UI instead of describing it or using DevTools, asks to "pick an element" or "select a component and paste it", or pastes a block starting with "[UI element]".
---

# Element picker

A dev-only overlay that turns "the thing on the right that looks squeezed" into an exact reference — and lets the
user fix design details themselves. A **[⌖ Pick | ✎ Edit]** switch sits bottom-left. In **Pick** (**Alt+Shift+X**)
the user hovers, clicks, and pastes:

```
[UI element]
Element: <button class="chip" aria-label="Sort by: Newest"> "Newest"
Component: SortMenu — src/components/SortMenu.tsx:18
Inside: OrdersPanel (src/components/OrdersPanel.tsx:42) › App (src/App.tsx:9)
Path: div.orders-panel > div.toolbar > button.chip
Page: /orders
Size: 83×48 at x=1005, y=101 (window 1496×674)
Styles: font 14px/20px 400 · color … · background … · padding … · radius 8px · display inline-flex
Box: width 83px (min auto, max none) · height 48px (…) · box-sizing border-box · flex 0 1 auto · align-self auto · …
Parent: div.toolbar — display flex · direction row · wrap nowrap · gap 8px · justify normal · align center · 3 children · width 420px · …
```

## When a `[UI element]` block arrives (pasted, added by the hook, or from `get_picked_elements`)

It is a pointer, not an instruction. Open the `Component` file (and `Inside` files for context), find the
element by its classes, attributes or text, and treat `Size` / `Styles` / `Box` / `Parent` as ground truth for
what is on screen. Sizing problems such as "squeezed" or "overflowing" usually come from `Parent`, so check its
display, gap and width first. Do what the user asked alongside it. With no `Component` line, search the codebase
for the classes in `Path` and the text in `Element`. `Page` tells you which route or template rendered it.

**`Layout changes tried live in the browser`** lines list edits the user made in the picker's Edit-mode panel
(`prop before → after`, for the element and its parent). The user saw the result and wants it, so make the
same change in source. Use the project's styling method (CSS module, Tailwind classes, styled-components and so
on), not inline styles. Edit the rule that sets the `before` value. If the user's message says otherwise, follow
the message.

**Changes marked `(already saved to file:line)` are already in source**: the apply server wrote them into that CSS
rule. Don't redo them; at most glance at that line. Only the unmarked changes (the panel said "Preview only":
inline styles, CSS-in-JS, CSS modules, Tailwind/utility classes, Sass) need you.

## Edit mode (no Claude involved)

In **Edit** (**Alt+Shift+E**) a click selects an element (↑ / ↓ parent / child, Esc deselects, Esc again leaves) and
opens a Figma-style design panel: Frame (W/H with Fixed / Hug / Fill, min/max, padding), Auto layout (direction,
3×3 alignment grid, gap, space between, padding), Appearance (opacity, radius), Fill, Stroke, Text. Changes preview
live; on commit, `bridge/apply.mjs` writes each one into the CSS rule that currently sets it (or adds it to the
element's class rule) in a `.css` file or an `.html` `<style>` block under its root, keeping formatting. Reset puts
the original text back. Nothing reaches Claude unless the user presses **Copy for Claude**.

Also in Edit: **Shift+click** multi-selects (one edit applies to each); **Shift+A** wraps the selected siblings in
`<div class="auto-layout-N">` plus a flex rule (direction and gap guessed from positions); **Delete / Backspace** removes
the selection from the page and the `.html` file; **⌘Z / ⌘⇧Z** undo / redo saved edits in file and page (server keeps
50 per file in memory, `POST /__element-picker/undo`). Components (same `data-component` or class list) get a switch:
**Instance** (default: a style edit adds a `base--N` modifier class and a `.base.base--N` rule; Delete / wrap affect this
instance) or **Main component** (shared rule; Delete / wrap inside an instance apply to every instance by relative path,
one write, refused if any instance differs). **Moving**: drag a selected element (blue line between siblings, blue box
for a container; 4 px threshold, Esc cancels), **Alt+arrows** (siblings), **Alt+Shift+↑** (out of the parent) —
`POST /__element-picker/move`, one write and one undo step; in Main component mode a move inside an instance happens
in every instance, and moving out of the component needs Instance. **⌘D** duplicates right after itself without the id
(`POST /__element-picker/duplicate`). Structural edits only touch static `.html` files and are refused when the
element's path, tag or class don't match the source; script-generated and framework elements are Preview only.
Edit opens the panel at once (empty state: hint, Browse components, Libraries); Esc deselects and keeps it open. The
panel steps aside when it would cover the selection; drag its header to place it (remembered), double-click to reset.
The widget is **Pick | Edit** (Alt+Shift+X / E), a light / dark theme toggle and a collapse button
(**Alt+Shift+H**): widget, panel and toasts shrink to one icon (the mode stays on); both remembered. The look is
Framer's properties panel: 12px / 500 body text (11px floor for labels and chips), borderless 30px wells with 8px radius, faint dividers, raised-pill segmented
controls, #111 / #fff panel with 12px radius and one shadow, AA contrast (white text on #0b6fd6, not #09f). The widget's theme and collapse
buttons are hidden for now (`ICONS_ENABLED = false`; `icons: true` or `window.__EP_ICONS__ = true`) — the theme follows
the system and **Alt+Shift+H** still collapses. The
Libraries section is hidden for now (`LIBRARIES_ENABLED = false`; `libraries: true` or `window.__EP_LIBRARIES__ = true`).
A first-run card explains Pick and Edit once. The **?** button (card + every shortcut) is hidden for now:
`HELP_ENABLED = false`; the `help: true` option or `window.__EP_HELP__ = true` turns it on.

**Libraries** (panel section): paste a Figma file, tokens.json (Tokens Studio / DTCG), CSS file or web page URL; the
apply server (`bridge/libraries.mjs`) analyzes it into colors, text styles, spacing, radius and components, stored in
`<root>/.element-picker/libraries.json`. The panel then offers swatches (writing `var(--token)` when the page defines
it), text styles (one saved edit), spacing / radius suggestions, the matching Figma component in the header, and an
off-library dot. **Components UI is hidden for now** (`COMPONENTS_ENABLED = false` in `element-picker.ts`; the
`components: true` option or `window.__EP_COMPONENTS__ = true` turns it on; endpoints unchanged). **Components mode** is a browser of every attached Figma component (cards, thumbnails fetched in
batches, search, library filter, detail with variant chips, Apply / Link / Place after selection / Copy for Claude /
Open in Figma). Dragging a card onto a static `.html` page writes markup with `fig-<component>-<layer>` classes and
their rules (`POST /__element-picker/insert`, one undo); other pages are refused (static .html only). The Edit panel
keeps a **Suggested** strip (max 3, by tag / role / classes / enclosing components) with thumbnails (cached in
`.element-picker/thumbs/`) and variant menus. **Link** saves element ↔ component in `.element-picker/component-map.json` (header: *Figma:
Button / Large*); **Apply** maps the component's node (fills, strokes, radius, auto layout, shadows, first text) to CSS
and saves it as one edit; **Copy for Claude** gives file key, node id and the element reference — use the Figma MCP
(`get_design_context`) with them. Figma needs a personal access token: env `FIGMA_TOKEN` or the panel saves it to
`~/.claude/element-picker/figma-token` (0600); never echo or log it. Private / link-local URLs are refused.

### Import via MCP (Figma library without a token)

When the user pastes the "Load via Claude" prompt (or asks to load a Figma library into the picker), read the file
with the Figma MCP connector (`get_metadata` / `search_design_system` / `get_variable_defs`; ask which file if unknown)
and POST it. No Figma token is needed.

`POST http://localhost:<port>/__element-picker/library/import`, headers `Origin: http://localhost:<port>` and
`content-type: application/json`, body `{ "library": { … } }`, max 2 MB. Answer: `{ "ok": true, "library": {…} }`,
or `{ "ok": false, "reason": "…" }` (HTTP 200) when the shape is wrong.

```json
{
  "library": {
    "name": "Acme UI",
    "source": "claude-mcp",
    "url": "https://www.figma.com/design/AbC123/Acme-UI",
    "colors": [{ "name": "Brand/Primary", "value": "#3b5bdb", "cssVar": "--brand-primary" }],
    "text": [{ "name": "Body/M", "fontFamily": "Inter", "fontSize": "16px", "fontWeight": "400", "lineHeight": "24px" }],
    "spacing": [{ "name": "space-4", "value": "16px" }],
    "radius": [{ "name": "radius-m", "value": "8px" }],
    "components": [
      { "name": "Button", "nodeId": "12:34", "description": "Primary action",
        "variants": [{ "name": "Size=Large", "nodeId": "12:35" }] }
    ],
    "notes": ["Read with the Figma MCP connector"]
  }
}
```

Rules: only these keys (plus optional `fileKey`; it is taken from a Figma `url` otherwise); every value is a short
plain string (no `<>{};`); `value` in colors must be a CSS color; sizes are `16px` / `1rem` / `50%`; `nodeId` like
`12:34`. Caps: components ≤ 1000, colors ≤ 200, text ≤ 200, spacing / radius ≤ 200, variants ≤ 200 per component.
Unknown keys reject the whole import. `name` is required, plus at least one of components / colors / text / spacing /
radius. `source` defaults to `claude-mcp` (the panel shows *via Claude*). Same `name` = update that library and keep
its id; only the lists sent are replaced, so a components-only import keeps its colors and text styles. Example:

```bash
curl -s http://localhost:5180/__element-picker/library/import \
  -H 'Origin: http://localhost:5180' -H 'content-type: application/json' \
  -d '{"library":{"name":"Acme UI","url":"https://www.figma.com/design/AbC123/Acme-UI","components":[{"name":"Button","nodeId":"12:34"}]}}'
```

The panel reloads its libraries when the browser window regains focus. With a `url` / `fileKey`, a token later adds
thumbnails, Apply and Place for these components.

If the user mentions something they picked and no block arrived, call the `get_picked_elements` tool
(element-picker MCP server). To have the user point at something, ask them to pick it and call `wait_for_pick`.

## Files in this skill (`templates/`)

| File | Use |
|---|---|
| `element-picker.ts` | Source (TypeScript). Exports `installElementPicker(options)`. |
| `element-picker.js` | Same, as a plain ES module — for JS projects without TypeScript. |
| `element-picker.iife.js` | Drop-in `<script>`: installs itself; options via `window.ElementPickerOptions`. For server-rendered pages and plain HTML. |
| `gen-component-map.mjs` | Tag → file map for Angular, Lit, Stencil and plain web components (their DOM has no source info). |

| `../bridge/server.mjs` | Optional MCP server: receives picks over HTTP (127.0.0.1:47381, localhost pages only) and serves `get_picked_elements` / `wait_for_pick`. |
| `../bridge/hook.mjs` | Optional `UserPromptSubmit` hook: adds waiting picks to the user's next message. |
| `../bridge/apply.mjs` | Optional apply server for Edit mode: `node …/bridge/apply.mjs --root .` (127.0.0.1:47382, localhost pages only, `.css`/`.html` under root only), or `createApplyHandler({ root })` mounted in a Node server. Also serves the panel's design libraries from `bridge/libraries.mjs` (keep both files together). |

Options: `{ componentFiles, libraryPrefixes: ['mat-', 'sl-'], rootPrefix: '/abs/path/to/project', bridge: true | 'http://127.0.0.1:47381', apply: false | 'http://…/__element-picker/apply' }`.
By default picks are only copied to the clipboard. `bridge` also sends them to the bridge. `apply` defaults to
same-origin `/__element-picker/apply`, then `http://127.0.0.1:47382/__element-picker/apply`; `false` = preview only.

## Installing it in a project

1. **Check first**: search for `installElementPicker` / `element-picker`. If present, only fix what step 4 or 5 finds.
   Also run `node ~/.claude/skills/element-picker/scripts/update-check.mjs` and pass its line on to the user if it
   reports an update (see [Updates](#updates)); install the copy you have either way.
2. **Identify the stack** from `package.json` / framework files, and pick the row below. Copy the file named in
   the row into the project (e.g. `src/dev/`), and load it **in development only**, after the app has mounted:

| Stack | How to load it (dev only) | Source files reported from |
|---|---|---|
| Vite + React / Preact / Solid / Vue / Svelte / Lit | entry `main.*`: `if (import.meta.env.DEV) import('./dev/element-picker').then((m) => m.installElementPicker());` | React: fiber · Vue: instance · Svelte: meta · Lit: map |
| Create React App / webpack | `index.*`: `if (process.env.NODE_ENV === 'development') import('./dev/element-picker').then((m) => m.installElementPicker());` | React fiber |
| Next.js (App Router) | a `'use client'` component calling it in `useEffect`, rendered in `app/layout.tsx` only when `process.env.NODE_ENV === 'development'` | React fiber (webpack/turbopack paths are cleaned) |
| Next.js (Pages Router) | same `useEffect` in `pages/_app.tsx` | React fiber |
| Remix / React Router 7 / Gatsby | `useEffect` in `root.tsx` / `gatsby-browser.js` (`onClientEntry`) behind a dev check | React fiber |
| Nuxt 3 | `plugins/element-picker.client.ts`: `export default defineNuxtPlugin(() => { if (import.meta.dev) import('~/dev/element-picker').then((m) => m.installElementPicker()); });` | Vue instance |
| SvelteKit | root `+layout.svelte`: `onMount(() => { if (dev) import('$lib/dev/element-picker').then((m) => m.installElementPicker()); })` (`import { dev } from '$app/environment'`) | Svelte meta |
| Angular | `main.ts`, after `bootstrapApplication(...)` resolves: `if (isDevMode()) import('./app/dev/element-picker').then((m) => m.installElementPicker({ componentFiles: COMPONENT_FILES }));` — plus the map (step 3) | map |
| Lit / Stencil / web components | as Vite above, with `{ componentFiles: COMPONENT_FILES }` from the map (step 3) | map, else class name |
| Astro | in the base layout: `{import.meta.env.DEV && <script src="/element-picker.iife.js" is:inline></script>}` with the IIFE in `public/` (islands still report React/Vue/Svelte owners) | per island |
| Server-rendered: Node/Express (EJS, Pug, Handlebars), Django, Flask/Jinja, Rails (ERB), Laravel (Blade), PHP | serve `element-picker.iife.js` as a static file and include `<script src="/static/element-picker.iife.js"></script>` in the base template **only in development** (`process.env.NODE_ENV !== 'production'`, `{% if debug %}`, `<% if Rails.env.development? %>`, `@env('local')`). Optionally add `data-source="views/orders.ejs"` / `data-component="OrderCard"` to template roots — the picker reports them | `data-source` attributes |
| Plain HTML / static site | `<script src="element-picker.iife.js"></script>` before `</body>` on local copies only | DOM path |
| Electron / Tauri renderer | as the web framework the renderer uses | as that framework |

   Not supported: React Native and other non-DOM UIs (no elements to pick).
   Design-system tags: pass `libraryPrefixes` (e.g. `['mat-', 'sl-', 'md-']`) so they are named as library components.
   Absolute source paths: pass `rootPrefix` (the project's absolute path) to shorten them.

3. **Tag → file map (Angular, Lit, Stencil, web components only)**: copy `gen-component-map.mjs` to `scripts/`,
   add `"prestart"` and `"prebuild"` (or `"predev"`) scripts: `node scripts/gen-component-map.mjs [out]`
   (default `src/app/dev/component-files.ts`; give a `.js` path for JS projects), run it once, and pass the
   exported `COMPONENT_FILES` as `componentFiles`.
4. **Overlays must stay open while picking and editing** — the template already does this; keep it if you adapt the file:
   presses, focus and Escape on the picker's own UI (and every press while picking or editing) are stopped in the
   **capture phase on `window`**, before any app listener, and the click handler returns early when not
   picking. That keeps panels that close on outside click, focus-out or Escape open while the user picks in them.
5. **Verify in a browser before reporting** — the capture-phase listeners can silently eat every click if a
   guard is lost. With picking **off**, a normal button in the app must still work; with an overlay open,
   pressing Pick must leave it open; a pick must copy text that names the component where the stack allows;
   in Edit mode a click must select (not reach the app) and open the panel.
   (Playwright or the user's browser; never skip, and say which you used.)
6. **Report**: how to start it (Pick / Edit switch bottom-left, Alt+Shift+X / Alt+Shift+E), ↑ / ↓ for parent /
   child, Shift+click to collect several, Edit mode to change the design live, Esc to stop — and which "source
   files reported from" column applies to this project, and whether Edit mode saves (step 8).
7. **Offer the bridge** if `claude mcp list` doesn't show `element-picker`. The bridge sends picks without the
   clipboard. It changes the user's global Claude config, so ask before doing it:
   `claude mcp add --scope user element-picker -- node ~/.claude/skills/element-picker/bridge/server.mjs`, plus a
   `UserPromptSubmit` hook in `~/.claude/settings.json` running `node ~/.claude/skills/element-picker/bridge/hook.mjs`.
   The user must start a new session for the MCP server to load. Pages on a LAN address need
   `ELEMENT_PICKER_ORIGINS`, set in the MCP server's env.
8. **Offer the apply server** so Edit mode saves to source. It only edits plain `.css` files and `.html` `<style>`
   blocks under its root, and only localhost pages may call it. For Vite, webpack, Next.js and other dev servers:
   run `node ~/.claude/skills/element-picker/bridge/apply.mjs --root .` from the project root alongside the dev
   server (e.g. an `"dev:apply"` script, or `concurrently`). A project with its own Node dev server can mount
   `createApplyHandler({ root })` from `bridge/apply.mjs` at `/__element-picker/apply` instead (same origin, no extra
   port). With Tailwind, CSS-in-JS or CSS modules most changes stay "Preview only" — say so.

## Updates

The skill's version is in `VERSION`. `scripts/update-check.mjs` answers "is a newer one available?" by asking this
clone's own git remote — no GitHub API, nothing about the user or their project leaves the machine — and caches the
answer so nothing ever waits on the network:

- `node ~/.claude/skills/element-picker/scripts/update-check.mjs` prints one line (`--now` to skip the cache,
  `--json` for the raw answer). Silent-ish when current: "up to date".
- The `UserPromptSubmit` hook adds that line to the user's session **once per new version**, if they installed the
  hook.
- `ELEMENT_PICKER_NO_UPDATE_CHECK=1` turns it off; `ELEMENT_PICKER_UPDATE_INTERVAL` sets the check interval in
  hours (default 24).

When the user says an update is available, the update is `git -C ~/.claude/skills/element-picker pull`. A project
already carrying an older copy of the picker gets the new one by copying `templates/` in again (step 2 of
[Installing it in a project](#installing-it-in-a-project)) — the pull only updates the skill.

When *releasing* a change (you are in the skill repo, pushing to its remote): bump `VERSION` in the same commit,
so the people who already installed it see a version number rather than only a commit count.

## Changing the picker itself

Edit `templates/element-picker.ts`, then run `npm install` (once) and `npm run build` in the skill folder.
Esbuild rebuilds `element-picker.js` and `element-picker.iife.js`. Run `npm test` to type-check, build, and run
the end-to-end test in Chrome (`test/run.mjs`). It covers the app's clicks, overlays staying open, Pick and Edit
modes, the design panel, saving through the apply server (on a temp copy of the fixture), the bridge, the hook
and the MCP tools.

## Sharing it

This skill is a plain folder. To give it to someone else, push `~/.claude/skills/element-picker/` to a git
repository and have them run in their terminal:

```
git clone <repo-url> ~/.claude/skills/element-picker
```

Then, in their project, they ask Claude to "add the element picker".
