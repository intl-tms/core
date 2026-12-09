import { describe, expect, it, vi } from "vitest";
import type { HistoryQuery } from "../src/wire.js";
import type { StorageContext } from "../src/storage.js";
import { MOUNT, ORIGIN, setup } from "./support/harness.js";

const HISTORY = `${MOUNT}/keys/greeting/history`;

const entry = { id: "r2", locale: "da", value: "Hej", fields: { status: "approved" }, at: "2026-12-01T10:00:00.000Z", by: { id: "u-1", name: "Ada" } };

function withHistory(...given: [unknown?]) {
  const answer = given.length === 0 ? { entries: [entry] } : given[0];
  const calls: { key: string; query: HistoryQuery; context: StorageContext | undefined }[] = [];
  const history = vi.fn(async (key: string, query: HistoryQuery, context?: StorageContext) => {
    calls.push({ key, query, context });
    return answer as never;
  });
  return { calls, history, ...setup({ history }) };
}

describe("history: off by default", () => {
  it("H1: without a history hook the route is 404", async () => {
    expect((await setup().call("GET", HISTORY)).status).toBe(404);
  });

  it("H1: and the served configuration advertises neither the capability nor the endpoint", async () => {
    const { body } = await setup().call("GET", `${MOUNT}/config`);
    expect([body.capabilities.includes("history"), "history" in body.endpoints]).toEqual([false, false]);
  });
});

describe("history: the served configuration", () => {
  it("H2: with a hook the capability is served", async () => {
    expect((await withHistory().call("GET", `${MOUNT}/config`)).body.capabilities).toContain("history");
  });

  it("H2: and the endpoint template is served, absolute, under the mount point", async () => {
    expect((await withHistory().call("GET", `${MOUNT}/config`)).body.endpoints.history).toBe(`${ORIGIN}${MOUNT}/keys/{key}/history`);
  });

  it("H2: the other endpoints are kept", async () => {
    const { body } = await withHistory().call("GET", `${MOUNT}/config`);
    expect(body.endpoints.values).toBe(`${ORIGIN}${MOUNT}/keys/{key}`);
  });
});

describe("history: reading", () => {
  it("H3: answers the hook's entries", async () => {
    expect((await withHistory().call("GET", HISTORY)).body).toEqual({ entries: [entry] });
  });

  it("H3: the hook is called with the decoded key", async () => {
    const { call, calls } = withHistory();
    await call("GET", `${MOUNT}/keys/${encodeURIComponent("a/b c")}/history`);
    expect(calls[0]?.key).toBe("a/b c");
  });

  it("H4: with no query the hook is asked for every Locale from the start", async () => {
    const { call, calls } = withHistory();
    await call("GET", HISTORY);
    expect(calls[0]?.query).toEqual({});
  });

  it("H4: a locale narrows the query", async () => {
    const { call, calls } = withHistory();
    await call("GET", `${HISTORY}?locale=da`);
    expect(calls[0]?.query).toEqual({ locale: "da" });
  });

  it("H4: a cursor is passed on as it was sent", async () => {
    const { call, calls } = withHistory();
    await call("GET", `${HISTORY}?cursor=${encodeURIComponent("after:r2")}`);
    expect(calls[0]?.query).toEqual({ cursor: "after:r2" });
  });

  it("H4: an empty cursor or locale means none", async () => {
    const { call, calls } = withHistory();
    await call("GET", `${HISTORY}?cursor=&locale=`);
    expect(calls[0]?.query).toEqual({});
  });

  it("H5: an unconfigured locale is 400 naming the configured ones", async () => {
    const reply = await withHistory().call("GET", `${HISTORY}?locale=xx`);
    expect([reply.status, reply.body.error]).toEqual([400, 'unknown locale "xx" -- configured: [en, da, es, fr]']);
  });

  it("H5: and the hook is not asked", async () => {
    const { call, history } = withHistory();
    await call("GET", `${HISTORY}?locale=xx`);
    expect(history).not.toHaveBeenCalled();
  });

  it("H6: a next cursor is answered", async () => {
    expect((await withHistory({ entries: [entry], next: "c-2" }).call("GET", HISTORY)).body).toEqual({ entries: [entry], next: "c-2" });
  });

  it("H6: an empty next cursor is left out", async () => {
    expect((await withHistory({ entries: [entry], next: "" }).call("GET", HISTORY)).body).toEqual({ entries: [entry] });
  });

  it("H7: a hook that has nothing answers an empty list", async () => {
    expect((await withHistory(undefined).call("GET", HISTORY)).body).toEqual({ entries: [] });
  });

  it("H7: null is nothing too", async () => {
    expect((await withHistory(null).call("GET", HISTORY)).body).toEqual({ entries: [] });
  });

  it("H8: the hook is told who is asking", async () => {
    const { calls, call } = (() => {
      const recorded: { context: StorageContext | undefined }[] = [];
      const history = async (_key: string, _query: HistoryQuery, context?: StorageContext) => {
        recorded.push({ context });
        return { entries: [] };
      };
      return { calls: recorded, ...setup({ history, authorize: () => ({ identity: { id: "u-9", name: "Grace" } }) }) };
    })();
    await call("GET", HISTORY);
    expect(calls[0]?.context).toEqual({ identity: { id: "u-9", name: "Grace" } });
  });

  it("H9: reading history is a read: a check that refuses reads answers 401", async () => {
    const history = vi.fn(async () => ({ entries: [] }));
    const { call } = setup({ history, authorize: ({ operation }) => operation !== "read" });
    expect([(await call("GET", HISTORY)).status, history.mock.calls.length]).toEqual([401, 0]);
  });

  it("H10: only GET is allowed", async () => {
    const reply = await withHistory().call("PUT", HISTORY, { body: { locale: "da", value: "x" } });
    expect([reply.status, reply.headers.get("allow")]).toEqual([405, "GET"]);
  });

  it("H11: a key named history is still just a key", async () => {
    const { call } = withHistory();
    expect((await call("GET", `${MOUNT}/keys/history`)).body).toEqual({ locales: {} });
  });

  it("H11: an empty key is 404", async () => {
    expect((await withHistory().call("GET", `${MOUNT}/keys//history`)).status).toBe(404);
  });

  it("H11: anything after history is 404", async () => {
    expect((await withHistory().call("GET", `${HISTORY}/more`)).status).toBe(404);
  });
});

describe("history: entries are rebuilt", () => {
  it("H12: members the wire does not define are dropped", async () => {
    const leaky = { ...entry, email: "ada@example.com", by: { id: "u-1", name: "Ada", email: "ada@example.com" }, row: { secret: 1 } };
    expect((await withHistory({ entries: [leaky] }).call("GET", HISTORY)).body.entries).toEqual([entry]);
  });

  it("H12: optional members are optional", async () => {
    const bare = { id: "r1", locale: "en", at: "2026-12-01T10:00:00.000Z" };
    expect((await withHistory({ entries: [bare] }).call("GET", HISTORY)).body.entries).toEqual([bare]);
  });

  it("H12: an author with no name keeps the id", async () => {
    const answer = { entries: [{ ...entry, by: { id: "u-1" } }] };
    expect((await withHistory(answer).call("GET", HISTORY)).body.entries[0].by).toEqual({ id: "u-1" });
  });

  it("H13: a Date is sent as ISO 8601", async () => {
    const answer = { entries: [{ ...entry, at: new Date("2026-12-01T10:00:00.000Z") }] };
    expect((await withHistory(answer).call("GET", HISTORY)).body.entries[0].at).toBe("2026-12-01T10:00:00.000Z");
  });

  it("H13: a numeric id is sent as text", async () => {
    const answer = { entries: [{ ...entry, id: 42 }] };
    expect((await withHistory(answer).call("GET", HISTORY)).body.entries[0].id).toBe("42");
  });

  it.each([
    ["no id", { ...entry, id: undefined }],
    ["an empty id", { ...entry, id: "" }],
    ["no locale", { ...entry, locale: undefined }],
    ["no time", { ...entry, at: undefined }],
    ["a time that is not a date", { ...entry, at: "yesterday" }],
    ["an invalid Date", { ...entry, at: new Date(Number.NaN) }],
    ["a value that is not a string", { ...entry, value: 3 }],
    ["fields that are not an object", { ...entry, fields: "x" }],
    ["a field that is not a string", { ...entry, fields: { status: 1 } }],
    ["an author without an id", { ...entry, by: { name: "Ada" } }],
    ["an author name that is not a string", { ...entry, by: { id: "u-1", name: 3 } }],
  ])("H14: an entry with %s is the Developer's bug: 500, and onError names it", async (_name, bad) => {
    const onError = vi.fn();
    const { call } = setup({ history: async () => ({ entries: [entry, bad] }) as never, onError });
    const reply = await call("GET", HISTORY);
    expect([reply.status, reply.body.code, String(onError.mock.calls[0]?.[0])]).toEqual([500, "internal-error", expect.stringContaining("history entry 1")]);
  });

  it("H14: entries that are not a list are a 500", async () => {
    const { call } = setup({ history: async () => ({ entries: "nope" }) as never, onError: () => undefined });
    expect((await call("GET", HISTORY)).status).toBe(500);
  });

  it("H14: a next cursor that is not a string is a 500", async () => {
    const { call } = setup({ history: async () => ({ entries: [], next: 3 }) as never, onError: () => undefined });
    expect((await call("GET", HISTORY)).status).toBe(500);
  });

  it("H15: a hook that throws is a 500 with the generic body", async () => {
    const { call } = setup({
      history: async () => {
        throw new Error("postgres://user:secret@db");
      },
      onError: () => undefined,
    });
    const reply = await call("GET", HISTORY);
    expect([reply.status, reply.body]).toEqual([500, { error: "internal error", code: "internal-error" }]);
  });
});
