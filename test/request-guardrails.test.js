// The safety switches must hold for the request being sent, whichever tool sends it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { readFileSync } from "node:fs";
import { isWriteTool, requestBlockReason, writeBlockReason } from "../src/guardrails.js";
import { AppStoreConnectClient } from "../src/client.js";

const RELEASE = { APPSTORE_MCP_ALLOW_RELEASE: "false" };
const PRICES = { APPSTORE_MCP_ALLOW_PRICE_CHANGES: "false" };
const REPLIES = { APPSTORE_MCP_ALLOW_REVIEW_REPLIES: "false" };
const TESTFLIGHT = { APPSTORE_MCP_ALLOW_EXTERNAL_TESTFLIGHT: "false" };
const READ_ONLY = { APPSTORE_MCP_READ_ONLY: "true" };

const GATED = [
  [RELEASE, "POST", "/v1/appStoreVersionReleaseRequests"],
  [RELEASE, "PATCH", "/v1/appStoreVersionPhasedReleases/1"],
  [RELEASE, "POST", "/v1/endAppAvailabilityPreOrders"],
  [PRICES, "POST", "/v1/appPriceSchedules"],
  [PRICES, "POST", "/v1/inAppPurchasePriceSchedules"],
  [PRICES, "POST", "/v1/subscriptionPrices"],
  [PRICES, "DELETE", "/v1/subscriptionPrices/1"],
  [REPLIES, "POST", "/v1/customerReviewResponses"],
  [TESTFLIGHT, "POST", "/v1/betaAppReviewSubmissions"],
];

test("each switch blocks its own endpoints, and nothing when unset", () => {
  for (const [env, method, path] of GATED) {
    assert.match(requestBlockReason(method, path, undefined, env), /^Blocked: .* is disabled/, path);
    assert.equal(requestBlockReason(method, path, undefined, {}), null, path);
    assert.equal(requestBlockReason("GET", path, undefined, env), null, path);
    for (const [other] of GATED)
      if (other !== env) assert.equal(requestBlockReason(method, path, undefined, other), null, path);
  }
});

test("odd casing and percent-encoding don't get around a switch", () => {
  for (const path of ["/v1/APPSTOREVERSIONRELEASEREQUESTS", "/v1/appStoreVersion%52eleaseRequests", "/v1//appStoreVersionReleaseRequests/"])
    assert.ok(requestBlockReason("post", path, undefined, RELEASE), path);
});

test("prices sent through another resource's endpoint are blocked", () => {
  const body = { data: { type: "subscriptions", id: "1" }, included: [{ type: "subscriptionPrices", id: "${p}" }] };
  assert.match(requestBlockReason("PATCH", "/v1/subscriptions/1", body, PRICES), /changing prices/);
  assert.equal(requestBlockReason("PATCH", "/v1/subscriptions/1", { data: body.data }, PRICES), null);
});

test("release switch blocks automatic and scheduled release, not manual", () => {
  const check = (attributes, env = RELEASE) =>
    requestBlockReason("PATCH", "/v1/appStoreVersions/1", { data: { type: "appStoreVersions", id: "1", attributes } }, env);
  assert.match(check({ releaseType: "AFTER_APPROVAL" }), /Only releaseType MANUAL/);
  assert.match(check({ releaseType: "SCHEDULED", earliestReleaseDate: "2027-01-01T00:00:00Z" }), /releasing a version/);
  assert.match(check({ earliestReleaseDate: "2027-01-01T00:00:00Z" }), /releasing a version/);
  assert.equal(check({ releaseType: "MANUAL" }), null);
  assert.equal(check({ usesIdfa: false }), null);
  assert.equal(check({ releaseType: "AFTER_APPROVAL" }, {}), null);
});

test("read-only mode blocks every non-GET request", () => {
  for (const m of ["POST", "PATCH", "PUT", "DELETE", "delete"])
    assert.match(requestBlockReason(m, "/v1/anything", undefined, READ_ONLY), /READ-ONLY/);
  assert.equal(requestBlockReason("GET", "/v1/apps", undefined, READ_ONLY), null);
});

test("request_analytics_report counts as a write", () => {
  assert.ok(isWriteTool("request_analytics_report"));
  assert.match(writeBlockReason("request_analytics_report", {}, READ_ONLY), /READ-ONLY/);
  assert.equal(isWriteTool("get_analytics_report_data"), false);
});

test("the client enforces the switches before anything is sent", async () => {
  const privateKey = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ type: "pkcs8", format: "pem" });
  const client = new AppStoreConnectClient({ keyId: "TESTKEY", issuerId: "test-issuer", privateKey });
  const realFetch = globalThis.fetch;
  const sent = [];
  globalThis.fetch = async (url, { method }) => {
    sent.push(`${method} ${new URL(url).pathname}`);
    return new Response("{}");
  };
  process.env.APPSTORE_MCP_ALLOW_RELEASE = "false";
  try {
    for (const path of ["/appStoreVersionReleaseRequests", "/apps/../appStoreVersionReleaseRequests", "https://api.appstoreconnect.apple.com/v1/appStoreVersionReleaseRequests"])
      await assert.rejects(client.request("POST", path, { body: {} }), /releasing a version is disabled/, path);
    assert.deepEqual(sent, []);
    await client.patch("/appStoreVersionLocalizations/1", { data: { type: "appStoreVersionLocalizations", id: "1" } });
    assert.deepEqual(sent, ["PATCH /v1/appStoreVersionLocalizations/1"]);
  } finally {
    delete process.env.APPSTORE_MCP_ALLOW_RELEASE;
    globalThis.fetch = realFetch;
  }
});

test("every tool that writes to App Store Connect is listed as a write", () => {
  const src = readFileSync(new URL("../src/index.js", import.meta.url), "utf8");
  const missing = src
    .split(/^    name: "/m)
    .slice(1)
    .filter((block) => /client\.(post|patch|delete)\(/.test(block))
    .map((block) => block.slice(0, block.indexOf('"')))
    .filter((name) => !isWriteTool(name));
  assert.deepEqual(missing, []);
});
