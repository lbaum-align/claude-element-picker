# element-picker — a Claude Code skill

Point at UI instead of describing it.

This skill adds a dev-only **Pick / Edit** switch to your web app. Hover any element — including open panels, menus,
popovers and dropdowns — click it, and a reference reaches Claude Code: sent straight into your next message
through the optional bridge, or copied to your clipboard for pasting. Then say what you want changed:

```
[UI element]
Element: <button class="chip" aria-label="Sort by: Newest"> "Newest"
Component: SortMenu — src/components/SortMenu.tsx:18
Inside: OrdersPanel (src/components/OrdersPanel.tsx:42) › App (src/App.tsx:9)
Path: div.orders-panel > div.toolbar > button.chip
Page: /orders
Size: 83×32 at x=1005, y=101 (window 1496×674)
Styles: font 14px/20px 400 · color … · background … · padding … · radius 8px · display inline-flex
Box: width 83px (min auto, max none) · height 32px (min auto, max none) · box-sizing border-box · flex 0 1 auto · …
Parent: div.toolbar — display flex · direction row · wrap nowrap · gap 8px · justify normal · align center · 3 children · width 420px · …
```

Claude opens the right file, finds the element, and uses the measured size, styles and parent layout as what's
really on screen.

**Edit the design like in Figma — saved to your CSS, no Claude involved.** Switch to **Edit** (bottom-left, or
**Alt+Shift+E**) and click an element. A Figma-style panel opens: size (Fixed / Hug / Fill), auto layout
(direction, the 3×3 alignment grid, gap, space between, padding), opacity, corner radius, fill, stroke and text.
Drag a field's icon to scrub, **↑ / ↓** nudge (**Shift** ×10), **Enter** commits, **Esc** reverts. The page updates
live, and each committed change is written into the CSS rule that sets it — zero tokens. See [Edit mode](#edit-mode).

## Install

**1. Add the skill to Claude Code** — paste this into your terminal:

```bash
git clone https://github.com/lbaum-align/claude-element-picker.git ~/.claude/skills/element-picker
```

**2. Add the picker to a project** — open Claude Code in your project and say:

> add the element picker

Claude detects your stack, copies the picker in, loads it in development only, and checks in a browser that
your app's own clicks still work.

**3. Start a new Claude Code session** if the skill doesn't show up right away (`/skills` lists it).

**4. Optional: send picks without the clipboard.** Run the bridge, a small MCP server with no dependencies:

```bash
claude mcp add --scope user element-picker -- node ~/.claude/skills/element-picker/bridge/server.mjs
```

Then add this hook to `~/.claude/settings.json`, so picks arrive with your next message:

```json
{
  "hooks": {
    "UserPromptSubmit": [
      { "hooks": [{ "type": "command", "command": "node ~/.claude/skills/element-picker/bridge/hook.mjs" }] }
    ]
  }
}
```

Without the hook, Claude can still fetch picks itself: ask "look at what I picked". Claude can also ask you to pick
something and wait for the pick (`wait_for_pick`). Turn sending on in the picker with `installElementPicker({ bridge: true })` (or
`window.ElementPickerOptions = { bridge: true }`). Picks are always copied to the clipboard too.

The bridge listens on `127.0.0.1:47381` and only accepts picks from pages on `localhost`, `127.0.0.1`, `[::1]` or
`*.localhost`. Other websites can't push text into your session. To allow a LAN address, set
`ELEMENT_PICKER_ORIGINS=http://192.168.1.20:5173`. With several Claude sessions open, the next message sent in any of
them receives the pick.

### Update

```bash
git -C ~/.claude/skills/element-picker pull
```

Then copy the picker into your project again (say "update the element picker") so the project's copy matches the
skill — the pull only updates `~/.claude/skills/element-picker`.

**You get told when there is one.** The skill knows its own version (`VERSION`), and asks *its own git remote*
whether that clone is behind — no GitHub API, no account, and nothing about you or your project leaves your
machine. The answer is cached and refreshed in the background, so nothing waits on the network.

- With the hook installed (step 4 above), a new version shows up as one line in your Claude Code session, **once
  per version**: `Element picker: update available (v0.3.0 → v0.4.0) — 6 new commits. Run: git -C … pull`
- Any time, in a terminal: `node ~/.claude/skills/element-picker/scripts/update-check.mjs` (`--now` checks the
  remote right away instead of reading the cache, `--json` prints the raw answer).
- Claude also runs it when you ask it to add or update the picker in a project, and passes the line on.
- Off: `ELEMENT_PICKER_NO_UPDATE_CHECK=1`. Check at most every N hours: `ELEMENT_PICKER_UPDATE_INTERVAL=24`.

If you installed the picker before this existed, this one pull is the last one you have to think of yourself.

### Uninstall

```bash
rm -rf ~/.claude/skills/element-picker
```

…and remove the `element-picker` import from your project.

## Use

| | |
|---|---|
| **[⌖ Pick \| ✎ Edit \| ◇ Components]** switch (bottom-left) | click a segment to turn that mode on (again to turn it off). The first time, a small card explains them. (The **?** button that shows it again with every shortcut is hidden for now: `HELP_ENABLED` in `templates/element-picker.ts`, or the `help: true` option.) |
| **Alt+Shift+X** / **Alt+Shift+E** / **Alt+Shift+C** | toggle Pick / Edit / Components (Components is hidden for now, see below) |
| **Alt+Shift+H** | collapse the widget, the panel and the toasts into one round icon in the bottom-left corner; click it (or Alt+Shift+H) to bring them back. The mode stays on: outlines, Delete, Shift+A, moves and ⌘Z keep working. Remembered across reloads. |
| light / dark theme | follows the system setting, or a theme you picked earlier. (The widget's **☀ / ☾** and collapse buttons are hidden for now: `ICONS_ENABLED` in `templates/element-picker.ts`, the `icons: true` option or `window.__EP_ICONS__ = true` brings them back.) Both look like Framer's properties panel: 12px medium-weight text (nothing in the picker is smaller than 11px), borderless 30px fields with 8px corners on filled wells (#2b2b2b / #f3f3f3), faint dividers, segmented controls with a raised pill, a #111 / #fff panel with 12px corners and one soft shadow. Every text color has WCAG AA contrast (4.5:1); white text sits on a darker tint (#0b6fd6) because Framer's #09f is too light for it. |
| Hover | outlines the element and names it |
| **↑ / ↓** | the parent / back to the child |
| **Click** (Pick) | send the reference to Claude (or copy it) |
| **Shift+click** (Pick) | collect several |
| **Edit on** | the design panel opens right away: *Select an element on the page*, a **Browse components** button and Libraries |
| The panel | steps aside to the other side of the screen when it would cover the selected element. Drag it by its header to put it anywhere (remembered); double-click the header to make it automatic again. |
| **Click** (Edit) | select the element and fill the panel |
| **Drag** a selected element (Edit) | move it: a blue line shows the place between siblings, a blue box the container it goes into. Past 4 px it's a drag, under that a click. Esc cancels. Several selected elements move together. |
| **Alt+↑ / Alt+↓** (**Alt+← / Alt+→** in a row) (Edit) | move the selection before / after its sibling |
| **⌘D / Ctrl+D** (Edit) | duplicate the selection right after itself (the copy is selected; its `id` is not copied) |
| **Shift+click** (Edit) | add an element to the selection, or remove it ("2 selected"; one edit applies to each) |
| **Shift+A** (Edit) | wrap the selected siblings in a new auto-layout frame (one frame: give it auto layout) |
| **Delete / Backspace** (Edit) | remove the selected elements from the page and the `.html` file |
| **⌘Z / Ctrl+Z**, **⌘⇧Z / Ctrl+Shift+Z** (Edit) | undo / redo the last saved change, in the file and the page |
| **Esc** | Pick: stop · Edit: deselect (the panel stays open), then leave Edit mode — open panels in the app stay open |

While picking or editing, the app doesn't react: menus and panels that close on an outside click or Escape stay
open, so you can pick or edit inside them. With both modes off, the app works normally.

## Edit mode

Select an element and change it in the panel. Every change previews live (an inline `!important` style). When you
commit it (Enter, leaving the field, a click on a toggle or the alignment grid, the end of a scrub, closing the color
picker), the **apply server** writes it into your source:

- It finds the CSS rule that supplies the property now (cascade winner: specificity, then source order — `padding`
  and `padding-left`, `gap` and `column-gap`, `border` and `border-color` count as the same property) and rewrites that
  one declaration, keeping your formatting. Shorthands are edited in place (`padding: 6px 10px` → `6px 20px`).
- If no rule sets it yet, it adds it to the element's own class rule (e.g. `.chip`), in the rule's style.
- The panel shows **Saved to index.html:35 ✓**. **Reset** reverts the element in the page *and* puts the file's
  original text back (added declarations are removed).

What it can't write — the panel says **Preview only**, and **Copy for Claude** hands the change over instead
(lines marked *already saved* are done):

- inline `style="…"` attributes, CSS-in-JS (styled-components, Emotion), CSS modules, Sass/Less sources, shadow-DOM styles;
- Tailwind and other utility classes (`p-4`, `gap-2` …) — they're shared, so they're never edited;
- elements styled only by tag selectors, or by rules that live outside the server's root.

It edits plain `.css` files and `<style>` blocks of `.html` files, nothing else. Edits to a shared rule (`.chip`)
apply to every element using it after a reload.

### Multi-select, auto layout, components, Delete, undo

- **Multi-select.** Shift+click adds or removes elements. Each gets an outline and the header says *N selected*. The
  panel shows the values they share (others read *Mixed*), and an edit is saved for each element.
- **Wrap in auto layout** (Shift+A, or the button in Auto layout). The selected elements must share a parent; they
  are wrapped, in order, in `<div class="auto-layout-1">` where the first one was, and a rule
  `.auto-layout-1 { display: flex; flex-direction: row; gap: 8px; align-items: center; }` is added. Direction, gap
  and alignment are guessed from where the elements are now. The new frame is selected, ready to edit.
- **Components.** Elements with the same `data-component` (or framework component) or the same class list are
  instances. The header names the component and the mode — *Instance 2 of 3* or *Main component · 3 instances* (for
  an element inside one: *In Card · …*) — with a Figma-style switch:
  - **Instance** (default) changes only this one. A style edit adds a modifier class in the HTML
    (`class="card card--2"`) and its own rule `.card.card--2 { … }`; Delete and wrap affect only this instance.
  - **Main component** changes every instance. Style edits go to the shared rule (every instance previews it, and
    the elements it styles flash). Delete or Shift+A on something *inside* an instance does the same in every
    instance, matched by its path from the instance (child index, tag and classes at each step), in one write and one
    undo step. If any instance has a different structure, nothing is changed and the panel says which one.
- **Delete / Backspace** removes the selection from the page and from the `.html` file (with its line, when it is
  alone on it).
- **Move** (drag, **Alt+arrows** among siblings, **Alt+Shift+↑** out of the parent) reorders an element
  among its siblings or moves it into another container. Each move is one write (`POST /__element-picker/move`) and one
  undo step; the element keeps its own line and the indentation of where it lands. In *Main component* mode a move
  *inside* an instance happens in every instance (matched by path, like Delete); moving something out of the
  component needs *Instance*. Moving an element into itself is refused. **Duplicate** (⌘D) copies each selected
  element right after itself (`POST /__element-picker/duplicate`), in every instance in *Main component* mode.
- **Undo / redo** (⌘Z / ⌘⇧Z) works on saved edits: styles, wraps, deletes, modifier classes. The apply server keeps
  the last 50 edits per file (`POST /__element-picker/undo`, `{ redo: true }` to redo) in memory, and refuses to
  undo if the file changed since that edit.

Structural edits (wrap, Delete, move, duplicate, a modifier class) need the element in a static `.html` file. The browser sends the
element's path from `<body>` (tags and child indexes), its class and id; the server checks them against the source and
refuses on any mismatch. Elements created by a script (`innerHTML`, `createElement`, templates) and framework
components (React, Vue, Svelte …) are **Preview only** — the change shows in the page and **Copy for Claude** hands it
over. *Main component* style edits still save, because they only edit CSS.

### Libraries: Figma, tokens.json, CSS, web pages

Open **Libraries** at the bottom of the panel, paste a URL and press **Analyze**. The apply server fetches it (not the
browser, so CORS doesn't matter), reads it into colors, text styles, spacing, radius and components, and keeps it in
`<root>/.element-picker/libraries.json`. No Claude tokens are used.

| URL | What is read |
|---|---|
| Figma file (`figma.com/design/:key/…`, `/file/…`, branch links) | REST API: published fill and text styles, components and component sets, and local variables (colors, spacing, radius). Variables need a Figma Enterprise plan; on other plans they're skipped with a note. |
| `tokens.json` | Tokens Studio (`value` / `type`, token sets) and W3C DTCG (`$value` / `$type`), nested groups, `{alias}` references. |
| CSS file | `--custom-properties`, sorted into colors, fonts, font sizes, spacing and radius by name and value. |
| Any web page | Its `<style>` blocks and up to 10 linked stylesheets (same origin first): CSS variables, the most-used colors and fonts. |
| *This page* (built in) | The page's own `:root` variables, read in the browser. |

In the panel: color fields get a **swatch** button (colors grouped by library); a color that matches a library shows
the token's name instead of the hex. Picking one writes `var(--token)` when the page defines that variable, else the
value. **Text style** applies family, size, weight, line height and letter spacing as one saved edit (one ⌘Z). Gap,
padding and radius fields suggest the library's spacing and radius. The header shows the matching Figma component
(by name: component, `data-component` or class). An orange dot marks a color or font that isn't in any library.

**Libraries are hidden for now** too: the Edit panel has no Libraries section (`LIBRARIES_ENABLED` in
`templates/element-picker.ts`, the `libraries: true` option or `window.__EP_LIBRARIES__ = true` turns it on; the
server routes are unchanged).

**Components are hidden for now.** The widget shows Pick | Edit only, and Alt+Shift+C, the Suggested / Browse
row and Load via Claude are off. The server endpoints still work. To turn the UI back on, set
`COMPONENTS_ENABLED = true` in `templates/element-picker.ts` and rebuild. You can also pass the `components: true`
option, or set `window.__EP_COMPONENTS__ = true` before the script.

**Components mode** (the widget's third segment, Alt+Shift+C) opens the components browser: every component of the
attached Figma libraries as a card with its thumbnail, library and variant count, a search and a library filter.
Thumbnails (Figma's `thumbnail_url` for published components, the images API for the rest) are fetched by the apply
server in batches of 40 as soon as a library is attached or refreshed, and cached in `<root>/.element-picker/thumbs/`.
Click a card for its details: a bigger preview, **variants as chips**, and **Apply style to selection**, **Link to
selection**, **Place after selection**, **Copy for Claude** and **Open in Figma** (the node on figma.com). Page clicks
still select elements (as in Edit), so you can apply or link without switching modes.

**Placing a component:** drag a card onto the page (a blue line or box shows where it lands). The apply server reads
the component's node from Figma and writes real markup into your static `.html` file — `<div>`s for frames, `<span>`s
with the text of text layers, each with a class `fig-<component>-<layer>` — and adds those classes' rules (fills,
strokes, radius, auto layout, shadows, type, fixed sizes) to the page's `<style>` block. One write, one ⌘Z. Placing the
same component again reuses its classes. Pages that aren't static `.html`, and containers made by a script, are
refused with *static .html only*. Endpoints: `POST /__element-picker/library/component-html {id, nodeId}` and
`POST /__element-picker/insert {file, parent, index, node, rules}` (tags `div`, `span`, `p`, `h1`–`h6` only, `fig-…`
classes only, text escaped).

In **Edit**, the panel keeps only a **Suggested** strip (up to 3) and a **Browse** button: components whose
name fits the element's tag and role (`<button>` → *Button*), its classes (`.btn` → *Button*), and the components
it sits in (a heading inside a card → *Card*). Component sets get a **variant** menu (`Size=Large, State=Hover`). Per
component:

- **Link** keeps *this element ↔ this component* in `<root>/.element-picker/component-map.json` (key: the component
  root's `data-component`, or its tag and classes, plus the element's own tag and classes inside it). The header then
  shows *Figma: Button / Large*.
- **Apply** reads the component's node from Figma and saves its styling to the element in one edit (one ⌘Z), through
  the same path as the panel (so *Instance* / *Main component* applies): fills → `background-color`, strokes →
  `border`, corner radius → `border-radius`, auto layout → `display: flex`, direction, `gap`, padding and alignment,
  drop / inner shadows → `box-shadow`, and its first text layer → font, size, weight, line height, letter spacing and
  color. For a component set it uses the chosen variant, else the first one. No Claude tokens are used.
- **Copy for Claude** copies the component's name, file key, node id and Figma link, with the element's reference, so
  Claude can rebuild the element from the component (Figma MCP `get_design_context`).

**Figma token:** the first Figma URL asks for a personal access token (Figma → Settings → Security, file read access).
It's saved on your computer in `~/.claude/element-picker/figma-token` (mode 0600), or set `FIGMA_TOKEN`. It's only
sent to the Figma API — never stored with the libraries, echoed to the page or logged.

**No token? Load via Claude.** If Claude Code has the Figma MCP connector, the Components panel shows **Load via
Claude** while no token is set. It copies a prompt; paste it to Claude. Claude reads your Figma library with its
connector and sends it to `POST /__element-picker/library/import` (shape in SKILL.md, "Import via MCP"). Those
libraries are marked *via Claude*. A library with the same name is updated in place; a components-only import keeps
its colors and text styles. Thumbnails, Apply and Place still need a token (they call the Figma API).

**Safety:** only `http(s)` URLs; 5 MB and 10 s per response; requests to private and link-local addresses (10/8,
172.16/12, 192.168/16, 169.254/16, fc00::/7 …) are refused, also after DNS and redirects — `localhost` is allowed.
Only localhost pages may call it (same origin policy as saving). Endpoints: `GET /__element-picker/libraries`
(libraries and links), `POST /__element-picker/library/analyze {url}`, `…/refresh {id}`, `…/remove {id}`,
`…/figma-token {token}`, `…/import {library}`, `…/thumbs {id, nodes}`, `…/component-css {id, nodeId}`, `…/link {target, id, nodeId}`,
`…/unlink {target}`, and `GET …/library/thumb?lib=&node=` (cached thumbnails only; a GET never calls Figma). Thumbnail
downloads never carry the Figma token, must be PNGs and at most 3 MB.

**Where the apply server runs:**

- The demo mounts it itself (`npm run demo`). Your own Node server can too: import `createApplyHandler` from
  `bridge/apply.mjs` (no dependencies; copy it together with `bridge/libraries.mjs`, or import it by absolute path), create
  `const apply = createApplyHandler({ root: '.' })` and call `if (apply(req, res)) return;` first in the handler.
- **Vite, webpack, Next.js or any other dev server**: run it next to the dev server, from the project root:

  ```bash
  node ~/.claude/skills/element-picker/bridge/apply.mjs --root .
  ```

  It listens on `127.0.0.1:47382`; the picker finds it by itself (same origin first, then that port). With Vite,
  CSS imported from JS (`import './App.css'`) is saved too, and HMR shows it.
- Only pages on `localhost`, `127.0.0.1`, `[::1]` or `*.localhost` may call it (others: `ELEMENT_PICKER_ORIGINS`), it
  requires JSON (so a website can't post a form to it), and it never touches files outside `--root`.
- Turn saving off with `installElementPicker({ apply: false })`, or point it elsewhere with `apply: 'http://…'`.

## Works with

| Stack | Source file in the reference |
|---|---|
| React, Next.js, Remix, Gatsby, Preact | ✓ component + file (React 16–19) |
| Vue, Nuxt | ✓ component + `.vue` file |
| Svelte, SvelteKit | ✓ component + file:line |
| Angular, Lit, Stencil, web components | ✓ via a generated tag → file map |
| Astro | ✓ for framework islands |
| Node/Express (EJS, Pug, Handlebars), Django, Flask, Rails, Laravel, PHP | ✓ when templates carry `data-source="views/x.ejs"` |
| Plain HTML, static sites | DOM path, size and styles |

Every page also gets the DOM path, page URL, size and computed styles. Not supported: React Native and other
non-DOM UIs. The picker is only loaded in development builds.

## What's inside

```
SKILL.md                         instructions Claude follows (install per stack, how to read a reference)
VERSION                          this skill's version, compared against the remote by the update check
scripts/update-check.mjs         "is a newer element-picker available?", cached, git-only, no telemetry
templates/element-picker.ts      the picker (TypeScript source)
templates/element-picker.js      same, plain ES module
templates/element-picker.iife.js drop-in <script> for server-rendered pages and plain HTML
templates/gen-component-map.mjs  tag → file map for Angular, Lit, Stencil, web components
bridge/server.mjs                optional MCP server: receives picks from the browser
bridge/hook.mjs                  optional prompt hook: adds waiting picks to your next message
bridge/apply.mjs                 optional apply server: writes Edit-mode changes into .css / .html source
scripts/build.mjs, test/         `npm run build` rebuilds the JS from the .ts; `npm test` runs the browser test
demo/                            `npm run demo` (http://localhost:5180): a small store page at `/`, and a full
                                 marketing page for the fictional "Loomwork" at `/loomwork.html` — menus, cards,
                                 a dark band and a deep footer to pick and edit. Both link to each other.
```

To share it with a teammate, send them this page — the install is the one `git clone` line above.
