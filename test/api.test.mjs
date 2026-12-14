import test from "node:test";
import assert from "node:assert/strict";
import { requestExchange } from "../public/api.js";

test("local requests use the local API without exposing a name list", async () => {
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (url, options) => {
    requests.push({ url, options });
    return { ok: true, json: async () => ({ mode: "pruebas" }) };
  };
  try {
    await requestExchange("info");
    await requestExchange("consultar", { name: "Example Family" });
    assert.equal(requests[0].url, "/api/info");
    assert.equal(requests[0].options.method, "GET");
    assert.equal(requests[1].url, "/api/consultar");
    assert.equal(
      requests[1].options.headers["Content-Type"],
      "application/json",
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Apps Script uses a simple POST and propagates server errors", async () => {
  const originalFetch = globalThis.fetch;
  let observed;
  globalThis.fetch = async (url, options) => {
    observed = { url, options };
    return { ok: true, json: async () => ({ error: "Identity not found" }) };
  };
  try {
    await assert.rejects(
      requestExchange(
        "consultar",
        { name: "Example Family" },
        "https://script.google.com/macros/s/example/exec",
      ),
      /Identity not found/,
    );
    assert.equal(observed.options.method, "POST");
    assert.equal(
      observed.options.headers["Content-Type"],
      "text/plain;charset=UTF-8",
    );
    assert.equal(observed.options.credentials, "omit");
    const body = JSON.parse(observed.options.body);
    assert.equal(body.action, "consultar");
    assert.equal(body.name, "Example Family");
    assert.ok(body.requestId);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
