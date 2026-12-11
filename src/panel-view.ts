// The built-in panel view: plain DOM over the headless panel store. It exists
// for Hosts that are configured in code and bring no view of their own. A Host
// with its own view binds the store directly and never loads this module.
//
// It is the Extension's Side Panel, built for a shadow root: three sections in
// a tab bar (Translation, Page, Log) and the Editor's own Settings behind an
// icon button. Rules for what it may say: the Extension's DESIGN.md.

import { SHARED_NOTICE, isSharedKey } from "./classification.js";
import type { FieldDef } from "./config.js";
import { PANEL_TEXT, conflictNotice, explainSaveFailure, hiddenErrors, relativeTime, resolveToolbarFilters, shouldRenderToolbar, usagePath, visibleLocales, wordDiff, type PanelWrite, type ResolvedFilter } from "./panel-logic.js";
import { languageName } from "./panel-language.js";
import { characterCount, lengthLimit } from "./panel-length.js";
import { createLog, LOG_EMPTY_TEXT, type Log } from "./panel-log.js";
import { createPanelStore, type HistoryLoad, type PanelConfig, type PanelHistory, type PanelState, type PersistOutcome } from "./panel-store.js";
import { THEMES, memoryTheme, type ThemeSetting } from "./panel-theme.js";
import type { SessionSink } from "./session.js";
import { isHttpUrl } from "./usage.js";
import { fieldText, type HistoryEntry, type HistoryQuery } from "./wire.js";

const list = (items: readonly string[]): string => items.join(", ");

/** The default English strings of the built-in panel view. Status text and notices that every view shares are the store's. */
export const PANEL_VIEW_TEXT = {
  placeholder: "Hold Alt (Option on a Mac) and click an outlined translation to edit it.",
  sharedBadge: "Shared",
  currentLocale: "shown now",
  sourceLocale: "source",
  dirtyCue: "edited",
  emptyCue: "empty",
  translationsTitle: "Translations",
  /** The count beside the Translations heading. Empty is a normal state, so it is said plainly. */
  localeCount: (total: number, empty: number) => `${total} ${total === 1 ? "language" : "languages"}${empty > 0 ? ` · ${empty} empty` : ""}`,
  searchPlaceholder: "Search locale or value…",
  searchLabel: "Search locales",
  /** Which Locales are shown. The Editor's choice, so it is offered whatever the Schema declares. */
  languages: "Languages",
  languagesAll: (total: number) => `all ${total}`,
  languagesSome: (shown: number, total: number) => `${shown} of ${total}`,
  languagesSearch: "Filter languages…",
  languagesSearchLabel: "Filter the language list",
  languagesSetAll: (total: number) => `All ${total}`,
  languagesSetNone: "None",
  languagesSetEmpty: (count: number) => `Empty ${count}`,
  languagesSetEdited: (count: number) => `Edited ${count}`,
  languagesShown: (shown: number, hidden: number) => `${shown} shown · ${hidden} hidden`,
  /** Why the Current Locale's checkbox cannot be cleared. */
  languagesPinned: "Always shown: it is the language the story is rendered in",
  filterAll: "All",
  selectNone: "Select…",
  required: "Required. Save is blocked.",
  /** Marks a required Field on its label. The word is for anything that cannot see the mark. */
  requiredMark: "*",
  requiredMarkLabel: "required",
  /** A Read-only Field the website has no value for. */
  emptyValue: "—",
  /** Under a translation the website gives a length limit. Over it, Save still works: the Editor decides. */
  lengthCount: (count: number, limit: number) => `${count} / ${limit} characters`,
  lengthOver: (count: number, limit: number) => `${count} / ${limit} characters, ${count - limit} over the limit`,
  valueLabel: (language: string) => `${language} translation`,
  fieldLabel: (language: string, label: string) => `${language} ${label}`,
  hintRequired: (locales: readonly string[]) => `Required field empty in hidden locale(s): ${list(locales)}`,
  hintTags: (locales: readonly string[]) => `Tags do not match the source in hidden locale(s): ${list(locales)}`,
  hintJoin: " · ",
  save: "Save all",
  cancel: "Cancel",
  usedOnTitle: "Used on",
  usedOnLoading: "Loading…",
  usedOnFailed: "Couldn’t load usage",
  usedOnNone: "No pages recorded yet.",
  usedOnCount: (count: number) => `×${count}`,
  usedOnNewTab: "↗ new tab",
  /** History: what the website recorded. Nothing here is claimed unless the website says it. */
  historyTitle: "History",
  historyLoading: "Loading history…",
  historyFailed: "Couldn’t load history",
  historyRetry: "Try again",
  historyNone: "No changes recorded yet",
  /** The summary under the key: the newest change, and who made it when the website says. */
  historyChanged: (when: string, by: string | undefined) => `Changed ${when}${by === undefined ? "" : ` by ${by}`}`,
  historyCount: (count: number, more: boolean) => `${count}${more ? "+" : ""} ${count === 1 && !more ? "version" : "versions"}`,
  historyView: "View",
  historyClose: "Close history",
  historyCloseMark: "×",
  historyLanguage: "Language",
  historyAllLanguages: "All languages",
  historyCompared: "Compared with now",
  historyCurrent: "Current",
  historyBy: (name: string) => `by ${name}`,
  historyRestore: "Restore",
  historyRestoreLabel: (language: string, when: string) => `Put the ${language} version from ${when} into the draft`,
  historyMore: "Show older",
  historyMoreFailed: "Couldn’t load older changes. Try again",
  historyFieldsJoin: " · ",
  hiddenTooltip: (attribute: string, key: string) => `${attribute} · ${key}`,
  /** The panel's sections, and the Editor's own Settings beside them. */
  tabs: {
    label: "Panel sections",
    translation: "Translation",
    page: "Page",
    log: "Log",
    settings: "Settings",
    /** Why the Log tab is marked. */
    logFlagged: "something failed",
  },
  /** Settings: the Editor's own preferences. */
  settings: {
    theme: "Theme",
    themes: { light: "Light", dark: "Dark", device: "Device" },
    themeHint: "Device follows your system's light or dark setting.",
  },
  /**
   * The Page list: every marked translation the page is holding. Everything
   * here is derived from the scan and the panel's own drafts — nothing is read
   * from the website.
   */
  page: {
    urlLabel: "The page being edited",
    unsaved: (count: number) => `${count} unsaved`,
    scopeLabel: "Which translations to show",
    scopeAll: (count: number) => `All ${count}`,
    scopeUnsaved: (count: number) => `Unsaved ${count}`,
    searchPlaceholder: "Search text or key…",
    searchLabel: "Search translations on this page",
    sortLabel: "Sort",
    sortPage: "Page order",
    sortKey: "By key",
    groupVisible: "Visible on the page",
    groupHidden: "Not visible",
    /** On the dot that marks a key with unsaved edits, for anything that cannot see it. */
    unsavedMark: "unsaved edits",
    none: "Nothing marked here yet. Switch edit mode on, or render a story with translations.",
    noMatch: "No translation here matches that.",
    footer: "Point at a row to find it, click to edit it. A dot means unsaved edits.",
  },
  /** The Log and what is logged in it. */
  diagnostics: {
    copy: "Copy",
    clear: "Clear",
    copied: "Copied",
    copyFailed: "Copy failed",
    empty: LOG_EMPTY_TEXT,
    config: (locales: readonly string[], sourceLocale: string | undefined, hasSchema: boolean) =>
      `languages: ${locales.length > 0 ? list(locales) : "(none)"}; source: ${sourceLocale ?? "(unset)"}; schema: ${hasSchema ? "yes" : "no"}`,
    open: (key: string, locale: string) => `${key} (${locale})`,
    unconfiguredLocale: (locale: string, locales: readonly string[]) => `the Current Locale is "${locale}", which is not one of the configured languages [${list(locales)}]`,
    unconfiguredLocaleDetail: "A save for this Locale is refused. Render in a configured Locale, or add this one to the configured languages.",
    values: (key: string, locales: readonly string[]) => `${key} -> ${locales.length > 0 ? list(locales) : "(no stored rows)"}`,
    valuesFailed: (key: string) => `${key} READ FAILED -- the panel is showing the on-page value only`,
    saveSent: (key: string) => `PUT ${key}`,
    history: (key: string, count: number) => `${key} -> ${count} ${count === 1 ? "entry" : "entries"}`,
    historyFailed: (key: string) => `${key} HISTORY FAILED`,
    saved: "saved",
    refused: "refused: changed elsewhere",
    failed: "FAILED",
    threw: "THREW",
  },
} as const;

/** One marked translation the page is holding, as the Page list shows it. */
export interface PanelMarker {
  /** Stable across rescans for as long as the element survives. */
  id: string;
  key: string;
  /** The text with every Marker removed. */
  value: string;
  /** The attribute that holds it, for a translation that is not the text of an element. */
  attribute?: string;
}

/** What {@link createPanelView} is built from. */
export interface PanelViewOptions {
  /** The element the view renders into. Everything in it is replaced. */
  container: HTMLElement;
  /** Saves a key's writes. Resolves with the result, or with nothing when there was no answer at all. */
  save: (key: string, writes: Record<string, PanelWrite>) => Promise<PersistOutcome | undefined>;
  /**
   * Loads one page of a key's history. Resolves with the page, or with nothing
   * when there was no answer. Without it, or when the website serves no
   * history, the panel shows no History section.
   */
  history?: (key: string, query: HistoryQuery) => Promise<HistoryLoad | undefined>;
  /** Follows a "Used on" address. Without it the addresses are listed and do nothing. */
  navigate?: (url: string) => void;
  /** Finds a marked translation on the page, by its id. */
  flash?: (id: string) => void;
  /** Opens a marked translation for editing, by its id, as if it had been clicked. */
  openMarker?: (id: string) => void;
  /** The clock used for "last seen" times. */
  now?: () => number;
  /** The diagnostic log. Defaults to a new one. */
  log?: Log;
  /** Where Copy puts the log. Defaults to the browser's clipboard. */
  clipboard?: { writeText(text: string): Promise<void> };
  /** The origin of the page being edited, when known, so a "Used on" address that leads elsewhere can say so. */
  site?: () => string | undefined;
  /** The Editor's theme, which Settings shows and changes. Defaults to one held in memory that styles nothing. */
  theme?: ThemeSetting;
  /**
   * The Host's own header, where the Settings button is put first. Without
   * one, the view draws a header of its own above the tab bar.
   */
  header?: HTMLElement;
}

/** The view's inbound calls: an editing session's sink, plus the configuration, the page's markers and a notice line. */
export interface PanelView extends SessionSink {
  /** The parts of the served configuration the panel uses. May arrive at any time, or never. */
  setConfig(config: PanelConfig): void;
  /** Everything the page's last scan found, in page order, and the address it was found at when there is one. */
  setMarkers(items: readonly PanelMarker[], url?: string): void;
  /** Shows one line above the sections, for what an Editor must know and no status covers. Nothing hides it. */
  setNotice(text: string | undefined): void;
  /** Logs something that went wrong outside the view, such as a configuration that would not load, and marks the Log tab. */
  logFailure(channel: string, text: string, detail?: string): void;
}

type Control = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

/** The panel's three sections for the work. */
type TabName = "translation" | "page" | "log";

/** What is on screen: one of the sections, or the Editor's own settings. */
type Section = TabName | "settings";

/** Which of the page's translations the Page list shows. */
type PageScope = "all" | "unsaved";

/** The order of the Page list: the order the page holds them in, or by key. */
type PageSort = "page" | "key";

const TAB_ORDER: readonly TabName[] = ["translation", "page", "log"];

const VALUE = "value";

const SVG = "http://www.w3.org/2000/svg";

const isElement = (value: unknown): value is HTMLElement => typeof value === "object" && value !== null && "dataset" in value;

/**
 * Creates the built-in panel view in `container` and returns its inbound calls.
 *
 * The view is a thin layer over the panel store, which owns the selection, the
 * draft and baseline, the save diff, validation, conflicts, row order and
 * status text. What the view owns is repainting without disturbing someone who
 * is typing: its own state is which section is on screen, the toolbar's and
 * the Page list's narrowing, and which control has focus during a repaint.
 *
 * Everything from a website, a store or a configuration is inserted as text,
 * and a control is found by walking the rendered controls and comparing their
 * data, never by composing a selector from a Locale code or a Field name. It
 * brings no styles: pair it with the built-in stylesheet or your own.
 */
export function createPanelView(options: PanelViewOptions): PanelView {
  const { container } = options;
  const document = container.ownerDocument;
  const now = options.now ?? (() => Date.now());
  const log = options.log ?? createLog();
  const theme = options.theme ?? memoryTheme();
  const TEXT = PANEL_VIEW_TEXT;
  const TABS = TEXT.tabs;
  const PAGE = TEXT.page;
  const SETTINGS = TEXT.settings;
  const DIAGNOSTICS = TEXT.diagnostics;
  let ids = 0;
  const nextId = () => `tms-${++ids}`;

  // View state: never reaches the store, a draft, a save or a validation.
  let search = "";
  let selected: Record<string, string> = {};
  let filters: ResolvedFilter[] = [];
  /**
   * The Locales the Editor chose to see, or undefined for all of them. Unlike
   * the search and the Schema's filters it is NOT cleared when another key
   * opens: an Editor who narrowed to two languages means it for the work, not
   * for one translation.
   */
  let chosen: Set<string> | undefined;
  let languageSearch = "";
  /** What is on screen. Never reset: a key opening is not a reason to leave the Page list. */
  let tab: Section = "translation";
  /** The last section shown: where closing Settings returns, and the tab bar's stop while Settings is open. */
  let lastSection: TabName = "translation";
  /** Something failed while another section was on screen: the Log tab says so until it is read. */
  let flagged = false;
  /** The Page list's own narrowing, which is about the page and so survives a key opening. */
  let pageSearch = "";
  let pageScope: PageScope = "all";
  let pageSort: PageSort = "page";
  /** What the page's last scan found, and where. Empty until a scan is reported. */
  let markers: readonly PanelMarker[] = [];
  let markersUrl: string | undefined;

  function element<K extends keyof HTMLElementTagNameMap>(tag: K, role?: string, text?: string): HTMLElementTagNameMap[K] {
    const created = document.createElement(tag);
    if (role !== undefined) created.dataset.role = role;
    if (text !== undefined) created.textContent = text;
    return created;
  }

  /** A gear, drawn in the text colour. Decorative: the button carrying it is labelled. Shape after Lucide's "settings" (ISC). */
  function gearIcon(): SVGSVGElement {
    const svg = document.createElementNS(SVG, "svg");
    for (const [name, value] of Object.entries({
      viewBox: "0 0 24 24",
      width: "16",
      height: "16",
      fill: "none",
      stroke: "currentColor",
      "stroke-width": "1.75",
      "stroke-linecap": "round",
      "stroke-linejoin": "round",
      "aria-hidden": "true",
      focusable: "false",
    }))
      svg.setAttribute(name, value);
    const path = document.createElementNS(SVG, "path");
    path.setAttribute(
      "d",
      "M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z",
    );
    const circle = document.createElementNS(SVG, "circle");
    for (const [name, value] of Object.entries({ cx: "12", cy: "12", r: "3" })) circle.setAttribute(name, value);
    svg.append(path, circle);
    return svg;
  }

  /** The focused element as the view's own tree sees it: inside a shadow root the document only names the host. */
  function focusedElement(): Element | null {
    const root = container.getRootNode();
    return "activeElement" in root ? (root as Document | ShadowRoot).activeElement : document.activeElement;
  }

  // ---------------------------------------------------------------------
  // Saving: the one seam that sees both the store's writes and the answer.
  // ---------------------------------------------------------------------

  // Something failed. The Editor is told where to look rather than being moved
  // there: a failed save is read beside the draft that caused it.
  const failure = (): void => {
    if (tab === "log") return;
    flagged = true;
    paintTabs();
  };

  async function persist(changes: Record<string, PanelWrite>): Promise<PersistOutcome | undefined> {
    const savedKey = store.getState().selection?.key ?? "";
    log.add("save", DIAGNOSTICS.saveSent(savedKey), JSON.stringify(changes, null, 2));
    let outcome: PersistOutcome | undefined;
    try {
      outcome = await options.save(savedKey, changes);
    } catch (error) {
      log.add("save", DIAGNOSTICS.threw, error instanceof Error ? error.message : String(error));
      failure();
      // The store owns the connection-error status; swallowing the throw would change what the Editor sees.
      throw error;
    }
    const detail = outcome === undefined ? "(no reply)" : JSON.stringify(outcome, null, 2);
    const why = explainSaveFailure(outcome);
    if (outcome?.ok === true) {
      log.add("save", DIAGNOSTICS.saved, detail);
    } else if (why === undefined) {
      // A Write conflict is the website's answer, shown beside the draft. It is not a failure.
      log.add("save", DIAGNOSTICS.refused, detail);
    } else {
      log.add("save", DIAGNOSTICS.failed, detail);
      log.add("why", why);
      failure();
    }
    return outcome;
  }

  async function loadHistory(key: string, query: HistoryQuery): Promise<HistoryLoad | undefined> {
    let load: HistoryLoad | undefined;
    try {
      load = await options.history!(key, query);
    } catch (error) {
      log.add("history", DIAGNOSTICS.historyFailed(key), error instanceof Error ? error.message : String(error));
      failure();
      throw error;
    }
    if (load === undefined || load.error === true) {
      log.add("history", DIAGNOSTICS.historyFailed(key));
      failure();
    } else {
      log.add("history", DIAGNOSTICS.history(key, load.entries.length));
    }
    return load;
  }

  const store = createPanelStore(options.history === undefined ? { persist } : { persist, loadHistory });

  // ---------------------------------------------------------------------
  // Skeleton: built once. Repaints fill it.
  // ---------------------------------------------------------------------

  /*
   * Settings are about the Editor, not the page, so they are not a section in
   * the bar: an icon button in the header's corner opens them in place of the
   * current section, and closing them returns to it.
   */
  const settingsButton = element("button", "settings-button");
  settingsButton.type = "button";
  settingsButton.className = "icon-button";
  settingsButton.setAttribute("aria-label", TABS.settings);
  settingsButton.title = TABS.settings;
  settingsButton.append(gearIcon());
  settingsButton.addEventListener("click", () => show(tab === "settings" ? lastSection : "settings"));

  // The Host's header when it has one, so the panel has one header and not two.
  let ownHeader: HTMLElement | undefined;
  if (options.header === undefined) {
    ownHeader = element("header");
    ownHeader.className = "panel-header";
    ownHeader.append(settingsButton);
  } else {
    options.header.prepend(settingsButton);
  }

  /*
   * The tab bar. Three buttons and three panes: a tab is a disclosure that
   * remembers, so the panel can be scrolled to a Field without losing the Page
   * list's place, and nothing is ever stacked below the editor off screen.
   */
  const tabs = element("div", "tabs");
  tabs.className = "tabs";
  tabs.setAttribute("role", "tablist");
  tabs.setAttribute("aria-label", TABS.label);

  function buildTab(name: TabName, label: string): HTMLButtonElement {
    const button = element("button", "tab");
    button.type = "button";
    button.className = "tab";
    button.id = nextId();
    button.dataset.tab = name;
    button.setAttribute("role", "tab");
    button.append(element("span", "tab-label", label));
    button.addEventListener("click", () => show(name));
    return button;
  }

  const translationTab = buildTab("translation", TABS.translation);
  const pageTab = buildTab("page", TABS.page);
  // How many translations the page is holding: the one number the bar carries.
  const pageTabCount = element("span", "tab-count");
  pageTabCount.className = "tab-count";
  pageTabCount.hidden = true;
  pageTab.append(pageTabCount);
  const logTab = buildTab("log", TABS.log);
  tabs.append(translationTab, pageTab, logTab);

  // A tablist is one stop: the arrows move between the tabs, not the Tab key.
  tabs.addEventListener("keydown", (event) => {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    const next = TAB_ORDER[(TAB_ORDER.indexOf(lastSection) + step + TAB_ORDER.length) % TAB_ORDER.length];
    if (next === undefined) return;
    show(next);
    buttonOf(next).focus();
  });

  // What an Editor must know whichever section is on screen.
  const notice = element("p", "notice");
  notice.className = "notice";
  notice.setAttribute("role", "status");
  notice.hidden = true;

  const editor = element("section", "editor");
  editor.className = "editor";
  const placeholder = element("p", "placeholder", TEXT.placeholder);
  placeholder.className = "placeholder";
  const selection = element("div", "selection");
  selection.hidden = true;

  const title = element("h2", "title");
  // The key and what is true of the key share one line, and wrap together.
  const keyLine = element("div", "key-line");
  keyLine.className = "key-line";
  const key = element("code", "key");
  const sharedBadge = element("span", "shared-badge", TEXT.sharedBadge);
  sharedBadge.hidden = true;
  keyLine.append(key, sharedBadge);

  // Two quiet asides under the key: why it is Shared, and what the Developer said about it.
  const sharedNotice = element("p", "shared-notice", SHARED_NOTICE);
  sharedNotice.className = "aside";
  sharedNotice.hidden = true;
  const description = element("p", "description");
  description.className = "aside";
  description.hidden = true;
  // Names the editable part and counts it, so the rows below are never a bare list.
  const section = element("div", "section");
  section.className = "section";
  const sectionCount = element("span", "locale-count");
  section.append(element("h3", undefined, TEXT.translationsTitle), sectionCount);

  /*
   * Which Locales are shown. Built once and refilled, like the rows: it is a
   * native disclosure so the keyboard works without a line of positioning code.
   */
  const picker = element("details", "picker");
  picker.className = "picker";
  const pickerTrigger = element("summary", "picker-trigger");
  pickerTrigger.className = "picker-trigger";
  const pickerCount = element("span", "picker-count");
  pickerTrigger.append(element("span", "picker-title", TEXT.languages), pickerCount);
  const pickerSearch = element("input", "picker-search");
  pickerSearch.type = "search";
  pickerSearch.placeholder = TEXT.languagesSearch;
  pickerSearch.setAttribute("aria-label", TEXT.languagesSearchLabel);
  const pickerSets = element("div", "picker-sets");
  pickerSets.className = "picker-sets";
  const pickerList = element("div", "picker-list");
  pickerList.className = "picker-list";
  const pickerSummary = element("p", "picker-summary");
  pickerSummary.className = "picker-foot";
  const pickerBody = element("div");
  pickerBody.className = "picker-body";
  pickerBody.append(pickerSearch, pickerSets, pickerList, pickerSummary);
  picker.append(pickerTrigger, pickerBody);

  pickerSearch.addEventListener("input", () => {
    languageSearch = pickerSearch.value;
    paintPicker();
  });

  /** Closes the list and forgets what was typed into it: it narrows the list, not the panel. */
  function closePicker(): void {
    if (!picker.open) return;
    picker.open = false;
    languageSearch = "";
    pickerSearch.value = "";
    paintPicker();
  }

  // A disclosure stays open until its own summary is clicked again, which is
  // wrong for something that floats over the rows: a click anywhere else means
  // the Editor is done with it. Captured, so a handler that stops propagation
  // cannot leave the list hanging open. The path is read rather than the
  // target, which a shadow root retargets to its host.
  const onPointerDown = (event: Event): void => {
    if (!container.isConnected) {
      // The view was taken away: nothing is left to close.
      document.removeEventListener("pointerdown", onPointerDown, true);
      return;
    }
    if (event.composedPath().includes(picker)) return;
    closePicker();
  };
  document.addEventListener("pointerdown", onPointerDown, true);

  // Escape is a dialog's, not a disclosure's, so it is wired by hand. Focus
  // goes back to the trigger, or it would be left on a removed element.
  picker.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !picker.open) return;
    event.stopPropagation();
    closePicker();
    pickerTrigger.focus();
  });

  const toolbar = element("div", "toolbar");
  toolbar.className = "toolbar";
  const toolbarHint = element("p", "toolbar-hint");
  toolbarHint.className = "hint";
  const rows = element("div", "rows");
  rows.className = "rows";

  const actions = element("div");
  actions.className = "actions";
  const saveButton = element("button", "save", TEXT.save);
  saveButton.type = "button";
  saveButton.className = "primary";
  const cancelButton = element("button", "cancel", TEXT.cancel);
  cancelButton.type = "button";
  // Cancel first, Save last: the order they are read in is the order they are reached in.
  actions.append(cancelButton, saveButton);

  const status = element("p", "status");
  status.className = "status";
  status.setAttribute("role", "status");

  const usedOn = element("section", "used-on");
  usedOn.className = "used-on";
  const usedOnBody = element("div", "used-on-body");
  usedOn.append(element("h3", undefined, TEXT.usedOnTitle), usedOnBody);

  /*
   * History: one line under the key says when the text last changed, and opens
   * every version in a sheet over the panel. The line needs the newest version,
   * so a key's history is asked for as soon as the key opens.
   */
  const historySummary = element("button", "history-summary");
  historySummary.type = "button";
  historySummary.className = "history-summary";
  historySummary.hidden = true;
  historySummary.addEventListener("click", () => {
    if (store.getState().history.status === "error" && store.getState().history.entries.length === 0) store.loadHistory();
    else openSheet();
  });

  const historyScrim = element("div", "history-scrim");
  historyScrim.className = "history-scrim";
  historyScrim.hidden = true;
  historyScrim.addEventListener("click", () => closeSheet());
  const historySheet = element("div", "history-sheet");
  historySheet.className = "history-sheet";
  historySheet.hidden = true;
  historySheet.setAttribute("role", "dialog");
  historySheet.setAttribute("aria-modal", "true");
  const historyHead = element("div");
  historyHead.className = "history-head";
  const historyTitle = element("h2", "history-title", TEXT.historyTitle);
  historyTitle.id = nextId();
  historySheet.setAttribute("aria-labelledby", historyTitle.id);
  const historyKey = element("code", "history-key");
  const historyClose = element("button", "history-close", TEXT.historyCloseMark);
  historyClose.type = "button";
  historyClose.setAttribute("aria-label", TEXT.historyClose);
  historyClose.addEventListener("click", () => closeSheet());
  historyHead.append(historyTitle, historyKey, historyClose);
  const historyFilterRow = element("div");
  historyFilterRow.className = "history-filter-row";
  const historyFilter = element("select", "history-filter");
  historyFilter.id = nextId();
  const historyFilterLabel = element("label", "history-filter-label", TEXT.historyLanguage);
  historyFilterLabel.htmlFor = historyFilter.id;
  historyFilterRow.append(historyFilterLabel, historyFilter);
  historyFilter.addEventListener("change", () => {
    historyLocale = historyFilter.value;
    paintHistory();
  });
  const historyBody = element("div", "history-body");
  historyBody.className = "history-body";
  historySheet.append(historyHead, historyFilterRow, historyBody);
  historySheet.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    closeSheet();
  });
  /** The language the sheet shows; empty for all of them. */
  let historyLocale = "";
  let sheetOpen = false;

  selection.append(title, keyLine, historySummary, sharedNotice, description, section, toolbar, toolbarHint, rows, actions, status, usedOn);
  editor.append(placeholder, selection);

  /*
   * The Page pane: the address being edited, what to show of it, and one row
   * per Marker. Everything in it is derived from the scan and from the panel's
   * own drafts, so it costs no request and can never be out of step with the
   * page.
   */
  const page = element("section", "page");
  page.className = "page";

  const pageHead = element("div");
  pageHead.className = "page-head";
  const pageUrl = element("code", "page-url");
  pageUrl.className = "page-url";
  pageUrl.setAttribute("aria-label", PAGE.urlLabel);
  const pageUnsaved = element("span", "page-unsaved");
  pageUnsaved.className = "page-unsaved";
  pageUnsaved.hidden = true;
  pageHead.append(pageUrl, pageUnsaved);

  const pageTools = element("div");
  pageTools.className = "page-tools";
  const pageScopes = element("div", "page-scopes");
  pageScopes.className = "page-scopes";
  pageScopes.setAttribute("role", "group");
  pageScopes.setAttribute("aria-label", PAGE.scopeLabel);

  function buildScope(name: PageScope): HTMLButtonElement {
    const button = element("button", "page-scope");
    button.type = "button";
    button.className = "page-scope";
    button.dataset.scope = name;
    button.addEventListener("click", () => {
      pageScope = name;
      paintPage();
    });
    return button;
  }

  const scopeAll = buildScope("all");
  const scopeUnsaved = buildScope("unsaved");
  pageScopes.append(scopeAll, scopeUnsaved);

  // One bordered group: a box to type in, and the order as its trailing addon.
  const pageFind = element("div");
  pageFind.className = "page-find";
  const pageSearchBox = element("input", "page-search");
  pageSearchBox.type = "search";
  pageSearchBox.placeholder = PAGE.searchPlaceholder;
  pageSearchBox.setAttribute("aria-label", PAGE.searchLabel);
  pageSearchBox.addEventListener("input", () => {
    pageSearch = pageSearchBox.value;
    paintPage();
  });
  const pageSortBox = element("select", "page-sort");
  pageSortBox.className = "page-sort";
  pageSortBox.setAttribute("aria-label", PAGE.sortLabel);
  for (const [value, label] of [
    ["page", PAGE.sortPage],
    ["key", PAGE.sortKey],
  ] as [PageSort, string][]) {
    const option = element("option", undefined, label);
    option.value = value;
    pageSortBox.append(option);
  }
  pageSortBox.addEventListener("change", () => {
    pageSort = pageSortBox.value === "key" ? "key" : "page";
    paintPage();
  });
  pageFind.append(pageSearchBox, pageSortBox);
  pageTools.append(pageScopes, pageFind);

  const pageList = element("div", "page-list");
  pageList.className = "page-list";
  const pageFoot = element("p", "page-foot", PAGE.footer);
  pageFoot.className = "page-foot";
  page.append(pageHead, pageTools, pageList, pageFoot);

  const logSection = element("section", "diagnostics");
  logSection.className = "log-pane";
  const copyButton = element("button", "copy", DIAGNOSTICS.copy);
  copyButton.type = "button";
  const clearButton = element("button", "clear", DIAGNOSTICS.clear);
  clearButton.type = "button";
  const logButtons = element("div");
  logButtons.className = "log-actions";
  logButtons.append(copyButton, clearButton);
  const logPane = element("pre", "log");
  logPane.tabIndex = 0;
  logSection.append(logButtons, logPane);

  /*
   * Settings: the Editor's own preferences, nothing about the website. Each is
   * a group of real radio buttons, drawn as one segmented control.
   */
  const settings = element("section", "settings");
  settings.className = "settings-pane";
  settings.id = nextId();
  const settingsTitleId = nextId();
  const settingsTitle = element("h2", "settings-title", TABS.settings);
  settingsTitle.className = "settings-title";
  settingsTitle.id = settingsTitleId;
  settings.setAttribute("aria-labelledby", settingsTitleId);
  settingsButton.setAttribute("aria-controls", settings.id);
  const themeGroup = element("fieldset", "theme");
  themeGroup.className = "setting";
  const themeHintId = nextId();
  themeGroup.setAttribute("aria-describedby", themeHintId);
  const themeLegend = element("legend", undefined, SETTINGS.theme);
  themeLegend.className = "setting-label";
  const themeChoices = element("div");
  themeChoices.className = "segmented";
  const themeName = nextId();
  const themeRadios = THEMES.map((value) => {
    const label = element("label", "theme-choice");
    label.className = "segment";
    const radio = element("input", "theme-radio");
    radio.type = "radio";
    radio.name = themeName;
    radio.value = value;
    radio.addEventListener("change", () => {
      if (radio.checked) theme.set(value);
    });
    label.append(radio, element("span", undefined, SETTINGS.themes[value]));
    themeChoices.append(label);
    return radio;
  });
  const themeHint = element("p", "theme-hint", SETTINGS.themeHint);
  themeHint.className = "setting-hint";
  themeHint.id = themeHintId;
  themeGroup.append(themeLegend, themeChoices, themeHint);
  settings.append(settingsTitle, themeGroup);

  /** Checks the stored choice. Changing it here or in another window both arrive this way. */
  function paintSettings(): void {
    const current = theme.get();
    for (const radio of themeRadios) radio.checked = radio.value === current;
  }
  theme.subscribe(paintSettings);

  const panes: readonly [TabName, HTMLElement][] = [
    ["translation", editor],
    ["page", page],
    ["log", logSection],
  ];
  const buttons: readonly [TabName, HTMLButtonElement][] = [
    ["translation", translationTab],
    ["page", pageTab],
    ["log", logTab],
  ];
  const buttonOf = (name: TabName): HTMLButtonElement => buttons.find(([candidate]) => candidate === name)?.[1] ?? translationTab;

  for (const [name, pane] of panes) {
    pane.id = nextId();
    pane.setAttribute("role", "tabpanel");
    pane.setAttribute("aria-labelledby", buttonOf(name).id);
    buttonOf(name).setAttribute("aria-controls", pane.id);
  }

  /** Brings a section on screen. Reading the Log is what clears its mark. */
  function show(next: Section): void {
    tab = next;
    if (next !== "settings") lastSection = next;
    if (next === "log") flagged = false;
    paintTabs();
    // The Page list counts drafts, which change on every keystroke: it is built
    // when it comes on screen rather than under the Editor's hands.
    if (next === "page") paintPage();
  }

  /** Which tab is current, which pane is on screen, and whether the Log is marked. */
  function paintTabs(): void {
    for (const [name, button] of buttons) {
      const current = name === tab;
      button.dataset.current = String(current);
      button.setAttribute("aria-selected", String(current));
      // A tablist is one stop in the Tab order; the arrows move inside it. While
      // Settings is open no tab is current, so the last section keeps the stop.
      button.tabIndex = name === lastSection ? 0 : -1;
    }
    settingsButton.setAttribute("aria-expanded", String(tab === "settings"));
    settingsButton.dataset.current = String(tab === "settings");
    settings.hidden = tab !== "settings";
    logTab.dataset.flagged = String(flagged);
    if (flagged) logTab.title = TABS.logFlagged;
    else logTab.removeAttribute("title");
    for (const [name, pane] of panes) pane.hidden = name !== tab;
  }

  container.replaceChildren(...(ownHeader === undefined ? [] : [ownHeader]), tabs, notice, editor, page, logSection, settings, historyScrim, historySheet);

  // ---------------------------------------------------------------------
  // Rows
  // ---------------------------------------------------------------------

  const controls = (): Control[] => [...rows.querySelectorAll<Control>('[data-role="control"]')];
  const findControl = (locale: string, column: string) => controls().find((control) => control.dataset.locale === locale && control.dataset.column === column);

  /**
   * Pushes every rendered control into the store. The store is the single
   * source of truth and the rendered controls are only its visible slice, so
   * this runs before any repaint that could otherwise drop typed text. A
   * control that shows what the store already holds is left alone: harvesting
   * must never turn something the Editor did not type into an edit.
   */
  function harvest(): void {
    for (const control of controls()) {
      const { locale, column } = control.dataset;
      if (locale === undefined || column === undefined) continue;
      if (control.value === fieldText(store.getState().draft[locale]?.[column])) continue;
      if (column === VALUE) store.editValue(locale, control.value);
      else store.editField(locale, column, control.value);
    }
  }

  function push(control: Control): void {
    const { locale, column } = control.dataset;
    if (locale === undefined || column === undefined) return;
    if (column === VALUE) store.editValue(locale, control.value);
    else store.editField(locale, column, control.value);
    // Never a full repaint on a keystroke: focus would leave the control mid-word.
    paintGuard();
  }

  function describe(control: Control, ...notes: HTMLElement[]): void {
    control.setAttribute("aria-describedby", notes.map((note) => note.id).join(" "));
  }

  function note(role: string, column: string, className: string): HTMLElement {
    const created = element("p", role);
    created.id = nextId();
    created.dataset.column = column;
    created.className = className;
    created.hidden = true;
    return created;
  }

  function fieldControl(field: Exclude<FieldDef, { type: "readonly" }>, text: string): Control {
    if (field.type === "select") {
      const select = element("select");
      const none = element("option", undefined, TEXT.selectNone);
      none.value = "";
      select.append(none);
      for (const choice of field.options) {
        const option = element("option", undefined, choice.label);
        option.value = choice.value;
        select.append(option);
      }
      if (text !== "" && !field.options.some((choice) => choice.value === text)) {
        // A stored value outside the declared options is kept, so showing the row never changes it.
        const stray = element("option", undefined, text);
        stray.value = text;
        select.append(stray);
      }
      select.value = text;
      return select;
    }
    if (field.type === "textarea") {
      const area = element("textarea");
      area.rows = 2;
      area.value = text;
      return area;
    }
    const input = element("input");
    input.type = "text";
    input.value = text;
    return input;
  }

  /**
   * One Locale: a label line, then one bordered group holding every control.
   *
   * The label line is outside the group so the group contains nothing but
   * things you type in, which is what lets the group's own border read as the
   * input's border. A Field's label is an addon on the left of its own row
   * rather than a block above it; at 360px that is the difference between a
   * Schema of four Fields being readable and not.
   */
  function buildRow(state: PanelState, locale: string): HTMLElement {
    const draft = state.draft[locale];
    // Shown in words, with the code beside it: the code is what an Editor compares against a configuration.
    const language = languageName(locale);
    const row = element("div", "row");
    row.className = "row";
    row.dataset.locale = locale;
    const current = locale === state.selection?.locale;
    row.dataset.current = String(current);

    const head = element("div");
    head.className = "row-head";
    head.append(element("span", "language", language), element("code", "locale", locale));
    // The Source Locale is marked and nothing more: its row is as editable as any other.
    if (current) head.append(element("span", "current-cue", TEXT.currentLocale));
    else if (locale === state.sourceLocale) head.append(element("span", "source-cue", TEXT.sourceLocale));
    // Both cues are rendered and toggled by the guard, so typing never rebuilds the row.
    const emptyCue = element("span", "empty-cue", TEXT.emptyCue);
    emptyCue.hidden = true;
    const dirtyCue = element("span", "dirty-cue", TEXT.dirtyCue);
    dirtyCue.hidden = true;
    head.append(emptyCue, dirtyCue);
    row.append(head);

    const group = element("div", "group");
    group.className = "group";

    const multiline = state.schema?.valueField?.type === "textarea";
    const value = multiline ? element("textarea") : element("input");
    if (multiline) (value as HTMLTextAreaElement).rows = 2;
    else (value as HTMLInputElement).type = "text";
    value.value = fieldText(draft?.[VALUE]);
    value.dataset.role = "control";
    value.dataset.locale = locale;
    value.dataset.column = VALUE;
    value.setAttribute("aria-label", TEXT.valueLabel(language));
    // Always rendered, hidden while empty, so they can be filled and cleared in place without rebuilding the row.
    const tagError = note("tag-error", VALUE, "note");
    const valueConflict = note("conflict", VALUE, "note");
    // Filled by the guard on every keystroke; shown only on a row the website gives a limit.
    const length = note("length", VALUE, "length");
    describe(value, tagError, valueConflict, length);
    group.append(value, length, tagError, valueConflict);

    for (const field of state.schema?.fields ?? []) {
      const label = field.label ?? field.name;
      const wrap = element("div");
      wrap.className = "field";
      wrap.dataset.type = field.type;
      // The label's own text is a span of its own: the label is a flex row, and
      // a bare text node beside the required mark is a second flex item that
      // shrinks and breaks "Workflow" across two lines.
      const labelText = element("span", "field-label-text", label);
      if (field.type === "readonly") {
        const readonly = element("span", "field-label");
        readonly.append(labelText);
        // No control and no box: a Read-only Field is never written, so an input
        // would be a lie. A key the website has nothing to say about gets a dash
        // rather than a labelled blank, which reads as something failing to load.
        const shown = fieldText(draft?.[field.name]);
        wrap.append(readonly, element("div", "readonly", shown === "" ? TEXT.emptyValue : shown));
        group.append(wrap);
        continue;
      }
      const labelElement = element("label", "field-label");
      labelElement.append(labelText);
      if (field.required === true) {
        const mark = element("span", "required-mark", TEXT.requiredMark);
        mark.setAttribute("aria-label", TEXT.requiredMarkLabel);
        labelElement.append(mark);
      }
      const control = fieldControl(field, fieldText(draft?.[field.name]));
      control.id = nextId();
      labelElement.htmlFor = control.id;
      control.dataset.role = "control";
      control.dataset.locale = locale;
      control.dataset.column = field.name;
      control.setAttribute("aria-label", TEXT.fieldLabel(language, label));
      const required = note("required", field.name, "note");
      required.textContent = TEXT.required;
      const conflict = note("conflict", field.name, "note");
      describe(control, required, conflict);
      wrap.append(labelElement, control);
      // The notes are full-width strips under the Field's row, inside the same border.
      group.append(wrap, required, conflict);
    }

    row.append(group);
    return row;
  }

  /**
   * The Locales on screen: what the search and Schema filters leave, narrowed
   * to the Editor's chosen set. The Current Locale survives both —
   * `visibleLocales` returns it unconditionally and the intersection keeps it,
   * so "None" means "only the language shown now", never an empty panel.
   */
  const visible = (state: PanelState): string[] => {
    const shown = visibleLocales({ order: state.rowOrder, current: state.selection?.locale, rows: state.draft, search, selected, filters });
    if (chosen === undefined) return shown;
    const current = state.selection?.locale;
    return shown.filter((locale) => locale === current || chosen?.has(locale) === true);
  };

  /** Whether a Locale's box is ticked: everything is, until the Editor narrows it. */
  const isChosen = (locale: string, current: string | undefined) => locale === current || chosen === undefined || chosen.has(locale);
  const isEmptyValue = (state: PanelState, locale: string) => fieldText(state.draft[locale]?.[VALUE]) === "";

  /** Rebuilds the rows from the store, keeping focus and the caret where the Editor had them. */
  function paintRows(): void {
    const state = store.getState();
    const active = focusedElement();
    const focused =
      isElement(active) && rows.contains(active) && active.dataset.role === "control"
        ? {
            locale: active.dataset.locale,
            column: active.dataset.column,
            start: "selectionStart" in active ? (active as HTMLInputElement).selectionStart : null,
            end: "selectionEnd" in active ? (active as HTMLInputElement).selectionEnd : null,
          }
        : undefined;

    rows.replaceChildren(...visible(state).map((locale) => buildRow(state, locale)));

    // Focus is restored, never taken: nothing happens when nothing in the rows had it.
    if (focused?.locale !== undefined && focused.column !== undefined) {
      const again = findControl(focused.locale, focused.column);
      if (again !== undefined) {
        again.focus();
        if (focused.start !== null && focused.end !== null && again.tagName !== "SELECT") {
          try {
            (again as HTMLInputElement).setSelectionRange(focused.start, focused.end);
          } catch {
            // The control type has no caret.
          }
        }
      }
    }
    paintGuard();
    paintPicker();
  }

  /** Updates the Save button, the inline errors, the conflict notices, the counts and the toolbar hint. Touches no input's value. */
  function paintGuard(): void {
    const state = store.getState();
    const fields = state.schema?.fields ?? [];
    saveButton.disabled = state.saving || Object.keys(state.requiredErrors).length > 0 || Object.keys(state.tagErrors).length > 0;

    for (const row of rows.querySelectorAll<HTMLElement>(':scope > [data-role="row"]')) {
      const locale = row.dataset.locale ?? "";
      const invalid = new Set<string>();
      for (const item of row.querySelectorAll<HTMLElement>("[data-role=tag-error], [data-role=required], [data-role=conflict]")) {
        const column = item.dataset.column ?? "";
        if (item.dataset.role === "tag-error") {
          const reason = state.tagErrors[locale];
          item.textContent = reason ?? "";
          item.hidden = reason === undefined;
          if (reason !== undefined) invalid.add(column);
        } else if (item.dataset.role === "required") {
          const missing = state.requiredErrors[locale]?.includes(column) === true;
          item.hidden = !missing;
          if (missing) invalid.add(column);
        } else {
          const conflicting = state.conflicts[locale]?.includes(column) === true;
          item.textContent = conflicting
            ? conflictNotice(
                state.baseline[locale]?.[column],
                fields.find((field) => field.name === column),
              )
            : "";
          item.hidden = !conflicting;
        }
      }
      const length = row.querySelector<HTMLElement>('[data-role="length"]');
      if (length !== null) {
        const draft = state.draft[locale];
        const limit = lengthLimit(state.schema, draft);
        const count = characterCount(fieldText(draft?.[VALUE]));
        const over = limit !== undefined && count > limit;
        length.hidden = limit === undefined;
        length.textContent = limit === undefined ? "" : over ? TEXT.lengthOver(count, limit) : TEXT.lengthCount(count, limit);
        length.dataset.over = String(over);
      }
      for (const control of row.querySelectorAll<HTMLElement>('[data-role="control"]')) {
        if (invalid.has(control.dataset.column ?? "")) control.setAttribute("aria-invalid", "true");
        else control.removeAttribute("aria-invalid");
      }

      // The label line's cues. Never both: "edited" says more than "empty".
      const dirty = state.dirty.locales.includes(locale);
      const dirtyCue = row.querySelector<HTMLElement>('[data-role="dirty-cue"]');
      if (dirtyCue !== null) dirtyCue.hidden = !dirty;
      const emptyCue = row.querySelector<HTMLElement>('[data-role="empty-cue"]');
      if (emptyCue !== null) emptyCue.hidden = dirty || fieldText(state.draft[locale]?.[VALUE]) !== "";
    }

    // Counting every Locale, not only the shown ones: it says how much work the key has left.
    const total = state.rowOrder.length;
    const emptyCount = state.rowOrder.filter((locale) => fieldText(state.draft[locale]?.[VALUE]) === "").length;
    sectionCount.textContent = total === 0 ? "" : TEXT.localeCount(total, emptyCount);
    section.hidden = total === 0;

    // A disabled button always has an on-screen cause: name the Locales the toolbar is hiding.
    const shown = visible(state);
    const sentences = [
      ...[hiddenErrors(state.requiredErrors, shown)].filter((locales) => locales.length > 0).map(TEXT.hintRequired),
      ...[hiddenErrors(state.tagErrors, shown)].filter((locales) => locales.length > 0).map(TEXT.hintTags),
    ];
    toolbarHint.textContent = sentences.join(TEXT.hintJoin);
    toolbarHint.hidden = sentences.length === 0;
  }

  // ---------------------------------------------------------------------
  // Everything else
  // ---------------------------------------------------------------------

  function paintStatus(): void {
    const state = store.getState();
    status.textContent = state.status.text;
    status.dataset.kind = state.status.kind;
    // Announced politely for success and assertively for failure.
    status.setAttribute("aria-live", state.status.kind === "error" ? "assertive" : "polite");
  }

  function paintHeading(): void {
    const state = store.getState();
    const open = state.selection !== undefined;
    placeholder.hidden = open;
    selection.hidden = !open;
    // The source message is the title: an Editor should see "Deploy now", not a hash.
    const titled = open && state.title !== state.selection?.key;
    title.textContent = titled ? state.title : "";
    title.hidden = !titled;
    key.textContent = state.selection?.key ?? "";
    key.className = titled ? "key-small" : "key-chip";
    sharedBadge.hidden = !state.shared;
    sharedNotice.hidden = !state.shared;
    // A note for translators, when the website supplies one.
    const text = state.meta?.description ?? "";
    description.textContent = text;
    description.hidden = text === "";
  }

  /** Replaces the chosen set and repaints everything that counts Locales. */
  function choose(next: Set<string> | undefined): void {
    harvest();
    chosen = next;
    // paintRows repaints the picker too, so its counts follow the rows.
    paintRows();
  }

  /** The trigger's count, the quick sets and one row per Locale. */
  function paintPicker(): void {
    const state = store.getState();
    const current = state.selection?.locale;
    const order = state.rowOrder;
    // The list is rebuilt under the Editor's hands when a box is ticked, so the
    // box they ticked has to be given back its focus.
    const active = focusedElement();
    const refocus = isElement(active) && pickerList.contains(active) ? active.closest("[data-locale]")?.getAttribute("data-locale") : undefined;
    picker.hidden = order.length === 0;
    if (order.length === 0) return;

    const shown = visible(state).length;
    pickerCount.textContent = shown === order.length ? TEXT.languagesAll(order.length) : TEXT.languagesSome(shown, order.length);
    picker.dataset.narrowed = String(shown < order.length);
    pickerSummary.textContent = TEXT.languagesShown(shown, order.length - shown);

    const empties = order.filter((locale) => isEmptyValue(state, locale));
    const edited = state.dirty.locales;
    const sets: [string, () => Set<string> | undefined][] = [
      [TEXT.languagesSetAll(order.length), () => undefined],
      [TEXT.languagesSetNone, () => new Set()],
      [TEXT.languagesSetEmpty(empties.length), () => new Set(empties)],
      [TEXT.languagesSetEdited(edited.length), () => new Set(edited)],
    ];
    pickerSets.replaceChildren(
      ...sets.map(([label, build]) => {
        const button = element("button", "picker-set", label);
        button.type = "button";
        button.addEventListener("click", () => choose(build()));
        return button;
      }),
    );

    const needle = languageSearch.trim().toLowerCase();
    const listed = order.filter((locale) => needle === "" || locale.toLowerCase().includes(needle) || languageName(locale).toLowerCase().includes(needle));
    pickerList.replaceChildren(
      ...listed.map((locale) => {
        const row = element("label", "picker-item");
        row.className = "picker-item";
        row.dataset.locale = locale;
        const box = element("input");
        box.type = "checkbox";
        box.checked = isChosen(locale, current);
        // The Current Locale is shown whatever the filters say, so its box is
        // ticked and disabled rather than quietly ignoring a click.
        box.disabled = locale === current;
        box.addEventListener("change", () => {
          const next = new Set(order.filter((candidate) => isChosen(candidate, current)));
          if (box.checked) next.add(locale);
          else next.delete(locale);
          choose(next);
        });
        row.append(box, element("span", "picker-name", languageName(locale)), element("code", "picker-code", locale));
        if (locale === current) {
          row.title = TEXT.languagesPinned;
          row.append(element("span", "picker-cue", TEXT.currentLocale));
        } else if (locale === state.sourceLocale) {
          row.append(element("span", "picker-cue", TEXT.sourceLocale));
        } else if (isEmptyValue(state, locale)) {
          row.append(element("span", "picker-cue", TEXT.emptyCue));
        }
        return row;
      }),
    );

    if (refocus !== undefined && refocus !== null) {
      const again = [...pickerList.querySelectorAll<HTMLElement>(":scope > [data-locale]")].find((row) => row.dataset.locale === refocus);
      again?.querySelector("input")?.focus();
    }
  }

  function paintToolbar(): void {
    const state = store.getState();
    filters = resolveToolbarFilters(state.schema, () => undefined);
    // Choices are kept where the same filter still exists.
    selected = Object.fromEntries(filters.map(({ field }) => [field.name, selected[field.name] ?? ""]).filter(([, value]) => value !== ""));
    const parts: HTMLElement[] = [];
    if (shouldRenderToolbar(state.schema)) {
      if (state.schema?.toolbar?.search === true) {
        const box = element("input", "search");
        box.type = "search";
        box.placeholder = TEXT.searchPlaceholder;
        box.setAttribute("aria-label", TEXT.searchLabel);
        box.value = search;
        box.addEventListener("input", () => {
          harvest();
          search = box.value;
          paintRows();
        });
        parts.push(box);
      } else {
        search = "";
      }
      for (const { field, label } of filters) {
        const select = element("select", "filter");
        select.id = nextId();
        select.dataset.field = field.name;
        const all = element("option", undefined, TEXT.filterAll);
        all.value = "";
        select.append(all);
        for (const choice of field.options) {
          const option = element("option", undefined, choice.label);
          option.value = choice.value;
          select.append(option);
        }
        select.value = selected[field.name] ?? "";
        select.addEventListener("change", () => {
          harvest();
          selected = { ...selected, [field.name]: select.value };
          paintRows();
        });
        // Named on screen, not only to a screen reader: a lone dropdown reading
        // "All" says nothing about what it is filtering.
        const labelElement = element("label", "filter-label", label);
        labelElement.htmlFor = select.id;
        const wrap = element("div");
        wrap.className = "filter";
        wrap.append(labelElement, select);
        parts.push(wrap);
      }
    } else {
      search = "";
    }
    // Which Locales to show is the Editor's choice, not the Developer's, so it
    // sits between search and the Schema's filters whatever the configuration declared.
    parts.splice(state.schema?.toolbar?.search === true ? 1 : 0, 0, picker);
    toolbar.replaceChildren(...parts);
    toolbar.hidden = false;
    paintPicker();
  }

  function paintUsedOn(): void {
    const state = store.getState();
    const site = options.site?.();
    const items: HTMLElement[] = [];
    for (const usage of state.usages) {
      // A usage with no address (a source-file reference) is not rendered.
      if (!("url" in usage) || typeof usage.url !== "string" || usage.url === "") continue;
      const url = usage.url;
      const row = element("button", "usage");
      row.type = "button";
      row.title = url;
      let path = usagePath(url);
      let elsewhere = false;
      try {
        const parsed = new URL(url);
        elsewhere = site !== undefined && parsed.origin !== site;
        if (elsewhere) path = `${parsed.host}${parsed.pathname}`;
      } catch {
        // Not an address: shown as it is, and navigating to it is refused later.
      }
      row.append(element("span", "usage-path", path));
      if (elsewhere) row.append(" ", element("span", "usage-new-tab", TEXT.usedOnNewTab));
      if (usage.count > 1) row.append(" ", element("span", "usage-count", TEXT.usedOnCount(usage.count)));
      const seen = relativeTime(usage.lastSeen, now());
      if (seen !== "") row.append(" ", element("span", "usage-time", seen));
      // A stored address is followed only when it is http(s): any other scheme
      // could run in the Host's page, whatever the Host's navigate checks.
      row.addEventListener("click", () => {
        if (isHttpUrl(url)) options.navigate?.(url);
      });
      const item = element("li");
      item.append(row);
      items.push(item);
    }
    if (state.usagesLoading || state.usagesError || items.length === 0) {
      const text = state.usagesLoading ? TEXT.usedOnLoading : state.usagesError ? TEXT.usedOnFailed : TEXT.usedOnNone;
      usedOnBody.replaceChildren(element("p", "used-on-state", text));
      return;
    }
    const list = element("ul");
    list.append(...items);
    usedOnBody.replaceChildren(list);
  }

  /** A history entry's Fields in words: the Schema's labels and option labels where it has them. */
  function historyFields(fields: Readonly<Record<string, string>>): string {
    const declared = store.getState().schema?.fields ?? [];
    return Object.entries(fields)
      .map(([name, column]) => {
        const field = declared.find((candidate) => candidate.name === name);
        const label = field !== undefined && "label" in field && typeof field.label === "string" && field.label !== "" ? field.label : name;
        const option = field?.type === "select" ? field.options.find((candidate) => candidate.value === column)?.label : undefined;
        return `${label}: ${option ?? column}`;
      })
      .join(TEXT.historyFieldsJoin);
  }

  /** Whether restoring an entry would put anything into a draft the website has. */
  function restorable(entry: HistoryEntry, state: PanelState): boolean {
    if (!state.rowOrder.includes(entry.locale)) return false;
    if (entry.value !== undefined) return true;
    const writable = (state.schema?.fields ?? []).filter((field) => field.type !== "readonly").map((field) => field.name);
    return Object.keys(entry.fields ?? {}).some((name) => writable.includes(name));
  }

  /** Whether the draft already holds what restoring an entry would put there. */
  function sameAsDraft(entry: HistoryEntry, state: PanelState): boolean {
    const draft = state.draft[entry.locale];
    if (draft === undefined) return false;
    if (entry.value !== undefined && entry.value !== fieldText(draft.value)) return false;
    const writable = (state.schema?.fields ?? []).filter((field) => field.type !== "readonly").map((field) => field.name);
    return Object.entries(entry.fields ?? {}).every(([name, column]) => !writable.includes(name) || fieldText(draft[name]) === column);
  }

  function historyItem(entry: HistoryEntry, state: PanelState): HTMLElement {
    const item = element("li", "history-item");
    item.dataset.entry = entry.id;
    const language = languageName(entry.locale);
    const when = relativeTime(entry.at, now());
    const head = element("div");
    head.className = "history-item-head";
    const where = element("span", "history-language", language);
    const meta = element("span");
    meta.className = "history-meta";
    meta.append(element("span", "history-time", when));
    if (entry.by !== undefined) meta.append(" · ", element("span", "history-by", TEXT.historyBy(entry.by.name ?? entry.by.id)));
    head.append(where, meta);
    if (restorable(entry, state)) {
      if (sameAsDraft(entry, state)) {
        head.append(element("span", "history-current", TEXT.historyCurrent));
      } else {
        const restore = element("button", "history-restore", TEXT.historyRestore);
        restore.type = "button";
        restore.setAttribute("aria-label", TEXT.historyRestoreLabel(language, when));
        restore.addEventListener("click", () => {
          harvest();
          store.restore(entry.id);
          // What was put into the draft is shown: a language the Editor hid comes back.
          if (chosen !== undefined) chosen.add(entry.locale);
          closeSheet();
          paintRows();
          paintStatus();
          paintPage();
        });
        head.append(restore);
      }
    }
    item.append(head);
    if (entry.value !== undefined) {
      const value = element("p", "history-value", entry.value === "" ? PANEL_TEXT.empty : entry.value);
      if (entry.value === "") value.dataset.empty = "true";
      item.append(value);
      // What restoring it would do to the draft, word by word.
      const draft = state.draft[entry.locale];
      const current = draft === undefined ? undefined : fieldText(draft.value);
      if (current !== undefined && current !== entry.value && restorable(entry, state)) {
        const diff = element("div", "history-diff");
        const text = element("p", "history-diff-text");
        for (const part of wordDiff(current, entry.value)) text.append(part.kind === "same" ? part.text : element(part.kind === "added" ? "ins" : "del", undefined, part.text));
        diff.append(element("p", "history-diff-label", TEXT.historyCompared), text);
        item.append(diff);
      }
    }
    if (entry.fields !== undefined && Object.keys(entry.fields).length > 0) item.append(element("p", "history-fields", historyFields(entry.fields)));
    return item;
  }

  function openSheet(): void {
    if (sheetOpen) return;
    // The versions are compared with what the Editor has typed, so the store hears it first.
    harvest();
    sheetOpen = true;
    historyLocale = "";
    // A modal sheet: nothing behind it can be reached until it closes.
    for (const child of container.children) if (child !== historyScrim && child !== historySheet) child.setAttribute("inert", "");
    historyScrim.hidden = false;
    historySheet.hidden = false;
    paintHistory();
    historyClose.focus();
  }

  function closeSheet(returnFocus = true): void {
    if (!sheetOpen) return;
    sheetOpen = false;
    for (const child of container.children) child.removeAttribute("inert");
    historyScrim.hidden = true;
    historySheet.hidden = true;
    if (returnFocus && !historySummary.hidden) historySummary.focus();
  }

  /** The line under the key: the newest change, how many there are, and a way in. */
  function paintSummary(state: PanelState): void {
    const { available, status: loading, entries, more } = state.history;
    historySummary.hidden = !available || state.selection === undefined;
    if (historySummary.hidden) return;
    const newest = entries[0];
    historySummary.dataset.state = newest === undefined ? loading : "loaded";
    if (newest === undefined) {
      historySummary.replaceChildren(loading === "error" ? `${TEXT.historyFailed} · ${TEXT.historyRetry}` : loading === "loaded" ? TEXT.historyNone : TEXT.historyLoading);
      historySummary.disabled = loading !== "error";
      return;
    }
    historySummary.disabled = false;
    const by = newest.by === undefined ? undefined : newest.by.name ?? newest.by.id;
    historySummary.replaceChildren(
      element("span", "history-latest", TEXT.historyChanged(relativeTime(newest.at, now()), by)),
      " · ",
      element("span", "history-count", TEXT.historyCount(entries.length, more)),
      " ",
      element("span", "history-view", TEXT.historyView),
    );
  }

  /** What was last painted, so a store change that is not about history repaints nothing here. */
  let paintedHistory: { available: boolean; status: PanelHistory["status"]; entries: readonly HistoryEntry[]; more: boolean; selection: number | undefined } | undefined;

  function paintHistory(): void {
    const state = store.getState();
    const { available, status: loading, entries, more } = state.history;
    paintedHistory = { available, status: loading, entries, more, selection: state.selection?.id };
    paintSummary(state);
    if (!available || state.selection === undefined) return closeSheet(false);
    if (!sheetOpen) return;
    historyKey.textContent = state.selection.key;

    // The languages the history holds, in the panel's order; a choice survives a reload.
    const order = state.rowOrder;
    const rank = (locale: string) => (order.includes(locale) ? order.indexOf(locale) : order.length);
    const locales = [...new Set([...entries.map((entry) => entry.locale), ...(historyLocale === "" ? [] : [historyLocale])])].sort((a, b) => rank(a) - rank(b));
    historyFilterRow.hidden = locales.length < 2;
    if (historyFilterRow.hidden) historyLocale = "";
    const all = element("option", undefined, TEXT.historyAllLanguages);
    all.value = "";
    historyFilter.replaceChildren(
      all,
      ...locales.map((locale) => {
        const option = element("option", undefined, languageName(locale));
        option.value = locale;
        return option;
      }),
    );
    historyFilter.value = historyLocale;

    const shown = entries.filter((entry) => historyLocale === "" || entry.locale === historyLocale);
    const parts: HTMLElement[] = [];
    if (shown.length === 0) {
      parts.push(element("p", "history-state", loading === "error" ? TEXT.historyFailed : loading === "loaded" ? TEXT.historyNone : TEXT.historyLoading));
    } else {
      const list = element("ul", "history-list");
      list.append(...shown.map((entry) => historyItem(entry, state)));
      parts.push(list);
    }
    if (more || (loading === "error" && entries.length === 0)) {
      const older = element("button", "history-more", loading === "loading" ? TEXT.historyLoading : loading === "error" ? TEXT.historyMoreFailed : TEXT.historyMore);
      older.type = "button";
      older.disabled = loading === "loading";
      older.addEventListener("click", () => (entries.length === 0 ? store.loadHistory() : store.loadMoreHistory()));
      parts.push(older);
    }
    historyBody.replaceChildren(...parts);
  }

  // History arrives whenever the website answers, so it repaints itself.
  store.subscribe(() => {
    const state = store.getState();
    const next = state.history;
    const last = paintedHistory;
    if (last !== undefined && last.available === next.available && last.status === next.status && last.entries === next.entries && last.more === next.more && last.selection === state.selection?.id) return;
    paintHistory();
  });

  /**
   * The page's inventory: everything the last scan found. The session
   * publishes the Hidden subset on its own, so that stands in until a scan is
   * reported.
   */
  const inventory = (state: PanelState): readonly PanelMarker[] =>
    markers.length > 0 ? markers : state.hidden.map((item) => ({ id: item.id, key: item.key, value: item.value, attribute: item.attribute }));

  /** One row of the Page list: what the page says, what key says it, and what is true of the key. */
  function buildPageItem(item: PanelMarker, current: boolean, unsaved: boolean): HTMLElement {
    const row = element("button", "page-item");
    row.type = "button";
    row.className = "page-item";
    row.dataset.id = item.id;
    row.dataset.key = item.key;
    row.dataset.current = String(current);
    row.title = item.attribute === undefined ? item.key : TEXT.hiddenTooltip(item.attribute, item.key);

    const body = element("span");
    body.className = "page-body";
    // A translation whose text is empty on the page still has a row: the dash says so.
    body.append(element("span", "page-text", item.value === "" ? TEXT.emptyValue : item.value), element("code", "page-key", item.key));

    const marks = element("span");
    marks.className = "page-marks";
    if (isSharedKey(item.key)) marks.append(element("span", "page-shared", TEXT.sharedBadge));
    // Which attribute holds it, for a translation that has no text of its own.
    if (item.attribute !== undefined) marks.append(element("code", "page-attribute", item.attribute));
    if (unsaved) {
      const dot = element("span", "page-dot");
      dot.className = "page-dot";
      dot.setAttribute("role", "img");
      dot.setAttribute("aria-label", PAGE.unsavedMark);
      marks.append(dot);
    }

    row.append(body, marks);
    // Pointing at a row finds it on the page; activating it opens it, exactly as a click there would.
    row.addEventListener("mouseenter", () => options.flash?.(item.id));
    row.addEventListener("click", () => options.openMarker?.(item.id));
    return row;
  }

  /** A group heading with its own count: the page's own split, not a filter. */
  function buildPageGroup(label: string, count: number): HTMLElement {
    const head = element("div", "page-group");
    head.className = "page-group";
    head.append(element("span", "page-group-name", label), element("span", "page-group-count", String(count)));
    return head;
  }

  function paintPage(): void {
    const state = store.getState();
    const items = inventory(state);
    const unsaved = new Set(state.unsavedKeys);
    const openKey = state.selection?.key;

    pageUrl.textContent = markersUrl ?? "";
    pageUrl.hidden = markersUrl === undefined;
    pageTabCount.textContent = String(items.length);
    pageTabCount.hidden = items.length === 0;

    const unsavedHere = items.filter((item) => unsaved.has(item.key));
    pageUnsaved.textContent = PAGE.unsaved(unsavedHere.length);
    pageUnsaved.hidden = unsavedHere.length === 0;
    scopeAll.textContent = PAGE.scopeAll(items.length);
    scopeUnsaved.textContent = PAGE.scopeUnsaved(unsavedHere.length);
    for (const [name, button] of [
      ["all", scopeAll],
      ["unsaved", scopeUnsaved],
    ] as [PageScope, HTMLButtonElement][]) {
      button.setAttribute("aria-pressed", String(pageScope === name));
      button.dataset.current = String(pageScope === name);
    }

    const needle = pageSearch.trim().toLowerCase();
    const matching = items.filter(
      (item) => (pageScope === "all" || unsaved.has(item.key)) && (needle === "" || item.key.toLowerCase().includes(needle) || item.value.toLowerCase().includes(needle)),
    );
    const shown = pageSort === "key" ? [...matching].sort((left, right) => left.key.localeCompare(right.key)) : matching;
    const row = (item: PanelMarker) => buildPageItem(item, item.key === openKey, unsaved.has(item.key));

    if (items.length === 0 || shown.length === 0) {
      pageList.replaceChildren(element("p", "page-state", items.length === 0 ? PAGE.none : PAGE.noMatch));
      return;
    }
    // Visible text first, then what lives in an attribute: the second group is
    // the only part of a page an Editor cannot point at.
    const visibleItems = shown.filter((item) => item.attribute === undefined);
    const hiddenItems = shown.filter((item) => item.attribute !== undefined);
    const parts: HTMLElement[] = [];
    if (visibleItems.length > 0) parts.push(buildPageGroup(PAGE.groupVisible, visibleItems.length), ...visibleItems.map(row));
    if (hiddenItems.length > 0) parts.push(buildPageGroup(PAGE.groupHidden, hiddenItems.length), ...hiddenItems.map(row));
    pageList.replaceChildren(...parts);
  }

  function paintLog(): void {
    logPane.textContent = log.text();
    logPane.scrollTop = logPane.scrollHeight;
    copyButton.textContent = DIAGNOSTICS.copy;
  }

  // ---------------------------------------------------------------------
  // The Editor's input
  // ---------------------------------------------------------------------

  const onEdit = (event: Event): void => {
    const target = event.target as Partial<Control> | null;
    if (target?.dataset?.role === "control") push(target as Control);
  };
  rows.addEventListener("input", onEdit);
  rows.addEventListener("change", onEdit);

  saveButton.addEventListener("click", () => {
    if (store.getState().selection === undefined) return;
    harvest();
    const saving = store.save();
    if (!store.getState().saving) {
      // Nothing was sent: nothing changed, or errors stand. Repaint so the inline errors appear.
      paintRows();
      paintStatus();
      return;
    }
    // What the store set synchronously is painted at once, not when the save settles.
    paintGuard();
    paintStatus();
    void saving.finally(() => {
      // After a conflict the rows are repainted from the store WITHOUT harvesting: the refused
      // Locale's draft took the stored value of every column the Editor had left alone, and the
      // controls still show what was loaded. Harvesting would write those old values back.
      if (Object.keys(store.getState().conflicts).length > 0) paintRows();
      else paintGuard();
      paintStatus();
      paintPage();
    });
  });

  cancelButton.addEventListener("click", () => {
    store.cancel();
    paintRows();
    paintStatus();
    paintPage();
  });

  copyButton.addEventListener("click", () => {
    const done = (text: string): void => {
      copyButton.textContent = text;
    };
    try {
      const clipboard = "clipboard" in options ? options.clipboard : document.defaultView?.navigator.clipboard;
      if (clipboard === undefined) throw new Error("no clipboard");
      void Promise.resolve(clipboard.writeText(log.text())).then(
        () => done(DIAGNOSTICS.copied),
        () => done(DIAGNOSTICS.copyFailed),
      );
    } catch {
      done(DIAGNOSTICS.copyFailed);
    }
  });
  clearButton.addEventListener("click", () => log.clear());
  log.subscribe(paintLog);

  paintTabs();
  paintHeading();
  paintPage();
  paintLog();
  paintSettings();

  return {
    open(openedKey, locale, onPageValue) {
      harvest();
      store.open(openedKey, locale, onPageValue);
      // A translation was clicked: that is what the Editor is now looking at.
      show("translation");
      log.add("open", DIAGNOSTICS.open(openedKey, locale), onPageValue);
      const { locales } = store.getState();
      // While no configuration has arrived there is nothing to compare against.
      if (locales.length > 0 && !locales.includes(locale)) {
        log.add("open", DIAGNOSTICS.unconfiguredLocale(locale, locales), DIAGNOSTICS.unconfiguredLocaleDetail);
        failure();
      }
      // A fresh key starts with every Locale shown.
      search = "";
      selected = {};
      paintHeading();
      paintToolbar();
      paintRows();
      paintStatus();
      paintUsedOn();
      // The summary under the key needs the newest version, so history is asked for now.
      closeSheet(false);
      store.loadHistory();
      paintHistory();
      paintPage();
    },

    setValues(valuesKey, values, error) {
      if (store.getState().selection?.key !== valuesKey) return;
      // The store keeps what the Editor changed, and can only keep what it has been told.
      harvest();
      store.setValues(valuesKey, values, error);
      if (error) {
        log.add("values", DIAGNOSTICS.valuesFailed(valuesKey));
        failure();
      } else {
        log.add("values", DIAGNOSTICS.values(valuesKey, Object.keys(values.locales)));
      }
      paintHeading();
      paintRows();
      paintStatus();
    },

    setUsage(usageKey, usages, error) {
      store.setUsage(usageKey, usages, error);
      paintUsedOn();
    },

    setConfig(config) {
      harvest();
      store.setConfig(config);
      log.add("config", DIAGNOSTICS.config(config.locales ?? [], config.sourceLocale, config.schema !== undefined));
      paintToolbar();
      paintRows();
      // A configuration that arrives after the key opened can be the first to say history is served.
      if (store.getState().history.status === "idle") store.loadHistory();
      paintHistory();
    },

    setHidden(items) {
      store.setHidden(items);
      paintPage();
    },

    setMarkers(items, url) {
      markers = items;
      markersUrl = url;
      paintPage();
    },

    setNotice(text) {
      notice.textContent = text ?? "";
      notice.hidden = text === undefined || text === "";
    },

    logFailure(channel, text, detail) {
      log.add(channel, text, detail);
      failure();
    },
  };
}
