// The Editor's theme for the built-in panel: light, dark, or whatever the
// device prefers. The panel's stylesheet keys on the resolved theme, so it
// has one dark block and no media query.

/** What the Editor chose: a fixed theme, or whatever the device prefers. */
export type Theme = "light" | "dark" | "device";

/** The choices, in the order Settings offers them. */
export const THEMES: readonly Theme[] = ["light", "dark", "device"];

/** The local storage key the workbench keeps the Editor's theme under. */
export const THEME_STORAGE_KEY = "intl-tms.theme";

/** Narrows a stored value to a theme. Anything else, including nothing, is the device's. */
export function readTheme(stored: unknown): Theme {
  return THEMES.find((theme) => theme === stored) ?? "device";
}

/** The device's colour preference, as `matchMedia("(prefers-color-scheme: dark)")` gives it. */
export interface DarkPreference {
  readonly matches: boolean;
  addEventListener(type: "change", listener: () => void): void;
}

/** What {@link startTheme} needs from the browser. */
export interface ThemePorts {
  /** The element whose `data-tms-theme` the stylesheet keys on: the panel's host. Read each time the theme is applied. */
  root: HTMLElement;
  prefersDark: DarkPreference;
  /** Reads the stored theme. May reject: that is the device's theme. */
  read(): Promise<unknown>;
  /** Stores a theme. May reject: the panel has already changed, so that is swallowed. */
  write(theme: Theme): Promise<void>;
  /** Calls back with the stored value whenever another window changes it. */
  onStored(listener: (stored: unknown) => void): void;
}

/** The Editor's theme, live: what Settings reads, sets and repaints from. */
export interface ThemeSetting {
  get(): Theme;
  set(theme: Theme): void;
  subscribe(listener: (theme: Theme) => void): void;
}

/** A theme that is running: the setting, and a way to wear it again on a root that was replaced. */
export interface RunningTheme extends ThemeSetting {
  /** Applies the resolved theme to the root as it is now. */
  apply(): void;
}

/**
 * Applies the Editor's theme to the panel and keeps it applied. The root
 * always carries the resolved "light" or "dark", so "device" follows the
 * preference as it changes. The device's theme is applied at once, before
 * storage answers, so the panel only flashes when the Editor chose against
 * their device.
 */
export function startTheme(ports: ThemePorts): RunningTheme {
  let theme: Theme = "device";
  /** The Editor chose before storage answered: the answer is older than the choice. */
  let chosen = false;
  const listeners: ((theme: Theme) => void)[] = [];

  const apply = (): void => {
    const dark = theme === "dark" || (theme === "device" && ports.prefersDark.matches);
    ports.root.setAttribute("data-tms-theme", dark ? "dark" : "light");
  };
  const adopt = (next: Theme): void => {
    theme = next;
    apply();
    for (const listener of listeners) listener(theme);
  };

  apply();
  ports.prefersDark.addEventListener("change", apply);
  ports.onStored((stored) => adopt(readTheme(stored)));
  void Promise.resolve()
    .then(ports.read)
    .then(
      (stored) => {
        if (!chosen) adopt(readTheme(stored));
      },
      () => undefined,
    );

  return {
    apply,
    get: () => theme,
    set(next) {
      chosen = true;
      adopt(next);
      void Promise.resolve()
        .then(() => ports.write(next))
        .catch(() => undefined);
    },
    subscribe(listener) {
      listeners.push(listener);
    },
  };
}

/**
 * The storage half of {@link ThemePorts}, over a window's local storage, so
 * the choice outlives a reload and is shared by every workbench tab of the
 * same origin. Storage that refuses, as a sandboxed frame's may, reads
 * nothing and keeps nothing.
 */
export function localTheme(win: Window): Pick<ThemePorts, "read" | "write" | "onStored"> {
  const storage = (): Storage | undefined => {
    try {
      return win.localStorage;
    } catch {
      return undefined;
    }
  };
  return {
    read: async () => {
      try {
        return storage()?.getItem(THEME_STORAGE_KEY) ?? undefined;
      } catch {
        return undefined;
      }
    },
    write: async (theme) => {
      try {
        storage()?.setItem(THEME_STORAGE_KEY, theme);
      } catch {
        // Full or refused: the panel has already changed.
      }
    },
    onStored: (listener) =>
      win.addEventListener("storage", (event) => {
        if (event.key === THEME_STORAGE_KEY && event.storageArea === storage()) listener(event.newValue ?? undefined);
      }),
  };
}

/** A theme that is only remembered and styles nothing: for a view mounted without a panel host to style. */
export function memoryTheme(): ThemeSetting {
  let theme: Theme = "device";
  const listeners: ((theme: Theme) => void)[] = [];
  return {
    get: () => theme,
    set(next) {
      theme = next;
      for (const listener of listeners) listener(theme);
    },
    subscribe: (listener) => void listeners.push(listener),
  };
}
