import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  validateRetentionMessage,
  newMessageId,
  RETENTION_LIMITS,
  STOREKIT_HOSTS,
  StoreKitClient,
} from "../src/storekit.js";
import { isWriteTool, writeBlockReason } from "../src/guardrails.js";

// ---- Message validation ----

test("validateRetentionMessage: a good message has no problems", () => {
  assert.deepEqual(
    validateRetentionMessage({ header: "Don't go!", body: "You'll lose your streak.", bulletPoints: ["Full history", "Pattern Builder"] }),
    [],
  );
});

test("validateRetentionMessage: flags missing header/body", () => {
  const p = validateRetentionMessage({ header: "", body: "" });
  assert.ok(p.some((x) => /header is required/.test(x)));
  assert.ok(p.some((x) => /body is required/.test(x)));
});

test("validateRetentionMessage: enforces Apple's length limits", () => {
  const p = validateRetentionMessage({
    header: "x".repeat(RETENTION_LIMITS.header + 1),
    body: "y".repeat(RETENTION_LIMITS.body + 1),
    bulletPoints: ["z".repeat(RETENTION_LIMITS.bulletText + 1)],
    image: { altText: "a".repeat(RETENTION_LIMITS.imageAltText + 1) },
  });
  assert.ok(p.some((x) => /header is \d+ chars/.test(x)));
  assert.ok(p.some((x) => /body is \d+ chars/.test(x)));
  assert.ok(p.some((x) => /bullet 1/.test(x)));
  assert.ok(p.some((x) => /altText/.test(x)));
});

test("validateRetentionMessage: caps bullet count at 5", () => {
  const p = validateRetentionMessage({ header: "h", body: "b", bulletPoints: ["1", "2", "3", "4", "5", "6"] });
  assert.ok(p.some((x) => /max is 5/.test(x)));
});

test("newMessageId returns a v4 UUID", () => {
  assert.match(newMessageId(), /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
});

// ---- Client ----

test("StoreKitClient.configured reflects key material", () => {
  assert.equal(new StoreKitClient({}).configured(), false);
  assert.equal(new StoreKitClient({ keyId: "K", issuerId: "I", privateKey: "pem" }).configured(), true);
});

test("StoreKitClient requires a bundleId to mint a token", async () => {
  const c = new StoreKitClient({ keyId: "K", issuerId: "I", privateKey: "-----BEGIN PRIVATE KEY-----\n-----END PRIVATE KEY-----" });
  await assert.rejects(() => c._token(), /bundleId is required/);
});

test("StoreKit hosts are the storekit domains, not appstoreconnect", () => {
  assert.match(STOREKIT_HOSTS.production, /api\.storekit\.apple\.com$/);
  assert.match(STOREKIT_HOSTS.sandbox, /api\.storekit-sandbox\.apple\.com$/);
});

// ---- Guardrails ----

const WRITES = [
  "retention_upload_message",
  "retention_delete_message",
  "retention_set_default_message",
  "retention_delete_default_message",
  "retention_set_realtime_url",
  "retention_delete_realtime_url",
];
const READS = ["retention_doctor", "retention_list_messages", "retention_get_default_message", "retention_get_realtime_url"];

test("retention write tools are gated by read-only mode", () => {
  for (const t of WRITES) {
    assert.ok(isWriteTool(t), `${t} should be a write`);
    assert.match(writeBlockReason(t, {}, { APPSTORE_MCP_READ_ONLY: "true" }), /READ-ONLY/);
  }
});

test("retention read tools are not writes", () => {
  for (const t of READS) assert.equal(isWriteTool(t), false, `${t} should be read-only`);
});

test("retention_request is a write unless GET (like raw_request)", () => {
  assert.equal(isWriteTool("retention_request", { method: "GET" }), false);
  assert.equal(isWriteTool("retention_request", { method: "PUT" }), true);
  assert.equal(isWriteTool("retention_request", { method: "DELETE" }), true);
});

// ---- Registration ----

test("every retention tool is registered in index.js", () => {
  const src = readFileSync(new URL("../src/index.js", import.meta.url), "utf8");
  for (const t of [...WRITES, ...READS, "retention_request"])
    assert.ok(src.includes(`name: "${t}"`), `${t} is not registered`);
});
