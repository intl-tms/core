# @intl-tms/core

In-context translation editing for websites. Mark your i18n Catalog, serve the
editing API from your own server, and Editors change any text where it appears,
with [the Intl TMS extension for Chrome](https://chromewebstore.google.com/detail/intl-tms/cnapjcipohjhobjhkmigljjfkagjcbke)
or [in Storybook](#storybook).

```
npm install @intl-tms/core
```

- **Call sites never change.** Marking happens once, on the assembled message
  Catalog, before your i18n library sees it.
- **No runtime dependencies.** Web-standard `Request` and `Response`, so the
  handler mounts on any modern framework.
- **You own storage and authorization.** You write a small storage adapter and
  an `authorize` check; neither has a default.
- **Off means off.** With editing switched off your output is byte-for-byte what
  it would be without the Core.

> [!IMPORTANT]
> The Core is not an identity provider: every request is allowed or denied by
> the `authorize` check you build, from your own login for Editors. It reads at
> most `REQUEST_BODY_MAX_BYTES` (1 MiB) of a body, 4 KB on the open pairing
> route, and sets no limit on request rate; set that, and a smaller body limit
> if you want one, in your server or proxy.

Documentation: <https://intl-tms.github.io/> · Every part of the system:
<https://github.com/orgs/intl-tms/repositories>

## Quick start

Four steps: describe the setup, say who may edit, mark the Catalog, serve the
endpoints.

<!-- quickstart:start -->
```ts
import { createHandler, createMemoryAdapter, isEditingRequest, markCatalog, resolveConfig, sessionCheck } from "@intl-tms/core";

// 1. Describe your setup. Locales and one absolute base path are a complete,
//    working configuration. Mistakes throw here, at boot, naming the value.
export const config = resolveConfig({
  locales: ["en", "da"],
  basePath: "https://app.example.com/api/tms",
  sourceLocale: "en",
});

// 2. Say who may edit: someone signed in to your login for Editors who holds
//    the Editor role. Nobody signed in gets 401; someone without the role
//    gets 403 and your help text.
export const authorize = sessionCheck({
  user: (request) => findEditorSession(request),
  may: (user) => user.roles.includes("Editor"),
  help: { forbidden: "Ask IT for the Editor role." },
});

// 3. Mark the merged message Catalog, for Editors only. Your i18n library then
//    formats marked strings as if they were plain.
export async function messagesFor(catalog: Record<string, unknown>, request: Request) {
  return (await isEditingRequest(request, authorize)) ? markCatalog(catalog) : catalog;
}

// 4. Serve the endpoints. The handler is one function from a web Request to a
//    web Response, so mounting it is a re-export on any modern framework.
export const handler = createHandler({
  config,
  adapter: createMemoryAdapter(), // for tests and spikes only: write your own
  authorize,
});

// Your authentication library's session lookup for the Editors' login goes
// here, never a customer login's. This stand-in knows one session.
const sessions = new Map([["s-1", { id: "u-1", name: "Ada", roles: ["Editor"] }]]);
function findEditorSession(request: Request) {
  const id = /(?:^|;\s*)editor-session=([^;]+)/.exec(request.headers.get("cookie") ?? "")?.[1];
  return id === undefined ? undefined : sessions.get(id);
}
```
<!-- quickstart:end -->

Mount `handler` at the path of your base path (`/api/tms` above). In a framework
that speaks standard requests that is one line, for example
`export const GET = handler; export const PUT = handler; export const POST = handler;`.

Then, in the editing tool, wire a session to a panel store (the Core ships both;
the views are yours):

```ts
import { createClient, createPanelStore, createSession } from "@intl-tms/core/tools";

const client = createClient({ getConfig: () => served /* GET {basePath}/config */ });
const panel = createPanelStore({ persist: (changes) => session.save(panel.getState().selection!.key, changes) });
const session = createSession({ sink: panel, client, getConfig: () => served, getLocale: () => document.documentElement.lang });
session.start(document);
```

The panel store is the session's sink directly. Render `panel.getState()` however
you like and subscribe with `panel.subscribe`.

To show [history](#history), also pass `loadHistory: (key, query) =>
client.readHistory(key, query)` and the served configuration
(`panel.setConfig(served)`): history is offered when its `capabilities` include
`history`. Then `panel.loadHistory()` reads the open key's first page,
`panel.loadMoreHistory()` the next, `getState().history` holds `{ available,
status, entries, more }`, and `panel.restore(entryId)` fills the draft without
saving. `wordDiff(from, to)` shows what a restore would change.

## Storybook

Translations can be edited in Storybook as well, with no browser extension. The
addon is configured in code, in `.storybook/preview.ts`, and imports nothing
from Storybook, so it works with every renderer and adds no dependency.

```tsx
import { NextIntlClientProvider } from "next-intl";
import { createStorybookAddon } from "@intl-tms/core/storybook";
import en from "../messages/en.json";
import da from "../messages/da.json";

const messages = { en, da };

const tms = createStorybookAddon({
  // The address of your handler's configuration endpoint, or the resolved configuration itself.
  config: "https://app.example.com/api/tms/config",
});

export default {
  globalTypes: {
    locale: { toolbar: { title: "Locale", icon: "globe", items: ["en", "da"] } },
    ...tms.globalTypes, // the "Edit translations" switch in the toolbar
  },
  initialGlobals: { locale: "en", ...tms.initialGlobals },
  decorators: [
    // Yours: hand your i18n library the messages, marked while edit mode is on.
    (Story, context) => (
      <NextIntlClientProvider locale={context.globals.locale} messages={tms.mark(messages[context.globals.locale], context)}>
        <Story />
      </NextIntlClientProvider>
    ),
    tms.decorator, // the editing session and the panel
  ],
};
```

Switch **Edit translations** on in the toolbar, hold Alt and click an outlined
text. The panel is docked inside the preview, and saves go to the same
endpoints the website serves.

| Option | Meaning |
| --- | --- |
| `config` | Required. The configuration endpoint's address, used exactly as written, or a resolved configuration object. |
| `request` | How requests are made; defaults to `fetch`. Call a handler directly, `(url, init) => handler(new Request(url, init))`, and no server is needed. The editing token is added to what it is given. |
| `signInView` | `(element, { state, signIn, signOut, onChange }) => cleanup`: draws the panel's sign-in area your way. Without it the addon shows its own line. |
| `locale` | `(context) => string`, the Locale a story is rendered in. Defaults to the `locale` global, then `<html lang>`, then the Source Locale. |
| `editing` | Start switched on. Defaults to off. |
| `placement` | `"right"` (default), `"left"` or `"bottom"`. |
| `onSaved` | Called with `{ key, writes, outcome }` after every save that got an answer. |
| `timeoutMs` | The time limit of every request. |

Things to know:

- **Editors sign in through a pop-up on your website's login.** Storybook is
  usually published on another site, where your session cookie does not
  travel, so it never uses the cookie, also on `localhost`. The panel shows
  **Sign in**; the pop-up signs the Editor in with your login for Editors, shows
  which Storybook origin asks, and once the Editor presses **Allow** hands
  Storybook a one-time code, which it exchanges for an editing token kept
  in that browser tab only. The token lives as long as a session (10 hours
  from sign-in, re-checked every hour) and your `authorize` judges its user
  like a session's. Set it up on the website:

  ```ts
  import { createHandler, createPairing, sessionCheck } from "@intl-tms/core";

  const pairing = createPairing({
    store: pairingStore, // save, find, update (never creates), delete, deleteAllOf, markEnded, endedAt: in your database
    signIn: (returnTo) => `/editors/sign-in?return=${encodeURIComponent(returnTo)}`,
    session: (request) => editorSessions.forPairing(request), // { user, grant, signedInAt }
    recheck: (user, grant) => identityProvider.recheck(user, grant),
  });
  const authorize = sessionCheck({
    user: async (request) => (await pairing.user(request)) ?? editorSessions.user(request),
    may: (user) => user.roles.includes("Editor"),
  });
  const storybooks = process.env.NODE_ENV === "development" ? ["http://localhost:6006"] : ["https://storybook.example.com"];
  export const handler = createHandler({ config, adapter, authorize, pairing, cors: { origins: storybooks } });
  ```

  List every Storybook origin in `cors.origins`: the pop-up hands a code to no
  other origin. Every page on a listed origin can open the pop-up, so list
  `localhost` only in development. Your store's `update` must replace a record
  that is still there and never create one, so a token ended while it was being
  re-checked stays ended. `markEnded(id, at)` keeps the latest end of each
  identity (for at least the token lifetime) where `deleteAllOf` does not reach
  it, and `endedAt(id)` reads it back: a code or token saved while an end runs
  is refused. Call `pairing.endAllOf(id)` when an Editor signs out on the
  website and in your emergency stop.
- **A published Storybook may be public.** Without a token it cannot read
  stored values or save.
- **Off means off here too.** With the switch off, `tms.mark` returns the very
  same Catalog, and no request, element or stylesheet is created.
- **A story shows what the store holds, not only what Storybook bundled.** While
  edit mode is on, the addon reads the stored values of every key a story
  shows (one request per key, each key once, six at a time), writes a value
  that differs into the story, and `tms.mark` lays them over the Catalog for
  later renders. A message that needs the formatter (an argument, a plural,
  tags) is not replaced in place; it shows on the story's next render. With
  edit mode off a story is exactly the bundled messages.
- **Usage is never reported from Storybook.** A story's address is not a page
  of the website. "Used on" still lists the website's pages and opens them in a
  new tab.
- **The same panel as the Extension.** Three tabs: **Translation** (the open
  key, its languages by name, a language picker, edited and empty cues, the
  length count, and **History** when the website [serves it](#history)), **Page** (every translation the story holds, visible and
  not, with search, an Unsaved scope and the order; point at a row to find it,
  click it to edit it) and **Log** (the configuration, every opened key, every
  read and every save with what was sent and answered). A failure marks the
  Log tab, including a configuration that would not load; it never switches
  to it.
- **Settings.** A gear in the panel's bar opens the Editor's own Settings:
  Light, Dark or Device (follows the system). The choice is kept in the
  preview's local storage, so it outlives a reload.
- The panel lives in a shadow root in the preview, so story styles and panel
  styles cannot reach each other, and it works in docs mode as well.

### Your storage adapter

Four operations are the whole required surface. Prove yours with one test file:

```ts
import { runAdapterConformance } from "@intl-tms/core";

const report = await runAdapterConformance(myAdapter, { locale: "en", fieldName: "status" });
expect(report.failures).toEqual([]);
```

| Operation | Contract |
| --- | --- |
| `getValues(key, context)` | Every stored Locale for the key. **Sparse**: a Locale with no row is absent. Empty when nothing is stored. |
| `saveValue(key, write, context)` | Upsert one (key, Locale) as a **partial merge** of the supplied columns. A new row starts with an empty `value`. An empty string is a real value. Use `writePatch(write)`; an empty patch means do nothing. |
| `getUsage(key, context)` | A key's usages, most recently seen first. Empty when none. |
| `reportUsage(report, context)` | Upsert each (key, URL), overwriting count and last-seen. **Never prune.** |

`context.identity` is who your `authorize` check said the caller is
(`{ id, name? }`), so your adapter can store who made each change. The Core
only passes it on and records nothing itself. Leave the parameter out if you do
not need it.

An adapter typed for one configuration is a compile error to hand to a handler
built for another; an untyped adapter fits any configuration.

#### Read-only fields

A `readonly` field in the Schema shows a fact the website knows and an Editor
cannot change: a character limit, where a string is used, who owns it. The
configuration only declares it; the value comes from `getValues`, in each
Locale's row beside `value`. The handler strips Read-only Fields from every
save, so `saveValue` never receives one and nothing needs storing: work the
value out on each read.

```ts
// config: fields: [{ type: "readonly", name: "charLimit", label: "Char limit" }]
import limits from "./messages/limits.json"; // { "checkout.title": 24, ... }

async getValues(key) {
  const rows = await loadRows(key); // your stored rows, by Locale
  const limit = (limits as Record<string, number>)[key];
  if (limit === undefined) return rows;
  return Object.fromEntries(
    Object.entries(rows).map(([locale, row]) => [locale, { ...row, charLimit: limit }]),
  );
}
```

The panel shows the value as text under the field's label: a string as it is,
any other value as JSON, and a dash when the row has none or it is empty.

To have the panel count the translation against such a limit, name the field in
`valueField: { type: "textarea", maxLengthField: "charLimit" }`. It must be a
`readonly` field (checked at boot) whose value is a whole number. The panel
shows `10 / 24 characters` as the Editor types and warns once it runs over;
Save still works, and the server does not enforce it.

### History

The Core records nothing, so it keeps no history. If you keep one, hand
`createHandler` a `history` hook and Editors can see it and restore from it:

```ts
const handler = createHandler({
  config,
  adapter,
  authorize,
  // Newest first, one page at a time, from wherever you keep it.
  history: async (key, { locale, cursor }, context) => {
    const rows = await revisions.page({ key, locale, before: cursor, limit: 20 });
    return {
      entries: rows.map((row) => ({ id: row.id, locale: row.locale, value: row.value, fields: row.fields, at: row.createdAt, by: row.author })),
      next: rows.length === 20 ? String(rows.at(-1)!.id) : undefined,
    };
  },
});
```

How you keep it is up to you: an append-only table written by your adapter's
`saveValue` (with `context.identity` as the author), your database's own audit
log, or git history of a messages file. Without the hook there is no history
route, nothing is advertised, and every editing tool behaves as before.

- An entry is `{ id, locale, value?, fields?, at, by? }`: the row as it was
  after that change. Leave out a column you did not record. `at` may be a
  `Date`, `id` a number, and `by` is `{ id, name? }`.
- Entries are rebuilt from those members only, so a database row handed over
  whole sends nothing else. An entry that does not fit is a `500` and
  `onError` names it.
- Reading history is a `read`, judged by your `authorize` like any other.
- With the hook, the served configuration carries the `history` capability and
  `endpoints.history`.
- When a key opens, the panel reads its first page of history and says under
  the key when it last changed, and by whom. Pressing that line opens every
  version in a sheet, with a language select and what each version would
  change. **Restore** puts an entry's value and writable Fields into the
  draft; nothing is written until the Editor saves, with the usual conflict
  check.

## The wire contract

Relative to the mount point. A key is only ever the path segment after a prefix,
so a key named `config` or `usage` is still just a key.

| Method | Path | Operation | Answers |
| --- | --- | --- | --- |
| GET | `/config` | read | The resolved configuration, plus `access: { name?, write }` for this caller |
| GET | `/keys/{key}` | read | `{ meta?, locales }`, with only the Locales that have a stored row |
| PUT | `/keys/{key}` | write | One Locale's partial write; `{ ok: true }` |
| POST | `/usage` | write | One page's sightings; `{ ok: true, count }` |
| GET | `/usage/{key}` | read | Where a key is used, most recent first; `[]` when none |
| GET | `/keys/{key}/history` | read | One page of the key's [history](#history), newest first: `{ entries, next? }`. Only with a `history` hook |
| GET | `/pair` | open | The [Storybook sign-in](#storybook) pop-up. Only with `pairing` |
| POST | `/pair/token` | open | Exchanges the pop-up's one-time code for an editing token. Only with `pairing` |
| POST | `/pair/end` | open | Ends the editing token it is sent with. Only with `pairing` |

An `open` route is not judged by `authorize`: the pop-up signs the Editor in
with your login, and a code or token proves the rest.

A write is `{ locale, value?, fields?, expected? }`. With `expected` (what the
sender loaded for each column it names) the write is *checked*: a column whose
stored value differs from what was expected **and** from what is being written
answers `409 { error: "conflict", current }` and nothing is written.

Every error is `{ error, code }`. Statuses: `400` invalid body or path, `401`
not authenticated, `403` not permitted (code `forbidden`) or origin not allowed
(code `forbidden-origin`), `404` no such route, `405` wrong method (with `Allow`),
`409` write conflict, `413` body too large (code `payload-too-large`), `415`
write not sent as JSON, `500` fixed generic body. The real cause of a 500 goes to
your `onError` hook, never to the response.

A `401` also says how to sign in, and a `403` may carry your help text:

```json
{ "error": "unauthorized", "code": "unauthorized", "auth": { "credentials": true, "pair": { "address": "https://app.example.com/api/tms/pair" }, "help": "Sign in with your company account." } }
{ "error": "forbidden", "code": "forbidden", "help": "Ask IT for the Editor role." }
```

`credentials` is `true` when requests must include credentials (set with
`sessionCheck`'s `credentials`), and `pair` is there when the handler offers
Storybook's sign-in. What a refusal says is fixed when the handler is built and
never depends on the caller. A hand-written check declares nothing, so its
`401` carries `auth: {}` unless the handler offers pairing.

## Security

**Read this before you ship.**

- **The Toggle protects nothing.** The cookie `tms-edit=1` is a user-interface
  switch that tells your website to mark its Catalog. Anyone can set a cookie.
  Protection lives in `authorize`, never in the Toggle.
- **`authorize` is required and has no default.** It receives the request and the
  operation (`read` for GET, `write` for PUT and POST). It answers `true` or
  `{ identity }` to allow, `"forbidden"` for someone signed in who may not
  (`403`). Anything else, including `false` and `undefined`, is not
  authenticated (`401`). It is *not* consulted for a CORS preflight, because a
  preflight carries no credentials.
- **Editors sign in with a login of their own.** Build the check with
  `sessionCheck` over your authentication library's session for a login for
  Editors only, with your organisation's identity provider, so IT grants and
  withdraws the Editor role. Never use a customer login for editing: give the
  Editors' login its own sign-in address, cookie and session settings. End an
  Editor's session 10 hours after sign-in and check the role with the identity
  provider again at least every hour.
- **Keep the endpoints on the same site as your pages.** Browsers do not send a
  session cookie to another site.
- **Mark pages only for Editors.** `isEditingRequest(request, authorize)` marks
  only when the Toggle is set and the Editors' session may read, so a visitor
  who sets the Toggle gets unmarked pages.
- **`anyOf(...checks)`** composes checks: the first that allows wins.
  **`allowAll(condition)`** allows everything while `condition` is true, for
  local development only, and warns when it does.
- **The configuration endpoint publishes every other endpoint by design.**
  Anyone who may read it learns where everything is.
- **Deny writes to anyone who may not translate.** Gate reads too, unless your
  translations and page URLs are public.
- **All network input is validated and rebuilt** before it reaches your adapter:
  it never receives an undeclared field, an unlisted Locale, a Read-only Field, a
  Select value outside its options, or an object where a string belongs.
- **Cross-origin access is off unless configured**, by an explicit list of exact
  origins. There is no wildcard (building the handler with `*` throws). Cookies
  and credentials are a separate explicit choice. Every response to a listed
  origin names it, errors included, and every response declares
  `Vary: Origin`.
- **Stored usage URLs must be http or https, on the website's own origin or an
  origin listed in `cors.origins`**, checked where they enter. Tools that follow
  one should check again with `isHttpUrl`.
- **Text is only ever inserted into the page as text**, never as markup.
- **Cross-site request protection for writes.** Every write (PUT and POST)
  must be sent as `application/json`, which a cross-site HTML form cannot do
  without a preflight, and a write whose `Origin` is neither the website's own
  nor listed in your cross-origin policy is refused with `403` **before
  authorization runs**. "The website's own" is the origin of the request URL or
  of your base path, so a proxy that rewrites the URL is fine. A request with no
  `Origin` header (a server, a script) is allowed: it carries no ambient
  cookies to abuse. If a browser extension or a Storybook talks to your
  endpoints from its own origin, list that origin in `cors.origins`. Reads are not origin-checked; the
  cross-origin policy decides who may read the answer.
- **The highlighter injects one `<style>` element.** It never writes inline
  styles, but a page whose content security policy forbids inline `<style>`
  elements needs `style-src` to allow it for editing sessions.

## What marking does to your strings

These are properties of the approach, not defects.

- A marked string is **longer** than its visible text; length checks,
  truncation and `maxlength` see the marker.
- A marked string is **not equal** to its unmarked form: string comparison,
  `switch` on translated text and snapshot tests will differ.
- Marked text must never reach **emails, logs, analytics, search indexes,
  structured data or the document head**. `strip(text)` removes every marker.
- An accessible name built from a marked attribute contains the marker
  characters. Editing sessions are not production sessions, which is what the
  Toggle is for.
- Empty strings are marked too, so a missing translation is something an Editor
  can find and fill.
- Marking is memoised by Catalog object: treat a Catalog you have passed to
  `markCatalog` as immutable.

A marker is `U+2063 · version · key bytes · CRC-8 · U+2064`, each byte as two
variation-selector characters (`U+FE00`–`U+FE0F`): two invisible characters per
key byte plus a small constant. A damaged marker decodes to nothing rather than to
a wrong key.

## Entry points

Three audiences, three entries. Only the website entry carries a stability
promise; the editing-tool and Storybook entries change with the tools that
consume them, so pin an exact version if you build on them.

### `@intl-tms/core` (website)

| Group | Exports |
| --- | --- |
| Marker codec | `encode`, `decode`, `detect`, `strip` |
| Catalog | `markCatalog` |
| Toggle | `TOGGLE_COOKIE_NAME`, `TOGGLE_ON_VALUE` |
| Message classification | `tagNames`, `hasTags`, `isPlain`, `tagMismatch`, `isSharedKey`, `SHARED_NOTICE` |
| Configuration | `resolveConfig`, `ConfigError`, `PROTOCOL_VERSION`, `resolveEndpoint` |
| Wire helpers | `fieldText`, `writePatch`, `isEmptyPatch`, `conflictingColumns` |
| Usage helpers | `normalizeUrl`, `usageSignature`, `USAGE_REPORT_MAX_KEYS`, `USAGE_KEY_MAX_LENGTH`, `USAGE_TITLE_MAX_LENGTH`, `USAGE_URL_MAX_LENGTH` |
| Storage | `createMemoryAdapter`, `detectAdapterCapabilities`, `runAdapterConformance` |
| Handler | `createHandler`, `REQUEST_BODY_MAX_BYTES`, `PAIRING_BODY_MAX_BYTES`, `WRITE_VALUE_MAX_LENGTH` |
| Authorization | `sessionCheck`, `anyOf`, `allowAll`, `isEditingRequest`, `HELP_TEXT_MAX_LENGTH` |
| Pairing (Storybook sign-in) | `createPairing`, `createMemoryPairingStore`, `EDITING_TOKEN_HEADER`, `EDITING_TOKEN_PREFIX`, `EDITING_TOKEN_LIFETIME_MS`, `EDITING_TOKEN_RECHECK_MS`, `PAIRING_CODE_LIFETIME_MS`, `PAIRING_ALLOW_DELAY_MS`, `PAIRING_TEXT` |

### `@intl-tms/core/tools` (editing tools)

| Group | Exports |
| --- | --- |
| Scanner | `scan` |
| Highlighter | `createHighlighter`, `highlightSettings`, `DEFAULT_COLORS`, `DEFAULT_SCAN_ATTRIBUTES` |
| Picker | `openPicker`, `closePicker` |
| Editing session | `createSession` |
| Client | `createClient`, `DEFAULT_TIME_LIMIT_MS`, `USAGE_COOLDOWN_MS` |
| Locale | `resolveLocale` |
| Usage helpers | `aggregateUsage`, `isHttpUrl` |
| History | `readHistoryEntry` |
| Signing in | `readSignInDescriptor`, `readHelpText`, `isHelpText`, `HELP_TEXT_MAX_LENGTH` |
| Panel store | `createPanelStore` |
| Panel logic | `buildChanges`, `changedColumns`, `shouldRenderToolbar`, `resolveToolbarFilters`, `visibleLocales`, `hiddenErrors`, `usagePath`, `relativeTime`, `wordDiff`, `conflictNotice`, `explainSaveFailure`, `fieldText`, `PANEL_TEXT` |
| Shared rule | `isSharedKey`, `SHARED_NOTICE` |

### `@intl-tms/core/storybook` (Storybook addon)

| Group | Exports |
| --- | --- |
| Addon | `createStorybookAddon`, `EDIT_GLOBAL`, `STORYBOOK_TEXT`, `SIGN_IN_TEXT` |
| Built-in panel | `createPanelView`, `createLog`, `PANEL_CSS`, `PANEL_VIEW_TEXT` |

`createPanelView` is the addon's panel on its own: plain DOM over
`createPanelStore`, for a Host that wants a working panel without writing a
view. It is a session's sink directly, and it is laid out as the Extension's
panel: Translation, Page and Log tabs, and Settings behind a gear. Give it
`setMarkers` with what a scan found to fill the Page tab, `openMarker` and
`flash` to act on a row (a session's `openMarker` and `flashMarker` fit), a
`theme` to make Settings change something, and a `header` of your own for the
gear. The Log is every open, read and save, marked when something fails, with
Copy and Clear. `createLog` is that log, for a Host that wants to add entries
of its own.

The list of public names on each entry is pinned by a test.

## Configuration

```ts
resolveConfig({
  locales: ["en", "da", "es"],                 // required, ordered, at least one
  basePath: "https://app.example.com/api/tms", // absolute; required unless endpoints.values is given
  sourceLocale: "en",                          // optional; must be one of the locales
  endpoints: { values, usageReport, usageRead }, // optional overrides; key templates need {key}
  schema: {
    valueField: { type: "textarea" },          // "text" (default) | "textarea"; optional maxLengthField
    fields: [                                  // text | textarea | select | readonly (see Read-only fields)
      { type: "select", name: "status", required: true, options: [{ label: "Draft", value: "draft" }] },
    ],
    toolbar: { search: true, filters: [{ field: "status" }] },
  },
  colors: { highlight: "#7a5f45", active: "#4f3d2e" },  // the defaults; a website's own brand goes here
  scanAttributes: ["data-tooltip"],            // added to aria-label, alt, title, placeholder
});
```

The Locale list keeps its literal type, a Locale's row type is derived from the
Schema (a Select narrows to its option values), and an adapter typed for another
configuration is a compile error. Reserved Field names (`value`, `locale`,
`expected`, `fields`, `revision`) are rejected at boot.

## Not built yet

The baseline is complete. These improvements are specified but deliberately left
for later: lazy and excluded Catalog marking, batch writes,
atomic conflicts, a length limit on keys in the path, incremental and
time-sliced scanning, bulk read and prefetch,
request cancellation, server-side message guards, rate limits, the diagnostics
endpoint, localisable panel text, undo, per-row save state, and real-browser
tests. `DECISIONS.md` lists every choice made where the specification was silent.

## Development

```
npm test          # unit, contract, end-to-end and type-level tests
npm run typecheck # strict TypeScript, no unchecked index access
npm run lint      # eslint plus repository checks (platform imports, doc comments)
npm run build     # emits ESM and type declarations to dist/
npm run check     # all of the above
```

## License

[MIT](./LICENSE)
