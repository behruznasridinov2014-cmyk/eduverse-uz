import assert from "node:assert/strict";
import { test } from "node:test";
import { customFetch } from "../src/custom-fetch.ts";

test("includes cookie credentials for browser session authentication", async () => {
  const originalFetch = globalThis.fetch;
  let credentials: RequestCredentials | undefined;

  globalThis.fetch = async (_input, init) => {
    credentials = init?.credentials;
    return Response.json({ ok: true });
  };

  try {
    await customFetch("/api/auth/me");
    assert.equal(credentials, "include");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("preserves an explicitly selected credentials mode", async () => {
  const originalFetch = globalThis.fetch;
  let credentials: RequestCredentials | undefined;

  globalThis.fetch = async (_input, init) => {
    credentials = init?.credentials;
    return Response.json({ ok: true });
  };

  try {
    await customFetch("/api/healthz", { credentials: "omit" });
    assert.equal(credentials, "omit");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("the same GET asked twice at once goes to the server once, each caller gets its own copy", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    await new Promise((resolve) => setTimeout(resolve, 5));
    return Response.json({ items: [1, 2] });
  };
  try {
    const [a, b] = await Promise.all([
      customFetch<{ items: number[] }>("/api/me/today", { method: "GET" }),
      customFetch<{ items: number[] }>("/api/me/today"),
    ]);
    assert.equal(calls, 1);
    assert.deepEqual(a, b);
    a.items.push(3);
    assert.deepEqual(b.items, [1, 2]);
    // Once the answer came back, the next request asks the server again.
    await customFetch("/api/me/today");
    assert.equal(calls, 2);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("writes and requests with their own options are never merged", async () => {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    return Response.json({ ok: true });
  };
  try {
    await Promise.all([
      customFetch("/api/me/avatar", { method: "PUT", body: "{}" }),
      customFetch("/api/me/avatar", { method: "PUT", body: "{}" }),
      customFetch("/api/me/today", { cache: "no-store" }),
      customFetch("/api/me/today", { cache: "no-store" }),
    ]);
    assert.equal(calls, 4);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
