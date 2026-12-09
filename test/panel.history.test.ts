import { describe, expect, it, vi } from "vitest";
import { PANEL_TEXT } from "../src/panel-logic.js";
import type { HistoryLoad, PanelStoreOptions } from "../src/panel-store.js";
import type { HistoryEntry, HistoryQuery } from "../src/wire.js";
import { configured, schema, values } from "./support/panel.js";

const entry = (id: string, locale: string, value?: string, fields?: Record<string, string>): HistoryEntry => ({
  id,
  locale,
  at: "2026-12-01T10:00:00.000Z",
  ...(value === undefined ? {} : { value }),
  ...(fields === undefined ? {} : { fields }),
});

const SERVED = { locales: ["en", "da", "es"], schema, capabilities: ["conflicts", "history"] };

/** A store whose history loads are answered by hand, in any order. */
function harness(options: PanelStoreOptions = {}, served: Record<string, unknown> = SERVED) {
  const asked: { key: string; query: HistoryQuery; answer: (load: HistoryLoad | undefined | Error) => Promise<void> }[] = [];
  const loadHistory = vi.fn(
    (key: string, query: HistoryQuery) =>
      new Promise<HistoryLoad | undefined>((resolve, reject) => {
        asked.push({
          key,
          query,
          answer: async (load) => {
            if (load instanceof Error) reject(load);
            else resolve(load);
            for (let i = 0; i < 4; i++) await Promise.resolve();
          },
        });
      }),
  );
  const store = configured({ loadHistory, ...options });
  store.setConfig(served as never);
  store.open("greeting", "da", "Hej");
  return { store, asked, loadHistory, history: () => store.getState().history };
}

describe("panel store: history availability", () => {
  it("PH1: history is available when the website serves it and the Host can load it", () => {
    expect(harness().history().available).toBe(true);
  });

  it("PH1: not when the website does not serve it", () => {
    expect(harness({}, { ...SERVED, capabilities: ["conflicts"] }).history().available).toBe(false);
  });

  it("PH1: not when the Host cannot load it", () => {
    const store = configured();
    store.setConfig(SERVED as never);
    expect(store.getState().history.available).toBe(false);
  });

  it("PH2: nothing is loaded when a key opens: history is asked for, never fetched eagerly", () => {
    const { loadHistory, history } = harness();
    expect([loadHistory.mock.calls.length, history().status]).toEqual([0, "idle"]);
  });

  it("PH2: loading when unavailable asks nothing", () => {
    const { store, loadHistory } = harness({}, { ...SERVED, capabilities: [] });
    store.loadHistory();
    expect(loadHistory).not.toHaveBeenCalled();
  });
});

describe("panel store: loading history", () => {
  it("PH3: loading asks for the open key from the newest", () => {
    const { store, asked } = harness();
    store.loadHistory();
    expect([asked[0]?.key, asked[0]?.query]).toEqual(["greeting", {}]);
  });

  it("PH3: while it loads the status says so", () => {
    const { store, history } = harness();
    store.loadHistory();
    expect(history().status).toBe("loading");
  });

  it("PH3: a second load while one is in flight asks nothing more", () => {
    const { store, loadHistory } = harness();
    store.loadHistory();
    store.loadHistory();
    expect(loadHistory).toHaveBeenCalledTimes(1);
  });

  it("PH4: the answer's entries are shown, newest first as given", async () => {
    const { store, asked, history } = harness();
    store.loadHistory();
    await asked[0]!.answer({ entries: [entry("r2", "da", "Hej!"), entry("r1", "da", "Hej")] });
    expect([history().status, history().entries.map((e) => e.id), history().more]).toEqual(["loaded", ["r2", "r1"], false]);
  });

  it("PH4: a next cursor means there is more", async () => {
    const { store, asked, history } = harness();
    store.loadHistory();
    await asked[0]!.answer({ entries: [entry("r2", "da", "x")], next: "c-2" });
    expect(history().more).toBe(true);
  });

  it("PH5: an answer flagged as an error is an error", async () => {
    const { store, asked, history } = harness();
    store.loadHistory();
    await asked[0]!.answer({ entries: [], error: true });
    expect(history().status).toBe("error");
  });

  it("PH5: no answer is an error", async () => {
    const { store, asked, history } = harness();
    store.loadHistory();
    await asked[0]!.answer(undefined);
    expect(history().status).toBe("error");
  });

  it("PH5: a load that rejects is an error", async () => {
    const { store, asked, history } = harness();
    store.loadHistory();
    await asked[0]!.answer(new Error("boom"));
    expect(history().status).toBe("error");
  });

  it("PH5: a load that throws synchronously is an error, never an exception", () => {
    const store = configured({
      loadHistory: () => {
        throw new Error("boom");
      },
    });
    store.setConfig(SERVED as never);
    store.open("k", "da", "x");
    store.loadHistory();
    expect(store.getState().history.status).toBe("error");
  });

  it("PH5: after an error, loading again asks again", async () => {
    const { store, asked } = harness();
    store.loadHistory();
    await asked[0]!.answer(undefined);
    store.loadHistory();
    expect(asked).toHaveLength(2);
  });

  it("PH6: a key opening forgets the previous key's history", async () => {
    const { store, asked, history } = harness();
    store.loadHistory();
    await asked[0]!.answer({ entries: [entry("r1", "da", "x")] });
    store.open("other", "da", "y");
    expect([history().status, history().entries]).toEqual(["idle", []]);
  });

  it("PH6: an answer for a key that is no longer open is dropped", async () => {
    const { store, asked, history } = harness();
    store.loadHistory();
    store.open("other", "da", "y");
    await asked[0]!.answer({ entries: [entry("r1", "da", "x")] });
    expect([history().status, history().entries]).toEqual(["idle", []]);
  });

  it("PH6: an answer for an earlier opening of the same key is dropped", async () => {
    const { store, asked, history } = harness();
    store.loadHistory();
    store.open("greeting", "da", "Hej");
    store.loadHistory();
    await asked[0]!.answer({ entries: [entry("old", "da", "x")] });
    expect(history().status).toBe("loading");
  });
});

describe("panel store: older entries", () => {
  async function loaded(next: string | null = "c-2") {
    const h = harness();
    h.store.loadHistory();
    await h.asked[0]!.answer({ entries: [entry("r3", "da", "c")], ...(next === null ? {} : { next }) });
    return h;
  }

  it("PH7: loading more asks from where the last page ended", async () => {
    const { store, asked } = await loaded();
    store.loadMoreHistory();
    expect(asked[1]?.query).toEqual({ cursor: "c-2" });
  });

  it("PH7: the older page is added after what is shown", async () => {
    const { store, asked, history } = await loaded();
    store.loadMoreHistory();
    await asked[1]!.answer({ entries: [entry("r2", "da", "b"), entry("r1", "da", "a")] });
    expect([history().entries.map((e) => e.id), history().more]).toEqual([["r3", "r2", "r1"], false]);
  });

  it("PH7: while it loads, what is shown stays", async () => {
    const { store, history } = await loaded();
    store.loadMoreHistory();
    expect([history().status, history().entries.map((e) => e.id)]).toEqual(["loading", ["r3"]]);
  });

  it("PH7: an entry already shown is not shown twice", async () => {
    const { store, asked, history } = await loaded();
    store.loadMoreHistory();
    await asked[1]!.answer({ entries: [entry("r3", "da", "c"), entry("r2", "da", "b")] });
    expect(history().entries.map((e) => e.id)).toEqual(["r3", "r2"]);
  });

  it("PH8: on the last page loading more asks nothing", async () => {
    const { store, loadHistory } = await loaded(null);
    store.loadMoreHistory();
    expect(loadHistory).toHaveBeenCalledTimes(1);
  });

  it("PH8: before anything is loaded, loading more asks nothing", () => {
    const { store, loadHistory } = harness();
    store.loadMoreHistory();
    expect(loadHistory).not.toHaveBeenCalled();
  });

  it("PH8: a failed older page keeps what is shown and can be asked again", async () => {
    const { store, asked, history } = await loaded();
    store.loadMoreHistory();
    await asked[1]!.answer(undefined);
    const failed = [history().status, history().entries.map((e) => e.id)];
    store.loadMoreHistory();
    expect([...failed, asked[2]?.query]).toEqual(["error", ["r3"], { cursor: "c-2" }]);
  });
});

describe("panel store: restoring an entry", () => {
  async function shown(entries: HistoryEntry[]) {
    const h = harness();
    h.store.setValues("greeting", values({ da: { value: "Hej nu", status: "approved", note: "n", updatedBy: "Ada" } }), false);
    h.store.loadHistory();
    await h.asked[0]!.answer({ entries });
    return h;
  }

  it("PH9: restoring puts the entry's value into that Locale's draft", async () => {
    const { store } = await shown([entry("r1", "da", "Hej før")]);
    store.restore("r1");
    expect(store.getState().draft.da?.value).toBe("Hej før");
  });

  it("PH9: it does not save: the Editor saves when they are sure", async () => {
    const persist = vi.fn();
    const h = harness({ persist });
    h.store.loadHistory();
    await h.asked[0]!.answer({ entries: [entry("r1", "da", "old")] });
    h.store.restore("r1");
    expect([persist.mock.calls.length, h.store.getState().dirty.locales]).toEqual([0, ["da"]]);
  });

  it("PH9: the status says what happened and what to do", async () => {
    const { store } = await shown([entry("r1", "da", "x")]);
    store.restore("r1");
    expect(store.getState().status).toEqual({ text: PANEL_TEXT.restored("da"), kind: "neutral" });
  });

  it("PH10: the entry's writable fields are restored", async () => {
    const { store } = await shown([entry("r1", "da", undefined, { status: "draft", note: "old note" })]);
    store.restore("r1");
    expect(store.getState().draft.da).toMatchObject({ value: "Hej nu", status: "draft", note: "old note" });
  });

  it("PH10: a column the entry does not hold is left as it is", async () => {
    const { store } = await shown([entry("r1", "da", "old")]);
    store.restore("r1");
    expect(store.getState().draft.da).toMatchObject({ value: "old", status: "approved", note: "n" });
  });

  it("PH10: a Read-only Field is never restored", async () => {
    const { store } = await shown([entry("r1", "da", "old", { updatedBy: "Grace" })]);
    store.restore("r1");
    expect(store.getState().draft.da?.updatedBy).toBe("Ada");
  });

  it("PH10: a field the Schema does not declare is never restored", async () => {
    const { store } = await shown([entry("r1", "da", "old", { secret: "x" })]);
    store.restore("r1");
    expect(store.getState().draft.da && "secret" in store.getState().draft.da!).toBe(false);
  });

  it("PH11: another Locale's entry goes into that Locale", async () => {
    const { store } = await shown([entry("r1", "es", "Hola")]);
    store.restore("r1");
    expect([store.getState().draft.es?.value, store.getState().draft.da?.value]).toEqual(["Hola", "Hej nu"]);
  });

  it("PH11: an entry for a Locale the website does not have is not restored", async () => {
    const { store } = await shown([entry("r1", "xx", "?")]);
    store.restore("r1");
    expect(["xx" in store.getState().draft, store.getState().status.text]).toEqual([false, ""]);
  });

  it("PH12: an unknown entry does nothing", async () => {
    const { store } = await shown([entry("r1", "da", "x")]);
    const before = store.getState();
    store.restore("nope");
    expect(store.getState()).toBe(before);
  });

  it("PH12: an entry with nothing to restore does nothing", async () => {
    const { store } = await shown([entry("r1", "da", undefined, { updatedBy: "Grace" })]);
    const before = store.getState();
    store.restore("r1");
    expect(store.getState()).toBe(before);
  });

  it("PH13: Cancel takes a restore back", async () => {
    const { store } = await shown([entry("r1", "da", "old")]);
    store.restore("r1");
    store.cancel();
    expect(store.getState().draft.da?.value).toBe("Hej nu");
  });
});

describe("panel store: history after a save", () => {
  const ok = async (changes: Record<string, unknown>) => ({ ok: true, results: Object.fromEntries(Object.keys(changes).map((l) => [l, { ok: true, status: 200 }])) });

  it("PH14: a save that stored something reloads history that was shown", async () => {
    const { store, asked } = harness({ persist: ok });
    store.loadHistory();
    await asked[0]!.answer({ entries: [entry("r1", "da", "x")] });
    store.editValue("da", "Hej!");
    await store.save();
    expect([asked.length, asked[1]?.query]).toEqual([2, {}]);
  });

  it("PH14: history never shown is not loaded by a save", async () => {
    const { store, loadHistory } = harness({ persist: ok });
    store.editValue("da", "Hej!");
    await store.save();
    expect(loadHistory).not.toHaveBeenCalled();
  });

  it("PH14: a save that stored nothing does not reload", async () => {
    const { store, asked } = harness({ persist: async () => ({ ok: false, results: { da: { ok: false, status: 500 } } }) });
    store.loadHistory();
    await asked[0]!.answer({ entries: [] });
    store.editValue("da", "Hej!");
    await store.save();
    expect(asked).toHaveLength(1);
  });
});
