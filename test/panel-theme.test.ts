// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { THEME_STORAGE_KEY, localTheme, readTheme, startTheme, type ThemePorts } from "../src/panel-theme.js";

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

function setup(options: { stored?: unknown; dark?: boolean; read?: () => Promise<unknown> } = {}) {
  const root = document.createElement("html");
  const media = { matches: options.dark ?? false, listeners: [] as (() => void)[] };
  const stored: ((value: unknown) => void)[] = [];
  const write = vi.fn(async () => undefined);
  const ports: ThemePorts = {
    root,
    prefersDark: { get matches() { return media.matches; }, addEventListener: (_type, listener) => void media.listeners.push(listener) },
    read: options.read ?? (async () => options.stored),
    write,
    onStored: (listener) => void stored.push(listener),
  };
  const theme = startTheme(ports);
  return {
    root,
    theme,
    write,
    deviceGoes: (dark: boolean) => {
      media.matches = dark;
      for (const listener of media.listeners) listener();
    },
    storedElsewhere: (value: unknown) => {
      for (const listener of stored) listener(value);
    },
  };
}

describe("theme: reading what was stored", () => {
  it("keeps the three choices", () => {
    expect(["light", "dark", "device"].map(readTheme)).toEqual(["light", "dark", "device"]);
  });

  it("anything else is the device's", () => {
    expect([undefined, null, "Dark", 1, {}].map(readTheme)).toEqual(["device", "device", "device", "device", "device"]);
  });
});

describe("theme: applying it", () => {
  it("wears the device's theme at once, before storage answers", () => {
    const { root } = setup({ dark: true, read: () => new Promise(() => undefined) });
    expect(root.dataset.tmsTheme).toBe("dark");
  });

  it("a stored choice overrides the device", async () => {
    const { root, theme } = setup({ dark: true, stored: "light" });
    await settle();
    expect([theme.get(), root.dataset.tmsTheme]).toEqual(["light", "light"]);
  });

  it("Device follows the device as it changes", async () => {
    const { root, deviceGoes } = setup({ stored: "device" });
    await settle();
    deviceGoes(true);
    expect(root.dataset.tmsTheme).toBe("dark");
  });

  it("a fixed choice ignores the device changing", async () => {
    const { root, deviceGoes } = setup({ stored: "light" });
    await settle();
    deviceGoes(true);
    expect(root.dataset.tmsTheme).toBe("light");
  });

  it("an unreadable store is the device's theme", async () => {
    const { root, theme } = setup({ dark: true, read: () => Promise.reject(new Error("Extension context invalidated.")) });
    await settle();
    expect([theme.get(), root.dataset.tmsTheme]).toEqual(["device", "dark"]);
  });
});

describe("theme: a root that is replaced", () => {
  it("apply wears the theme on whatever the root is now", async () => {
    let root = document.createElement("div");
    const theme = startTheme({ get root() { return root; }, prefersDark: { matches: false, addEventListener: () => undefined }, read: async () => "dark", write: async () => undefined, onStored: () => undefined });
    await settle();
    root = document.createElement("div");
    theme.apply();
    expect(root.dataset.tmsTheme).toBe("dark");
  });
});

describe("theme: changing it", () => {
  it("applies at once and stores it", async () => {
    const { root, theme, write } = setup();
    await settle();
    theme.set("dark");
    expect(root.dataset.tmsTheme).toBe("dark");
    await settle();
    expect(write).toHaveBeenCalledWith("dark");
  });

  it("tells subscribers", () => {
    const { theme } = setup();
    const listener = vi.fn();
    theme.subscribe(listener);
    theme.set("light");
    expect(listener).toHaveBeenCalledWith("light");
  });

  it("a choice made before storage answers is not undone by the answer", async () => {
    let answer: (value: unknown) => void = () => undefined;
    const { theme, root } = setup({ read: () => new Promise((resolve) => (answer = resolve)) });
    theme.set("dark");
    answer("light");
    await settle();
    expect([theme.get(), root.dataset.tmsTheme]).toEqual(["dark", "dark"]);
  });

  it("a failed write keeps the choice", async () => {
    const { theme, write } = setup();
    write.mockRejectedValueOnce(new Error("quota"));
    theme.set("dark");
    await settle();
    expect(theme.get()).toBe("dark");
  });

  it("a change stored by another window is applied here", async () => {
    const { theme, root, storedElsewhere } = setup();
    await settle();
    storedElsewhere("dark");
    expect([theme.get(), root.dataset.tmsTheme]).toEqual(["dark", "dark"]);
  });
});

describe("theme: over a window's local storage", () => {
  const event = (key: string | null, newValue: string | null, storageArea: Storage = window.localStorage) => new StorageEvent("storage", { key, newValue, storageArea });

  it("reads and writes one key of local storage", async () => {
    window.localStorage.setItem(THEME_STORAGE_KEY, "dark");
    const ports = localTheme(window);
    expect(await ports.read()).toBe("dark");
    await ports.write("light");
    expect(window.localStorage.getItem(THEME_STORAGE_KEY)).toBe("light");
  });

  it("reports only a change to the theme in local storage", () => {
    const seen: unknown[] = [];
    localTheme(window).onStored((value) => seen.push(value));
    window.dispatchEvent(event("something-else", "x"));
    window.dispatchEvent(event(THEME_STORAGE_KEY, "light", window.sessionStorage));
    window.dispatchEvent(event(THEME_STORAGE_KEY, "dark"));
    expect(seen).toEqual(["dark"]);
  });

  it("a window whose storage throws reads nothing and writes nothing", async () => {
    const blocked = new Proxy(window, { get: (target, name) => (name === "localStorage" ? (() => { throw new Error("SecurityError"); })() : Reflect.get(target, name)) });
    const ports = localTheme(blocked as Window);
    expect(await ports.read()).toBeUndefined();
    await expect(ports.write("dark")).resolves.toBeUndefined();
  });
});
