import { describe, expect, it } from "vitest";
import { createClient } from "../src/client.js";
import { BASE, clientConfig, fakeRequest, jsonResponse, textResponse } from "./support/fakes.js";

const HISTORY = `${BASE}/keys/{key}/history`;
const withHistory = { ...clientConfig, endpoints: { ...clientConfig.endpoints, history: HISTORY } };
const entry = { id: "r2", locale: "da", value: "Hej", fields: { status: "approved" }, at: "2026-12-01T10:00:00.000Z", by: { id: "u-1", name: "Ada" } };

function harness(respond: Parameters<typeof fakeRequest>[0] = () => jsonResponse(200, { entries: [entry] }), config: Parameters<typeof createClient>[0]["getConfig"] = () => withHistory) {
  const fake = fakeRequest(respond);
  return { client: createClient({ getConfig: config, request: fake.request }), ...fake };
}

describe("client: reading history", () => {
  it("HC1: with no history endpoint the feature is off: no request, not an error", async () => {
    const { client, calls } = harness(undefined, () => clientConfig);
    expect([await client.readHistory("a"), calls.length]).toEqual([{ entries: [], error: false, configured: false }, 0]);
  });

  it("HC1: with no configuration loaded the feature is off", async () => {
    expect(await harness(undefined, () => undefined).client.readHistory("a")).toEqual({ entries: [], error: false, configured: false });
  });

  it("HC2: GETs the key's history address", async () => {
    const { client, calls } = harness();
    await client.readHistory("a/b c");
    expect([calls[0]?.url, calls[0]?.init.method]).toEqual([`${BASE}/keys/a%2Fb%20c/history`, "GET"]);
  });

  it("HC2: a locale and a cursor travel as the query", async () => {
    const { client, calls } = harness();
    await client.readHistory("a", { locale: "da", cursor: "after:r2 &x" });
    const url = new URL(calls[0]!.url);
    expect([url.pathname, url.searchParams.get("locale"), url.searchParams.get("cursor")]).toEqual(["/api/tms/keys/a/history", "da", "after:r2 &x"]);
  });

  it("HC2: an empty query adds nothing to the address", async () => {
    const { client, calls } = harness();
    await client.readHistory("a", { locale: "", cursor: "" });
    expect(calls[0]?.url).toBe(`${BASE}/keys/a/history`);
  });

  it("HC3: answers the entries", async () => {
    expect(await harness().client.readHistory("a")).toEqual({ entries: [entry], error: false, configured: true });
  });

  it("HC3: and where the next page starts", async () => {
    const { client } = harness(() => jsonResponse(200, { entries: [entry], next: "c-2" }));
    expect(await client.readHistory("a")).toEqual({ entries: [entry], next: "c-2", error: false, configured: true });
  });

  it("HC4: an entry that does not fit the wire is dropped, the rest kept", async () => {
    const bad = [{ ...entry, id: 3 }, { ...entry, at: "never" }, { ...entry, value: 1 }, { ...entry, fields: { a: 1 } }, { ...entry, by: { name: "x" } }, null, "x"];
    const { client } = harness(() => jsonResponse(200, { entries: [...bad, entry] }));
    expect((await client.readHistory("a")).entries).toEqual([entry]);
  });

  it("HC4: members the wire does not define are dropped", async () => {
    const { client } = harness(() => jsonResponse(200, { entries: [{ ...entry, extra: 1, by: { id: "u-1", name: "Ada", email: "e" } }] }));
    expect((await client.readHistory("a")).entries).toEqual([entry]);
  });

  it("HC4: a next that is not a string is ignored", async () => {
    const { client } = harness(() => jsonResponse(200, { entries: [], next: 3 }));
    expect(await client.readHistory("a")).toEqual({ entries: [], error: false, configured: true });
  });

  it("HC5: a body that is not a page is an error of class unknown", async () => {
    const { client } = harness(() => jsonResponse(200, [entry]));
    const result = await client.readHistory("a");
    expect([result.error, result.failure?.class, result.failure?.reason]).toEqual([true, "unknown", "the response was not a page of history"]);
  });

  it("HC5: a body that is not JSON is an error", async () => {
    expect((await harness(() => textResponse(200, "<html>")).client.readHistory("a")).error).toBe(true);
  });

  it("HC6: a 401 is unauthenticated", async () => {
    const result = await harness(() => jsonResponse(401, { error: "unauthorized", code: "unauthorized" })).client.readHistory("a");
    expect([result.error, result.configured, result.failure?.class]).toEqual([true, true, "unauthenticated"]);
  });

  it("HC6: a request that throws is a failure, never a rejection", async () => {
    const result = await harness(() => {
      throw new TypeError("Failed to fetch");
    }).client.readHistory("a");
    expect([result.error, result.entries]).toEqual([true, []]);
  });
});
