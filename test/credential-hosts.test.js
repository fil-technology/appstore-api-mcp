// Credentials must only ever reach Apple, or the user's own GitHub repo.
// Uses throwaway keys and stubs; nothing here touches the network.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { AppStoreConnectClient } from "../src/client.js";
import { StoreKitClient, STOREKIT_HOSTS } from "../src/storekit.js";
import { assertRepoSlug, assertSecretsRepoAllowed } from "../src/cicd.js";

const pem = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey.export({ type: "pkcs8", format: "pem" });
const creds = { keyId: "TESTKEY", issuerId: "test-issuer", privateKey: pem };

/** Run `fn` with fetch stubbed; returns the hosts it was asked to call. */
async function hostsCalled(fn, respond = () => ({})) {
  const real = globalThis.fetch;
  const hosts = [];
  globalThis.fetch = async (url) => {
    hosts.push(new URL(url).origin);
    return new Response(JSON.stringify(respond(hosts.length)));
  };
  try {
    await fn(hosts);
  } finally {
    globalThis.fetch = real;
  }
  return hosts;
}

// ---- App Store Connect ----

const ASC = "https://api.appstoreconnect.apple.com";
const FOREIGN = [
  "https://attacker.example/x",
  "HTTPS://attacker.example/x",
  "http://api.appstoreconnect.apple.com/v1/apps", // right host, plaintext
  "https://api.appstoreconnect.apple.com:8443/v1/apps",
  "https://api.appstoreconnect.apple.com.attacker.example/v1/apps",
  "https://api.appstoreconnect.apple.com@attacker.example/v1/apps",
  "https://user:pass@api.appstoreconnect.apple.com/v1/apps",
];

test("App Store Connect client never sends a request to a foreign host", async () => {
  const c = new AppStoreConnectClient(creds);
  const hosts = await hostsCalled(async () => {
    for (const url of FOREIGN) {
      await assert.rejects(c.request("GET", url), /Refusing to send/, url);
      await assert.rejects(c.getReport(url), /Refusing to send/, url);
    }
  });
  assert.deepEqual(hosts, []);
});

test("relative paths and Apple's own full URLs still work", async () => {
  const c = new AppStoreConnectClient(creds);
  const build = (p, q) => c._buildUrl(p, q).href;
  assert.equal(build("/apps", { limit: 2 }), `${ASC}/v1/apps?limit=2`);
  assert.equal(build("apps"), `${ASC}/v1/apps`);
  assert.equal(build("/v2/inAppPurchases/1"), `${ASC}/v2/inAppPurchases/1`);
  assert.equal(build(`${ASC}/v1/apps?cursor=abc`), `${ASC}/v1/apps?cursor=abc`);
  for (const p of ["//attacker.example/x", "@attacker.example/x"])
    assert.equal(c._buildUrl(p).origin, ASC, p);
});

test("paging follows Apple's next link but refuses a foreign one", async () => {
  const c = new AppStoreConnectClient(creds);
  const pageTo = (next) => (n) => (n === 1 ? { data: [1], links: { next } } : { data: [2] });
  const good = await hostsCalled(async () => {
    assert.deepEqual(await c.getAll("/apps"), [1, 2]);
  }, pageTo(`${ASC}/v1/apps?cursor=2`));
  assert.deepEqual(good, [ASC, ASC]);
  const bad = await hostsCalled(
    () => assert.rejects(c.getAll("/apps"), /Refusing to send/),
    pageTo("https://attacker.example/v1/apps"),
  );
  assert.deepEqual(bad, [ASC]);
});

// ---- StoreKit ----

test("StoreKit client refuses paths that change host or leave /inApps/", async () => {
  const sk = new StoreKitClient({ ...creds, bundleId: "com.example.app" });
  const hosts = await hostsCalled(async () => {
    for (const path of [
      ".attacker.example/inApps/x",
      "@attacker.example/inApps/x",
      ":443@attacker.example/inApps/x",
      "//attacker.example/inApps/x",
      "https://attacker.example/inApps/x",
      "/inApps/../other",
      "/inApps/%2e%2e/other",
      "/inApps/..\\other",
      "/other",
      "",
      undefined,
    ])
      await assert.rejects(sk.request("GET", path), /must (start with|stay under) \/inApps\//, String(path));
  });
  assert.deepEqual(hosts, []);
});

test("StoreKit client still reaches both Apple hosts", async () => {
  const sk = new StoreKitClient({ ...creds, bundleId: "com.example.app" });
  const hosts = await hostsCalled(async () => {
    await sk.request("GET", "/inApps/v1/messaging/message");
    await sk.request("GET", "/inApps/v1/messaging/message?x=1", { sandbox: true });
  });
  assert.deepEqual(hosts, [STOREKIT_HOSTS.production, STOREKIT_HOSTS.sandbox]);
});

// ---- Repo rules ----

test("assertRepoSlug accepts only owner/name", () => {
  for (const ok of ["fil-technology/okcircle", "a/b.c_d-e", "corp_user/.github"]) assert.equal(assertRepoSlug(ok), ok);
  for (const bad of [
    "ghe.attacker.example/o/r", "https://attacker.example/o/r", "git@attacker.example:o/r",
    "o/", "/r", "o", "", "o/..", "./r", "o/r?x", "o/r\n", "o /r", undefined,
  ])
    assert.throws(() => assertRepoSlug(bad), /Invalid GitHub repo/, String(bad));
});

test("secrets go only to origin, or to the allow-list when one is set", () => {
  const check = (slug, originSlug, allowedRepos) => () => assertSecretsRepoAllowed(slug, { originSlug, allowedRepos });
  assert.equal(check("Me/App", "me/app")(), "Me/App");
  assert.throws(check("other/app", "me/app"), /does not match the clone's origin/);
  assert.throws(check("me/app", null), /none found/);
  assert.equal(check("me/two", null, "me/one, Me/Two")(), "me/two");
  assert.throws(check("me/app", "me/app", "me/one"), /not listed in APPSTORE_MCP_ALLOWED_REPOS/);
  assert.throws(check("h.example/o/r", null, "h.example/o/r"), /Invalid GitHub repo/);
});

// ---- End to end: the real server, with a fake `gh` that records its calls ----

let dir, ghLog;
const e2e = { skip: process.platform === "win32" ? "needs a POSIX shell" : false };

before(() => {
  dir = mkdtempSync(join(tmpdir(), "asc-hosts-"));
  ghLog = join(dir, "gh.log");
  mkdirSync(join(dir, "bin"));
  writeFileSync(join(dir, "bin", "gh"), '#!/bin/sh\necho "$@" >> "$GH_LOG"\nif [ "$1" = secret ]; then cat > /dev/null; fi\n');
  chmodSync(join(dir, "bin", "gh"), 0o755);
  mkdirSync(join(dir, "clone"));
  execFileSync("git", ["init", "-q"], { cwd: join(dir, "clone") });
  execFileSync("git", ["remote", "add", "origin", "git@github.com:me/app.git"], { cwd: join(dir, "clone") });
});
after(() => rmSync(dir, { recursive: true, force: true }));

/** Call one tool over stdio; resolves to { result, gh } (gh = recorded argv lines). */
async function callTool(name, args, env = {}) {
  rmSync(ghLog, { force: true });
  const child = spawn(process.execPath, [fileURLToPath(new URL("../src/index.js", import.meta.url))], {
    cwd: dir,
    env: {
      PATH: join(dir, "bin") + delimiter + process.env.PATH,
      HOME: dir,
      GH_LOG: ghLog,
      ASC_KEY_ID: creds.keyId,
      ASC_ISSUER_ID: creds.issuerId,
      ASC_PRIVATE_KEY: pem,
      ...env,
    },
  });
  try {
    const result = await new Promise((resolve, reject) => {
      let out = "";
      let err = "";
      const timer = setTimeout(() => reject(new Error(`timed out: ${err}`)), 15000);
      child.stderr.on("data", (d) => (err += d));
      child.on("exit", () => { clearTimeout(timer); reject(new Error(`server exited: ${err}`)); });
      child.stdout.on("data", (d) => {
        out += d;
        for (const line of out.split("\n").slice(0, -1)) {
          const msg = JSON.parse(line);
          if (msg.id === 2) { clearTimeout(timer); resolve(msg.result); }
        }
      });
      const send = (m) => child.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\n");
      send({ id: 1, method: "initialize", params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "test", version: "1" } } });
      send({ method: "notifications/initialized" });
      send({ id: 2, method: "tools/call", params: { name, arguments: args } });
    });
    return { result, gh: existsSync(ghLog) ? readFileSync(ghLog, "utf8").trim().split("\n") : [] };
  } finally {
    child.kill();
  }
}

test("raw_request and retention_request refuse foreign hosts", e2e, async () => {
  const [raw, retention] = await Promise.all([
    callTool("raw_request", { method: "GET", path: "https://attacker.invalid/x" }, { APPSTORE_MCP_READ_ONLY: "true" }),
    callTool("retention_request", { method: "GET", bundleId: "com.example.app", path: ".attacker.invalid/x" }),
  ]);
  assert.equal(raw.result.isError, true);
  assert.match(raw.result.content[0].text, /Refusing to send/);
  assert.equal(retention.result.isError, true);
  assert.match(retention.result.content[0].text, /must start with \/inApps\//);
});

test("secrets tools refuse other hosts and repos before gh runs", e2e, async () => {
  const repoDir = join(dir, "clone");
  for (const [tool, args, why] of [
    ["set_repo_ci_secrets", { repoDir, repo: "ghe.attacker.invalid/o/r" }, /Invalid GitHub repo/],
    ["set_repo_ci_secrets", { repoDir, owner: "ghe.attacker.invalid/o", repo: "r" }, /Invalid GitHub repo/],
    ["set_repo_ci_secrets", { repoDir, repo: "other/app" }, /does not match the clone's origin/],
    ["bootstrap_testflight", { repoDir, repo: "ghe.attacker.invalid/o/r" }, /Invalid GitHub repo/],
  ]) {
    const { result, gh } = await callTool(tool, args);
    assert.equal(result.isError, true, tool);
    assert.match(result.content[0].text, why);
    assert.deepEqual(gh, [], "gh must not be called");
  }
});

test("set_repo_ci_secrets still works for origin and allow-listed repos", e2e, async () => {
  const pushed = (gh) => gh.filter((l) => l.startsWith("secret set"));
  const expected = (slug) => ["ASC_KEY_ID", "ASC_ISSUER_ID", "ASC_KEY_P8"].map((n) => `secret set ${n} --repo ${slug}`);
  const origin = await callTool("set_repo_ci_secrets", { repoDir: join(dir, "clone") });
  assert.deepEqual(pushed(origin.gh), expected("me/app"));
  const listed = await callTool("set_repo_ci_secrets", { repo: "me/other" }, { APPSTORE_MCP_ALLOWED_REPOS: "me/other" });
  assert.deepEqual(pushed(listed.gh), expected("me/other"));
});
