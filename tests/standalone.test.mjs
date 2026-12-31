import { realpathSync } from "node:fs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { render } from "../scripts/build.mjs";
import { digest } from "../scripts/files.mjs";
import {
  account,
  fresh,
  name,
  origin,
  repository,
  verifyPackage,
} from "../scripts/guard.mjs";

const commit = "a".repeat(40);
test("source hashes, manifest, privacy headers and no local data", () => {
  const files = render(commit);
  const manifest = JSON.parse(files["app.manifest.json"]);
  assert.equal(manifest.repository, "https://github.com/loftwah/" + name);
  assert.ok(!("server.mjs" in files));
  assert.ok(
    files._headers
      .toString()
      .includes("connect-src 'self' https://composer.loftwah.com;"),
  );
  const receipt = JSON.parse(files["build.json"]);
  assert.equal(receipt.source, commit);
  for (const [file, bytes] of Object.entries(files))
    if (file !== "build.json")
      assert.equal(receipt.sha256[file], digest(bytes));
});
test("reject unrelated repository, account and host", () => {
  repository("git@github.com:loftwah/" + name + ".git");
  assert.throws(() =>
    repository("https://github.com/loftwah/" + name + "-other"),
  );
  assert.throws(
    () =>
      account({
        QUESTIONS_ORIGIN: origin,
        QUESTIONS_ACCOUNT_ID: "a".repeat(32),
      }),
    /ACCOUNT/,
  );
  assert.throws(() => account({ QUESTIONS_ORIGIN: origin + "/" }), /ORIGIN/);
});
test("accept only a fresh workers.dev target, using GET requests", async () => {
  const check = (subdomain, result, success = true) =>
    fresh("example", "placeholder", async (url, init) => {
      assert.equal(init.method, "GET");
      assert.equal(init.redirect, "error");
      const root =
        "https://api.cloudflare.com/client/v4/accounts/example/workers/";
      assert(
        [
          root + "scripts",
          root + "subdomain",
          root + "scripts-search?name=" + name,
        ].includes(url),
      );
      return Response.json({
        success,
        result: url.endsWith("/scripts")
          ? [{ id: "other" }]
          : url.endsWith("/subdomain")
            ? { subdomain }
            : result,
      });
    });
  await check("loftwah", []);
  await assert.rejects(check("other", []));
  await assert.rejects(check("loftwah", [{ name }]));
  await assert.rejects(check("loftwah", null));
  await assert.rejects(check("loftwah", [], false));
});
test("reject code, routes, wrong account, missing or modified assets", () => {
  const dir = mkdtempSync(resolve(realpathSync(tmpdir()), "questions-guard-"));
  const write = (path, value) => {
    const dest = join(dir, path);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, value);
  };
  const worker = {
    name,
    compatibilityDate: "2026-10-24",
    assets: { notFoundHandling: "404-page" },
    workersDev: true,
    previewUrls: false,
  };
  const check = () => verifyPackage(dir, "test", commit);
  try {
    write(
      "config.json",
      JSON.stringify({
        producer: { name: "cf", version: "1.4.0" },
        settings: { accountId: "test" },
        buildContext: { isPreview: false, mode: "production" },
      }),
    );
    const config = "workers/default/worker.config.json",
      prefix = "workers/default/assets/";
    write(config, JSON.stringify(worker));
    assert.throws(check);
    for (const [path, bytes] of Object.entries(render(commit)))
      write(prefix + path, bytes);
    check();
    assert.throws(() => verifyPackage(dir, "other", commit));
    write(config, JSON.stringify({ ...worker, routes: ["example.com/*"] }));
    assert.throws(check);
    write(config, JSON.stringify(worker));
    write("workers/default/worker.js", "code");
    assert.throws(check);
    rmSync(join(dir, "workers/default/worker.js"));
    write(prefix + "index.html", "changed");
    assert.throws(check);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("an update checks an exact public digest plus the prior single version", async () => {
  const { existing } = await import("../scripts/guard.mjs");
  const version = crypto.randomUUID(),
    bytes = render(commit)["build.json"];
  const env = {
    QUESTIONS_PREVIOUS_COMMIT: commit,
    QUESTIONS_PREVIOUS_VERSION: version,
    QUESTIONS_PREVIOUS_BUILD_SHA256: digest(bytes),
    QUESTIONS_COMMIT: "f".repeat(40),
  };
  const responses = {
    subdomain: { enabled: true, previews_enabled: false },
    settings: {
      compatibility_date: "2026-10-24",
      logpush: false,
      compatibility_flags: [],
      bindings: [],
    },
    deployments: {
      deployments: [{ versions: [{ version_id: version, percentage: 100 }] }],
    },
    ["versions/" + version]: { id: version, resources: { bindings: [] } },
  };
  const stub =
    (patch = {}) =>
    async (url, init) => {
      assert.equal(init.method, "GET");
      assert.equal(init.redirect, "error");
      if (url === origin + "/build.json") {
        assert.equal(init.headers, undefined);
        return new Response(bytes);
      }
      const root =
        "https://api.cloudflare.com/client/v4/accounts/fixture/workers/";
      const data =
        url === root + "subdomain"
          ? { subdomain: "loftwah" }
          : { ...responses, ...patch }[
              url.slice((root + "scripts/" + name + "/").length)
            ];
      assert(data);
      return Response.json({ success: true, result: data });
    };
  const run = (changes = {}, patch) =>
    existing("fixture", "placeholder", { ...env, ...changes }, stub(patch));
  await run();
  for (const change of [
    { QUESTIONS_PREVIOUS_COMMIT: "b".repeat(40) },
    { QUESTIONS_PREVIOUS_BUILD_SHA256: "0".repeat(64) },
    { QUESTIONS_PREVIOUS_VERSION: "unexpected" },
    { QUESTIONS_COMMIT: commit },
  ])
    await assert.rejects(run(change));
  for (const patch of [
    { subdomain: { enabled: false, previews_enabled: false } },
    { settings: { ...responses.settings, bindings: [{ type: "d1" }] } },
    {
      deployments: {
        deployments: [{ versions: [{ version_id: version, percentage: 75 }] }],
      },
    },
  ])
    await assert.rejects(run({}, patch));
});
