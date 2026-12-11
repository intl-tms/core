import { describe, expect, it } from "vitest";
import { REQUEST_BODY_MAX_BYTES, WRITE_VALUE_MAX_LENGTH } from "../src/handler.js";
import { MOUNT, setup } from "./support/harness.js";

// The handler bounds what it reads and stores: a body is read only up to a
// limit, and a value is stored only up to a length, so one caller cannot make
// the server, the store or another Editor's panel carry an unbounded string.

const PATH = `${MOUNT}/keys/k`;

describe("request body size", () => {
  it("a body over the limit is 413 and is not parsed", async () => {
    const rawBody = JSON.stringify({ locale: "da", value: "x".repeat(REQUEST_BODY_MAX_BYTES) });
    const reply = await setup().call("PUT", PATH, { rawBody });
    expect([reply.status, reply.body.code]).toEqual([413, "payload-too-large"]);
  });

  it("a declared Content-Length over the limit is 413 before anything is read", async () => {
    const { handler } = setup();
    let read = false;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        read = true;
        controller.enqueue(new TextEncoder().encode("{}"));
        controller.close();
      },
    }, { highWaterMark: 0 });
    const request = new Request(`https://app.test${PATH}`, {
      method: "PUT",
      headers: { "content-type": "application/json", "content-length": String(REQUEST_BODY_MAX_BYTES + 1) },
      body,
      duplex: "half",
    } as RequestInit);
    const response = await handler(request);
    expect(response.status).toBe(413);
    expect(read).toBe(false);
  });

  it("a body at the limit is read", async () => {
    const value = "x".repeat(Math.min(WRITE_VALUE_MAX_LENGTH, REQUEST_BODY_MAX_BYTES - 100));
    const reply = await setup().call("PUT", PATH, { body: { locale: "da", value } });
    expect(reply.status).toBe(200);
  });
});

describe("stored string length", () => {
  it(`a value longer than ${WRITE_VALUE_MAX_LENGTH} characters is 400`, async () => {
    const reply = await setup().call("PUT", PATH, { body: { locale: "da", value: "x".repeat(WRITE_VALUE_MAX_LENGTH + 1) } });
    expect([reply.status, reply.body.error]).toEqual([400, `value is longer than ${WRITE_VALUE_MAX_LENGTH} characters`]);
  });

  it(`a field longer than ${WRITE_VALUE_MAX_LENGTH} characters is 400`, async () => {
    const reply = await setup().call("PUT", PATH, { body: { locale: "da", fields: { note: "x".repeat(WRITE_VALUE_MAX_LENGTH + 1) } } });
    expect([reply.status, reply.body.error]).toEqual([400, `field "note" is longer than ${WRITE_VALUE_MAX_LENGTH} characters`]);
  });

  it(`a value of ${WRITE_VALUE_MAX_LENGTH} characters is stored`, async () => {
    const reply = await setup().call("PUT", PATH, { body: { locale: "da", value: "x".repeat(WRITE_VALUE_MAX_LENGTH) } });
    expect(reply.status).toBe(200);
  });
});
