# Decisions

Choices made where the specification was silent or left the answer to the
builder. Each says what was chosen and why.

## Marker alphabet and frame (M1)

- **Frame:** `START · version · key bytes · check byte · END`. Every byte is two
  payload characters (one per nibble); the version is one payload character.
- **Start sentinel** U+2063 INVISIBLE SEPARATOR, **end sentinel** U+2064
  INVISIBLE PLUS, **payload** U+FE00..U+FE0F (VARIATION SELECTOR-1..16).
- **Why these:** all are default-ignorable, single UTF-16 code units, not
  whitespace, not joining or bidi controls, and survive JSON, URI, UTF-8,
  Unicode normalisation and HTML text/attribute round trips. Rejected: U+200B
  (a line-break opportunity could split a word), U+2060 (glues across the break
  opportunity after a space), U+200C/D (joining controls), U+200E/F and the
  embedding/isolate marks (bidi), U+FEFF (stripped by `trim()`), U+3164 (has
  width in some fonts). The matrix is `test/codec.survivability.test.ts`.
- **Payload after a base character:** a variation selector attaches to a
  preceding base character. In a frame a payload character only ever follows
  the start sentinel (a Control for grapheme purposes), so no variation
  sequence forms. Because the payload alphabet overlaps the variation
  selectors that genuine emoji text contains, Strip only removes payload
  characters that follow a start sentinel.
- **Density:** two invisible characters per key byte plus four (version, two
  check characters, and one sentinel pair counted separately).
- **Integrity:** CRC-8 (polynomial 0x07) over version and key bytes. Any single
  altered character and any truncation is always rejected; the odd-length rule
  rejects any single deleted character. Arbitrary multi-character damage is
  rejected with probability 255/256, not certainty.
- **Memoisation:** frames are memoised per key in a map capped at 50,000
  entries (cleared when full) so a long-lived server cannot grow it without
  bound.
- **Re-encoding:** encoding a string that already starts with a valid frame
  replaces that frame (same key: returns the string unchanged).
- **Real-browser rendering** of the alphabet (shaping, line breaking) cannot be
  proven in a simulated DOM; those rows of the matrix carry a recorded reason.
  A real-browser run is deferred (TST-10).

## Catalog marking and classification (M2)

- **Key separator:** a segment containing the separator or a backslash is
  escaped with a backslash, so the flat key `a.b` marks as `a\.b` and the
  nested path `a` → `b` marks as `a.b`. `markCatalog` takes an optional
  `separator`; a Developer whose store uses flat dotted keys can pick another
  separator and keep their keys readable.
- **Memoisation** is keyed by Catalog identity and then by separator string, so
  an inline options object cannot defeat it. A Catalog handed to `markCatalog`
  is treated as immutable afterwards.
- **Only plain objects are walked.** Class instances, dates, maps and cycles are
  carried through untouched rather than flattened or looped on.
- **Toggle cookie name** is `tms-edit`, value `1`.
- **Tag guard result** is the English reason text, or `undefined` when the
  draft can be saved. Structured results (MSG-34) are deferred.
- **Shared rule** is the fixed prefix `shared`, case-sensitive.

## Configuration (M3)

- **Entry point name:** `resolveConfig`. Errors are `ConfigError`, whose
  message always reads `<found>. <why>. Fix: <fix>.`.
- **First error wins.** Collecting every problem at once (VAL-26) is deferred.
- **Capabilities in the resolved configuration** are `usage` (when any usage
  endpoint exists) and `conflicts` (always). The request handler adds the
  capabilities only it knows (`meta`).
- **Colours are not defaulted in the served configuration.** Built-in colours
  apply where the configuration is consumed, so the served object is exactly
  what the Developer wrote plus derived endpoints.
- **Open row.** With no Schema, or Fields not statically known, the row type is
  `OpenRow` with `any` values (spelled through `JSON.parse`'s return type to
  avoid a lint suppression). This is what lets an untyped adapter fit every
  configuration.
- **F23 (adapter versus handler type check)** needs the handler, so its
  type-level test lives with the handler milestone.

## Wire shapes, storage seam and adapter (M4)

- **Seam members are properties, not methods**, so their parameters are
  compared contravariantly. That is what makes an adapter typed for another
  configuration a compile error rather than silently accepted.
- **Untyped adapter.** `StorageAdapter` with no type argument uses string
  Locales and `OpenRow` (with `any` values), so it fits every configuration.
- **Write patch** reads any write-shaped object and keeps only string columns,
  defining them as own properties so a Field named like an object prototype
  member stays an ordinary column.
- **In-memory adapter** orders usages by `lastSeen` and breaks ties by arrival
  order, so two reports in one millisecond still order the later first. A
  report without a title keeps the title already stored for that page. Rows are
  cloned on the way out so a caller cannot mutate the store.
- **Usage URLs are stored exactly as reported.** The client does not
  normalise; `normalizeUrl` is a public helper for a server that wants to
  collapse tracking noise.
- **Conformance suite** returns a report (`failures` empty means pass) and
  depends on no test runner. Ordering of usages needs time to pass: give it
  `advanceTime` to move an injected clock; otherwise it waits 5 real
  milliseconds.
- **Capability detection scaffolding** looks for five optional member names
  (`saveValueIf`, `saveValues`, `getValuesMany`, `deleteValue`,
  `reportStaticUsage`) and maps them to capabilities. None is implemented by
  the Core yet.

## Request handler (M5)

- **Authorization signature:** `authorize({ request, operation })`, a single
  object so route, key, Locale and identity can be added later without
  breaking callers. Anything other than `true` denies, so a check that forgets
  to return a value fails closed. The check must not read the request body.
- **Error hook signature:** `onError(error, request)`; defaults to
  `console.error`. A hook that throws is contained.
- **Error body:** `{ error, code }`. Codes: `malformed-path`, `invalid-json`,
  `invalid-request`, `nothing-to-update`, `unauthorized`, `not-found`,
  `method-not-allowed`, `conflict`, `internal-error`. The 500 body is fixed.
- **Validation order within a field list** is per field: a field is checked
  for being declared, then Read-only, then string, then option, before the
  next field is looked at.
- **A write whose `fields` is empty** and carries no value is "nothing to
  update". `fields` is only present on the write handed to storage when it
  holds at least one column.
- **Usage routes exist only when the usage endpoints are configured**; without
  them they are 404 rather than a disabled feature that answers.
- **Capabilities served** are the resolved ones plus `meta` when a metadata
  hook is installed.
- **CORS:** `cors: { origins, credentials? }`. A wildcard is refused at build
  with a `ConfigError`. `Vary: Origin` is added to every response only when a
  policy is configured, and a preflight is answered only for a listed origin on
  a matched route.
- **Storage is handed an untyped view.** Everything the handler passes on is
  validated and rebuilt, so the cast to the untyped adapter is true at run
  time; the typing exists to catch wiring mistakes at compile time.
- **Metadata and storage are fetched concurrently** (a ▲ item, adopted because
  it is a single `Promise.all`).

## Scanner, highlighter and picker (M6)

- **Marker attributes** default to `data-tms-hl` (highlighted),
  `data-tms-hl-attr` (attribute-only), `data-tms-hl-active` (active) and a
  fourth, `data-tms-hl-flash`, because a flash needs its own state that must
  not disturb the active one. All four are configurable.
- **Highlighting is a stylesheet**, one `<style data-tms-hl-style>` element in
  the head, with the colours inside its rules. A colour change rewrites that
  one element. No inline style is ever written, and clear removes the element.
  Strict content-security-policy support (a nonce, or constructable
  stylesheets) is deferred.
- **Colours are sanitised** before they enter the stylesheet: only hex,
  functional notation and keywords pass, anything else falls back to the
  default, so a served configuration cannot inject CSS.
- **Attribute selectors:** names are validated, de-duplicated, and a colon is
  escaped. A namespaced attribute (SVG `xlink:href`) is matched by its local
  name in any namespace and then verified by its qualified name, because a CSS
  attribute selector never matches a namespaced attribute by qualified name.
- **Order within one element:** an element's attribute translations precede its
  own text.
- **Self-mutation:** the observer filters on the scanned attribute names (so
  marker attributes are invisible to it), ignores changes inside its own
  stylesheet, and `silently(write)` drains the queue around a write.
  Mutations that happened before the write still schedule a rescan.
- **Editing takes a modifier; a plain click is the page's.** Only a click
  with Alt held (Option on a Mac) opens a translation. This replaces HL-21
  (intercept every click) and inverts HL-64 (the modifier passed through):
  intercepting everything made every translated link, button and menu
  unusable in edit mode, including the menu an Editor has to open to reach
  its items. Not Control: on a Mac that is a secondary click and no `click`
  is dispatched. The rule covers static text too, because a `<div>` with a
  framework handler cannot be told from static text.
- **The whole edit gesture is kept from the page**, not only the click:
  `pointerdown`, `mousedown`, `pointerup`, `mouseup`, `click`, `dblclick` and
  `auxclick`, captured at the window and stopped immediately. Menus and native
  selects open on the press. `pointerdown` is stopped but not prevented, as
  preventing it would suppress the `mousedown` whose default (focus, the
  select's list) has to be prevented.
- **A drop-down answers for its options.** The browser draws them outside the
  page, so an edit click on a `<select>` hands over its own translations and
  every option's, and the picker asks which. An option that is clicked itself
  (a list box) opens alone.
- **Armed state:** while the modifier is held the root element carries
  `data-tms-hl-armed`, and outlines thicken and show a pointer. It follows
  `pointermove` as well as the key events, because the key is often pressed
  while the panel has focus, and it is dropped when the window loses focus.
- **Picker `closePicker`** leaves the promise unsettled (the spec's "without
  resolving"); user dismissal resolves with `undefined`. The menu opens exactly
  at the click position unless that would leave the viewport.
- **Picker rows** carry `role="menuitem"` and no keyboard navigation yet
  (accessibility and style isolation are deferred).
- **Timers** are injectable on the highlighter; by default they look up the
  platform's `setTimeout` at each use so fake timers installed later apply.

## Client (M7)

- **`readValues` result:** `{ values, error, failure? }`. `values` is always an
  envelope (empty on failure). `failure` is `{ class, reason?, status? }`, so a
  tool branches on `class` and shows `reason`.
- **Failure classes:** `config-not-loaded`, `offline`, `timeout`, `network`,
  `unauthenticated`, `forbidden`, `invalid`, `conflict`, `not-found`, `server`,
  `unknown`. A cross-origin block cannot be told apart from an unreachable
  server in a browser (both are a `TypeError`), so both are `network`; only
  `navigator.onLine === false` is reported as `offline`.
- **Time limit** races the whole round trip, headers and body, against one
  timer, aborts the request and ignores a late answer. A request function that
  ignores the abort signal still cannot hang the caller. Timers are looked up
  on `globalThis` at each use unless injected.
- **Saves are sequential**, in the caller's order, so results and status tokens
  come back in save order. Concurrency (and the batch endpoint) are deferred.
- **A conflict's `current`** is accepted only when it is an object with a
  string `value`.
- **Usage reporting** remembers one accepted signature (not a bounded set).
  The URL is signed and sent exactly as the caller gives it; the client does
  not normalise it. A reset bumps an epoch so a late answer from before the
  reset cannot repopulate the state.
- **With no configuration** a usage read is "not configured" rather than an
  error (the configuration arriving late is a normal state), whereas a values
  read or a save with no configuration fails.
- **`resolveLocale`** returns the configured spelling, or the input unchanged;
  it does not report whether it matched.

## Editing session (M8)

- **Stable identity** is added to every finding (`id`): `t<n>` for a text node,
  `a<n>:<attribute>` for an attribute, numbered per node by a module-level
  `WeakMap`. Hidden items are addressed by it, never by list position.
- **Client calls follow the announcement synchronously.** `sink.open` is called
  first, then the values and usage reads are started together. A client that
  throws or rejects is reported to the sink as empty data with the error flag.
- **Late answers are dropped by the session** (not only by the panel): each
  open takes a selection token, and an answer for an earlier token, or one
  that arrives after `stop`, is not forwarded. This is redundant with the
  panel's own key check but costs one integer.
- **The Hidden list** starts "sent" as the empty list, so a page with no
  attribute translations tells the sink nothing, and a list that becomes empty
  is sent once.
- **A save is judged against the Locale at completion**, i.e. the Current
  Locale is read after the client answers, because the effect is on the page
  the Editor is looking at now.
- **A save that carries only Fields for the Current Locale** leaves the page
  `untouched`: there is no value to show.
- **Writing into the page** replaces the whole text node (or attribute) with
  the re-marked value for every Occurrence of the key found by the last scan,
  inside `silently`, then rescans immediately. A save that fails inside the
  client (it should not) is reported as `error: "save-failed"`.
- **A refused stale save** is `{ ok: false, error: "stale-selection", results:
  {}, page: "untouched" }`.

## Panel logic and store (M9)

- **State shape:** `selection { id, key, locale }`, `locales`, `schema`,
  `sourceLocale`, `meta`, `draft`, `baseline`, `usages`, `usagesLoading`,
  `usagesError`, `hidden`, `status { text, kind }`, `saving`, plus derived
  `rowOrder`, `title`, `shared`, `requiredErrors`, `tagErrors`, `conflicts`,
  `dirty { locales, columns, count }`, `unsavedKeys` and `canSave`.
- **The store satisfies the session's sink structurally** (`open`,
  `setValues`, `setUsage`, `setHidden`), so a Host can hand the store to the
  session directly. `setConfig` is the one extra inbound call.
- **Immutability:** inputs are cloned where they enter, the state is deep
  frozen once, and parts that did not change keep their identity between
  states (a keystroke in one row leaves the other rows' objects alone).
- **"Loaded" Locale** (for required Fields) means the store returned a row for
  it, or a save of it succeeded or came back as a conflict. The Current
  Locale's page seed and the Source Locale's source-message seed do not count,
  so seeds cannot block Save.
- **Values for a Locale absent from the stored rows** leave that Locale's draft
  and baseline alone, so the on-page seed is never wiped by a late read.
- **Tag guard** checks a Locale only when its translation string changed (a
  Field-only change would not put the string in the write).
- **Guard order in `save`:** nothing changed, then required Fields, then the
  tag guard. `canSave` reports the same order, preceded by no-selection,
  no-persist and saving.
- **Status tokens** follow the Locales in row order (the order of the diff),
  joined by two spaces: `da ✓`, `da ✗ (500)`, `da ✗`, `da ⚠ changed elsewhere`.
  A conflict needs the stored row in the result; a 409 without one is an
  ordinary failure.
- **What a save commits** is what was sent, not the draft at answer time, so
  typing during a save stays dirty.
- **Conflicts** record the conflicting columns with the server's own
  `conflictingColumns`; the list shown is derived (columns still different from
  the stored value), so typing back or cancelling clears it.
- **Drafts across keys** live in the store (open question 5): leaving a dirty
  key sets its draft, baseline, stored list and conflicts aside; opening it
  puts them back. Reopening the key that is already open keeps its draft too.
- **`explainSaveFailure`** returns `undefined` for success and for
  conflict-only results.
- **Not built (deferred):** memoised selectors (PNL-115), undo/redo, per-row
  save state, retry, save-all, structured status codes, snapshot/restore.

## End to end and release readiness (M10)

- **Package name** is `@intl-tms/core` (confirmed) with two entries, `.`
  (website) and `./tools` (editing tools).
- **Entry exports are pinned** in `test/entries.test.ts`, and the readme's two
  export tables are tested against the same runtime exports
  (`test/readme.test.ts`), so neither can drift.
- **The quick start is executed**: the readme's code block is extracted, its
  import rewritten to the source, and run against a real request.
- **Module-graph checks** (`test/package.test.ts`) follow relative imports from
  each entry. The website graph must contain no DOM module and mention no DOM
  global in code; the editing-tool graph must contain no server module; every
  source module must belong to an entry. Each guard was shown to fail on a
  deliberate violation.
- **Definition-of-done guards:** every exported declaration has a doc comment,
  no shipped doc comment references anything outside the package, no source file
  imports a non-relative module, the source never evaluates strings or injects
  markup, and no lint or type suppression exists anywhere.
- **Browser-grade rendering is unproven.** Everything here runs in a simulated
  DOM. Shaping, line breaking, overlay positioning and real clipboard behaviour
  of the Marker alphabet need the real-browser run the specification lists as an
  improvement (TST-10).

## Deferred (specified, deliberately not built)

Baseline requirements are all built. Improvements (▲) not built, by the plan's
rule of building only those a milestone lists:

- Catalog: lazy marking, exclusion, key mapping (CAT-21, 23, 24, 25); the gate
  helper (TGL-4).
- Codec: decode-all and compact mode (MRK-25, 26).
- Configuration: collect-all validation, stricter Locale/colour/attribute
  validation, richer Schema, highlight style options (VAL-21 to 26, SCH-30 to
  37, CFG-22 to 24, CFG-35 to 37).
- Server: route/key/Locale and identity in authorization,
  request identifiers, no-store, size limits, stored row and revision on writes, batch write, delete, audit and rate-limit
  hooks, atomic conflicts, bulk read, static usage ingestion, expiry,
  pagination, preflight max-age (SRV-26/27, AUT-4 to 6, RD-8 to 10, WR-30 to
  40, CON-20 to 23, USG-20 to 27, COR-8, COR-9). 403 versus 401 was deferred
  here and built later: see [Editors sign in (A1)](#editors-sign-in-a1).
- Page: shadow roots and frames, incremental and time-sliced scanning,
  visibility, overlay and range highlight, keyboard access, pass-through
  modifier, hover and badges, pause, observation re-establishment, accessible
  and themed picker, live preview, soft refresh, cancellation, prefetch, page
  inventory, navigation awareness (SCN-20 to 27, HL-61 to 71, PCK-10 to 14,
  SES-41 to 49).
- Client: batch and concurrent saves, cancellation signals, retries, read cache,
  de-duplication, bounded usage signatures, idle batching, back-off, fetching
  the configuration, request hook (CLI-70 to 81).
- Panel: memoised selectors, save all, per-column revert, undo and redo,
  structured status and localisable text, per-Locale save state, retry failed,
  per-column conflict resolution, value loading states, retained error reasons,
  completeness, copy from source, suggestion hook, companion toolbar store,
  richer live guards, length feedback, snapshot and restore, event stream
  (PNL-103 to 120).
- Quality: finer entries with size budgets, benchmarks, property tests beyond
  the codec, real-browser tests, machine-readable contract, recipes,
  self-check and diagnostics endpoint, authorization helpers, development
  warnings.

## Cross-site request protection (after M10)

- **Content type (WR-32):** a PUT or POST must declare `application/json`
  (parameters such as `charset` are ignored, matching is case-insensitive).
  Anything else, or nothing, is `415` with code `unsupported-media-type`. It is
  judged at the start of body reading, after authorization, like the rest of
  body validation.
- **Origin check (COR-9):** for writes only, after the method check and before
  authorization, a request carrying an `Origin` header is refused with `403` and
  code `forbidden-origin` unless that origin equals the request URL's origin,
  the origin of the configured base path (or values template), or a listed
  cross-origin origin. The base path origin is accepted so a proxy that rewrites
  the request URL does not break same-site saves.
- **No `Origin` header is allowed.** Browsers send it on every cross-site write;
  its absence means a non-browser caller with no ambient cookies. A deployment
  that must refuse those too can do so in `authorize`.
- **`Origin: null` is refused** (sandboxed frames and some privacy-stripped
  form posts).
- **Reads are not origin-checked**; the cross-origin policy decides who may read
  the answer.
- **Order:** method (405), origin (403), authorization (401), content type
  (415), JSON (400). A forged cross-site form post therefore never reaches
  authorization, storage or the body rules.

## Storybook addon (after M10)

- **A third entry, `./storybook`.** This replaces M10's "two entries". The
  website and editing-tool entries are unchanged, and a test pins that the
  editing-tool entry still reaches no view module.
- **Configured in code, in the preview file, not registered as a Storybook
  addon package.** The options are a configuration object or address, a request
  function and callbacks: values that only exist in the preview bundle and that
  a `main.ts` preset, which runs in Node, could not carry.
- **Nothing is imported from Storybook.** A decorator is a function, a toolbar
  switch is a `globalTypes` entry, and both are plain values. So the package
  keeps zero dependencies (no peer dependency either), the addon works with
  every renderer, and it does not break on a Storybook major. The price is the
  next decision.
- **The panel is in the preview, not in Storybook's addon panel.** A manager
  panel needs Storybook's manager API and React, i.e. dependencies and a
  bundled manager entry, plus a message protocol between two frames like the
  Extension's. In the preview the session and the panel share a document, the
  panel also works in docs mode (where the manager hides addon panels), and
  nothing has to be relayed. Rejected for now, not ruled out: a manager panel
  can be added as a separate package on top of this entry.
- **The Core now ships one view.** `createPanelView` is plain DOM over the
  panel store, a port of the Extension's panel including its Diagnostics pane
  and log (`createLog`). A failed configuration load is logged there too,
  with the address and the reason, which the Extension reports in its popup.
  The earlier statement "no view code" now holds for the website and
  editing-tool entries. The Extension keeps its own view; moving it onto this
  one is possible and was not done here.
- **Shadow root.** The panel's frame is a `<div data-tms-panel>` appended to
  the body with an open shadow root. That isolates styles both ways and keeps
  the panel's text out of the scan (shadow roots are not scanned). The panel
  styles are rules inside the shadow root; like the highlighter, no inline
  style is written.
- **Keyboard events stop at the panel's frame.** Storybook listens for
  single-key shortcuts on the preview document and, through a shadow root,
  sees typing as coming from a plain element.
- **The switch is a global named `tmsEdit`** with the values `"on"` and
  `"off"`, shown as a toolbar menu. It is the workbench's Toggle: a
  user-interface switch that protects nothing. No cookie is set, because the
  messages are marked in the preview, not by a server.
- **The Current Locale** is the Developer's `locale` function, then the global
  named `locale` (the name Storybook's own documentation uses), then
  `<html lang>`, then the Source Locale; resolved to the configured spelling.
- **Usage is never reported**, because a story's address is not a page of the
  website. Usage is still read and shown, and an address opens in a new tab,
  never in the preview.
- **A save that leaves the story stale is not followed by a reload.** A reload
  would render the bundled message again. The panel says so instead, and
  `mark` lays every value saved from this preview over the Catalog of the
  Locale it was saved in, so the next render shows it. The overlay lives in
  memory and is never applied while editing is off.
- **Stored values are read for the keys a story shows.** A story is rendered
  from what the workbench bundled, so a value saved on the website (or before
  a reload) would otherwise be visible in the panel and not in the story.
  After every scan the addon reads each key it has not asked for yet: one
  request per key (there is no bulk read), each key once per editing session,
  at most `STORED_READ_LIMIT` (6) at a time. All Locales of the answer are
  kept, so changing the story's Locale needs no new read. A failed read is
  not repeated until editing is switched on again.
- **A stored value is written into the story only where text can simply be
  replaced**: the stored value is a Plain message and so is the bundled one,
  as far as `mark` has seen it. A bundled rich message reaches the page as
  several nodes, and replacing one of them would show half of each. Those
  cases wait for the next render, where `mark` supplies the stored message to
  the formatter. Nothing from Storybook is imported, so the addon cannot ask
  for that render itself.
- **`Session.show(key, value)`** is the session's existing write-into-the-page
  step made callable, for a Host that knows a newer value than the page was
  rendered with.
- **A value saved here wins over a read that answers later.** While a save
  of a key is on its way, the value read earlier for that key is not shown:
  the save writes the new value into the page itself, and the older one must
  not be put back over it.
- **`mapCatalog`** is the Catalog walk with the leaf function made a
  parameter, so the overlay and marking cannot disagree about what a key is.
  It is internal: not on any entry.
- **A configuration given as an address** is fetched once, when editing is
  first switched on, validated for shape and protocol like the Extension does,
  and retried the next time editing is switched on after a failure. A failure
  leaves outlines working and is shown in the panel and written to the console
  with the `[intl-tms]` prefix.
- **Verified in a real browser** against Storybook 10.6 (`@storybook/nextjs-vite`)
  in the demo app; the automated tests run in a simulated DOM.

## Editors sign in (A1)

- **The check's answer** is `true` or `{ identity }` to allow, `"forbidden"`
  for someone signed in who may not (`403`, code `forbidden`), and anything
  else not authenticated (`401`). A string rather than a helper function, so a
  hand-written check needs no import. An identity without a non-empty string
  `id` is not an identity, and the answer falls back to not authenticated.
- **What a refusal says is declared on the check**, as a `declares` property
  of the function, not passed to `createHandler`. A hand-written function has
  none, so its `401` carries `auth: {}`. The handler builds both refusal bodies
  once, when it is built, so they cannot depend on the caller.
- **Help texts** are refused at boot unless they are non-empty, at most 200
  characters, and free of every C0 and C1 control character and the Unicode
  line and paragraph separators. Tools apply the same rule on receipt and drop
  a text that fails it instead of shortening it.
- **`sessionCheck({ user, may, credentials?, help? })`.** `user`
  returns an object with at least `id` (and optionally `name`), so the
  Developer's own user type flows into `may`. Only `id` and `name` become the
  identity: roles and e-mail addresses are not passed to storage.
- **`anyOf` asks its checks in order** and stops at the first allow. Its
  declaration takes each member (credentials, each help text) from the first check
  that declares it.
- **`allowAll(condition)`** warns with `console.warn` when it is built with
  `true`, not on each request.
- **The configuration's `access`** is `{ name?, write }`. Whether the caller
  may write is found by asking the check a second time, with the same request
  and the operation `write`. The configuration route therefore calls the check
  twice; a check must not read the body anyway.
- **The storage context is the last, optional parameter** of every adapter
  operation: `{ identity? }`. Optional so code that calls an adapter directly,
  and adapters that do not care, need no change. The handler always passes it,
  `{}` for a caller allowed without an identity. The conformance run passes an
  identity of its own, so an adapter that stores a change's author is run the
  way it is served.
- **The gate helper is `isEditingRequest(request, check?)`**, always
  asynchronous. It reads the Toggle from the `Cookie` header by exact name, and
  with a check marks only when the check allows reading. A check that throws
  marks nothing. Asking the check costs a session lookup per page request, the
  same lookup the endpoints make.
- **Client refusals.** A `401` failure carries `auth`, the validated
  descriptor, and a `403` failure carries `help`; a save result carries the
  same two members per Locale. A descriptor on any other status is ignored. A
  member that fails validation is dropped: a pairing address that is not
  `http` or `https`, a non-boolean `credentials`, an invalid help text.
- **The protocol version stays.** Everything added is a member an older tool
  ignores, and an older tool already reports any `401` as not signed in.

## The workbench signs in (AP)

- **Pairing is a value handed to `createHandler`**, from
  `createPairing({ store, signIn, session, recheck })`. The handler then serves
  `{basePath}/pair`, `/pair/token` and `/pair/end`, and every `401` names the
  pairing address. These three routes are served without asking the check
  first; the pop-up asks it itself (with the operation `write`, since a token
  is for editing), and the exchange and sign-out need no session. Pairing with
  an empty `cors.origins` throws at boot: no workbench could ever be handed a
  code.
- **A token's user is judged by the Developer's own check.** `pairing.user(request)`
  returns the Developer's user object for a valid token, and the website's
  `sessionCheck` reads it before the session:
  `user: (r) => pairing.user(r) ?? session(r)`. The Editor role and the
  editing switch therefore apply to tokens exactly as to sessions, and nothing
  about roles is in the Core. The record keeps that user as JSON, and
  `recheck(user, grant)` returns it as it is now.
- **What the pop-up's session gives** is `{ user, grant, signedInAt, checkedAt? }`
  from the Developer's `session(request)`. The grant is what the identity
  provider needs to check the user again (a refresh token), and `signedInAt`
  makes a token end 10 hours after the sign-in it came from, not after the
  pairing. `checkedAt` carries over when the session last checked, so the hour
  is not restarted by pairing.
- **Codes live in the same store as tokens**, with `kind: "code"`, so pairing
  works across several servers. `delete(digest)` answers whether the record
  was there, which makes a code usable once even when two exchanges race. The
  exchange deletes the code before it checks the proof, so a wrong proof uses
  the code up. A code never exchanged stays until it is found or the store
  removes records past `endsAt`, which the store may do at any time.
- **The challenge is the SHA-256 of the proof's text**, URL-safe base64
  without padding, as in OAuth's PKCE. The exchange must come from the origin
  the code was handed to.
- **The pop-up page** is the Core's: a fixed English page (`PAIRING_TEXT`)
  whose one script, allowed by a per-response nonce, posts the message to the
  exact listed origin and closes the window. It is never cached, sends no
  referrer and cannot be framed. It reaches the window through `opener` and
  `close` because the module is server code. A website whose own content
  security policy is added to this response must allow it, and a page served
  with `Cross-Origin-Opener-Policy: same-origin` cuts the pop-up off from the
  workbench (the pop-up then says so).
- **A refusal in the pop-up is posted too**, as `{ refused: "forbidden", help? }`,
  so the panel can say the Editor may not edit. It carries nothing secret.
- **The token header is `tms-editing-token`**, and tokens start with `tmset_`.
  The request handed to `onError` has the header removed.
- **The addon opens the pop-up empty, inside the click**, and sends it to the
  pairing address once the challenge is computed: the digest is asynchronous,
  and anything awaited before `window.open` gets the pop-up blocked. A window
  message counts only from that pop-up and from the pairing address's origin.
  Closing the pop-up without signing in goes back to the state before.
- **The token is sent only to the pairing address's origin**, in this tab's
  session storage, and never written anywhere else.
- **The sign-in area shows once the website has said it offers pairing** (a
  `401` naming a pairing address) or a token is held. A `401` for the
  configuration is then not a failure: no notice, no log entry, and the
  Diagnostics pane does not open; the sign-in line says it. A website without
  pairing still gets the notice it got before.
- **The sign-in view is drawn and removed just after the decorator runs**, in
  a microtask: the decorator runs while the workbench renders a story, and
  React refuses to render another root in the middle of that.
- **A closed pop-up is given one more poll** (half a second) before signing
  in is given up, because the pop-up closes right after posting its message.
- **`credentials` is no longer an addon option.** Decision 9 makes pairing the
  only way a workbench signs in, also on `localhost`.
- **A sign-in view that throws** when drawn, or when told a change, is removed
  and the addon's own line takes its place, with the error in the log. An
  error React throws while rendering asynchronously is React's to report: it
  does not reach the addon.
- **Not built:** the pop-up's words are English only, and a Storybook manager
  panel still is not built.

## No sign-in address in a refusal

- **A `401` no longer names a sign-in address**, and `sessionCheck` has no
  `signIn` option. The descriptor is `{ credentials?, pair?, help? }`. No tool
  used the address: the Extension shows nothing about signing in, so a refusal
  cannot reveal the website's login to whoever has the Extension, and a
  workbench signs in through pairing, whose `signIn(returnTo)` builds its own
  address.
- **`credentials` moved up a level**, from `session.credentials` to
  `credentials`: without the address, `session` would have held only that.
- **A `session` member from an older website is dropped**, not read. The
  descriptor shipped only in 0.3.0, and the API may change between any two
  releases.

## History (H)

- **History is a hook on `createHandler`, never an adapter operation.** Like
  `metadata`, the Core defines the shape and consumes it but owns no way to
  produce it. The adapter's required surface stays four operations, and how a
  Developer keeps history (an append-only table, the database's audit log, git)
  is theirs. Without the hook there is no route, no capability and no endpoint:
  off means off.
- **One read route, `GET /keys/{key}/history`.** Three segments, so a key named
  `history` is still just a key. The query is `locale` (validated against the
  configured Locales, like a write's) and `cursor` (opaque, passed on as sent);
  an empty value is no value. Reading history is the `read` operation.
- **The handler serves `endpoints.history` itself**, absolute, from the
  website's origin and the mount point, because it is the handler's route and
  not a template a Developer could point elsewhere. `capabilities` gains
  `history` beside `meta`.
- **An entry is the row after a change, not a diff.** `{ id, locale, value?,
  fields?, at, by? }`; a column the record does not hold is absent, so a record
  of a partial write still works. `by` is `{ id, name? }`, the shape of
  `context.identity`, so an adapter can store what it is handed.
- **Entries are rebuilt from the wire's members only.** Handing a database row
  over whole must not send an email beside an author's name. An entry that does
  not fit throws, naming its index, and reaches `onError` as a 500: it is the
  Developer's bug and should be loud. A `Date` and a numeric id are accepted
  and converted, because that is what databases hand over. The client applies
  the same rule (`readHistoryEntry`) and drops an entry that does not fit,
  since it may be talking to a server that is not the Core's.
- **Paged by an opaque cursor, newest first.** The page size is the
  Developer's. The store drops an entry whose id it already shows, so a page
  boundary that moved under a new save does not show a change twice.
- **Loaded when a key opens; shown on request.** The store's history is
  `idle` when a key opens. The built-in view asks for the first page at once,
  because the one line under the key ("Changed 2h ago by Ada · 6+ versions")
  needs the newest entry. This replaced a disclosure under Used on that loaded
  only when opened: Editors did not find it. The cost is one history read per
  opened key, on websites that serve history. A save that stored something
  reloads history that was loaded.
- **Every version in a sheet over the panel.** Pressing the line opens a modal
  sheet (`role="dialog"`, the rest of the panel `inert`, Escape, the close
  button or pressing beside it closes it, and focus returns to the line). A
  select narrows it to one language among those the loaded history holds,
  hidden when there is only one. A version that differs from the draft shows a
  word diff from the draft to it (`wordDiff`), so the Editor sees what
  Restore would change; one the draft already holds says Current instead of
  offering Restore.
- **Restore fills the draft and saves nothing.** The entry's value and the
  writable Fields the Schema declares go into that Locale's draft; Read-only
  and undeclared Fields are ignored. The Editor saves through the usual checks
  (required, tags, the Expected values of a checked write) or cancels. No
  restore route exists, so nothing about writing changed. An entry for a Locale
  the panel does not have cannot be restored. A Locale the Editor had hidden is
  shown again, so the change is on screen.
- **What the panel may claim.** An author is shown only when the website's
  history names one; the panel never infers one. The Extension's rule that a
  translation has no author is unchanged for the rows themselves.
- **Not built:** a `limit` query, asking the website for one language's
  history (the select filters what is loaded), and diffs of Fields.

## Security review fixes (S)

- **An end wins over a re-check.** `pairing.user()` asks the identity provider
  again once the interval has passed, and that can take a while. A token ended
  meanwhile (signing out, the emergency stop) was still let through for that
  request, and a store whose `update` creates a missing record brought it back
  for the rest of its lifetime. The record is now looked up again after the
  re-check and the request refused when it is gone. `PairingStore.update` must
  replace a record that is still there and never create one; it may answer
  whether the record was there, and `false` refuses the request. The memory
  store answers it.
- **The pop-up asks before it hands over a code.** Any page on a listed origin
  can open it, and with a session it used to hand over a code at once: one
  click on a hostile page on a listed origin (a local server on
  `localhost:6006`, for one) gave it a ten-hour token. The pop-up now names the
  asking origin and the Editor, and posts the code only when **Allow** is
  pressed. Allow is disabled for `PAIRING_ALLOW_DELAY_MS` (600 ms), so a click
  aimed at the page under a pop-up that just opened cannot land on it. Cancel
  closes the pop-up; the workbench sees it closed and is signed out. A refusal
  is still posted at once: it holds no secret.
- **Usage URLs are on a calling origin.** A stored usage URL is offered to
  every Editor as a link, so one Editor could plant an address on any site. A
  report's URL must now be on an origin that can call the endpoints at all: the
  request's, the base path's, or one listed in `cors.origins`, the same set the
  write origin check uses. A website whose pages call the endpoints from
  another origin lists that origin already.
- **A usage report is bounded:** at most `USAGE_REPORT_MAX_KEYS` (5000) keys,
  each at most `USAGE_KEY_MAX_LENGTH` (1000) characters. Markers are not
  authenticated, so a page can carry keys nobody rendered (anything a visitor
  could write), and every key is a stored row. This is a validation rule, not
  a body-size limit: those stay the server's.
- **The memory pairing store drops ended codes** each time it saves a code,
  on pairing's own clock (a code's end minus its lifetime). A database store
  should delete records past `endsAt` on a schedule.

## Security audit fixes (S2)

- **An end also wins over a code or token being made.** `exchange` and the
  pop-up saved a token or code after awaiting digests and the session, so a
  sign-out or emergency stop that ran in between found nothing to delete, and
  the new record outlived it (up to 10 hours). `endAllOf` now records the end
  with `PairingStore.markEnded(id, at)` *before* `deleteAllOf`, and both routes
  read it back with `endedAt(id)` after saving: a record whose sign-in is not
  later than the end is deleted and refused. Writing the end first means a
  record saved after the deletion always finds it. `deleteAllOf` must not
  delete the end; keep each identity's latest end for at least the token
  lifetime. Both methods are required, so a store written for 0.5 fails to
  compile rather than staying open to the race. A sign-in after the end pairs
  as before.
- **Bodies are read up to a limit.** `REQUEST_BODY_MAX_BYTES` (1 MiB) for every
  JSON body, `PAIRING_BODY_MAX_BYTES` (4 KB) on the open `/pair/token` route,
  which anyone may call. A larger declared `Content-Length` is 413 before
  anything is read; a larger stream is 413 once it passes the limit. Code
  `payload-too-large`. Request rate stays the server's.
- **A stored value is bounded:** a write's `value` and each field at most
  `WRITE_VALUE_MAX_LENGTH` (100 000) characters.
- **Usage reports bound their title and URL** (`USAGE_TITLE_MAX_LENGTH` 1000,
  `USAGE_URL_MAX_LENGTH` 2048): both are stored once per key, so one report
  could write a large title 5000 times.
- **A usage URL's origin is checked against the configuration only.** The
  request URL's own origin was also accepted, and a request sent straight to
  the server names whatever Host it likes. Now only the base path's origin and
  `cors.origins` count. This narrows "Usage URLs are on a calling origin"
  above.
- **The word diff is bounded.** `wordDiff` built a table of both values' word
  counts multiplied, so one Editor's long value could freeze another Editor's
  panel in History. What both share at the start and end is taken off first;
  if the rest is still above `WORD_DIFF_MAX_CELLS` (1 000 000), it is shown as
  one removal and one addition.
- **The panel follows only http(s) "Used on" addresses,** whatever the Host's
  `navigate` does: the handler checks them where they enter, and the view now
  checks them where they are followed.
- **Not done: trusted Alt-clicks only.** The highlighter accepts a synthetic
  Alt-click, so a page can open a Selection by script. The harm (another Site
  taking the Extension's panel and a dirty draft) is fixed in the Extension,
  which keeps drafts per Site. Requiring `event.isTrusted` would need an
  option through `createSession` for every test environment that cannot make
  trusted events.
