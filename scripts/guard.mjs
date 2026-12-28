import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readdirSync } from "node:fs";
import { digest, regular } from "./files.mjs";
import { sourceCommit, render } from "./build.mjs";

export const name = "app-composer-questions";
export const origin = "https://" + name + ".loftwah.workers.dev";
const project = "loftwah/" + name;

export function account(env) {
  const id = env.QUESTIONS_ACCOUNT_ID;
  assert(env.QUESTIONS_ORIGIN === origin, "Wrong or missing QUESTIONS_ORIGIN");
  assert(
    /^[0-9a-f]{32}$/.test(id) &&
      digest(id) ===
        "d725ad65c11262d2a16185f6decb5048963404d53d8a0e7f8cdbab14167c1d88",
    "Wrong or missing QUESTIONS_ACCOUNT_ID",
  );
  assert(
    !env.CLOUDFLARE_ACCOUNT_ID || env.CLOUDFLARE_ACCOUNT_ID === id,
    "Conflicting account",
  );
  return id;
}

export function repository(remote) {
  assert(
    [
      "https://github.com/" + project,
      "git@github.com:" + project,
      "ssh://git@github.com/" + project,
    ].includes(remote.replace(/\.git$/, "")),
    "Wrong origin",
  );
}
export function checkout(commit) {
  const git = (...args) =>
    execFileSync("git", args, {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trimEnd();
  assert(
    /^[0-9a-f]{40}$/.test(commit) && commit === sourceCommit(),
    "Expected clean checkout at QUESTIONS_COMMIT",
  );
  assert.equal(git("branch", "--show-current"), "main");
  repository(git("remote", "get-url", "origin"));
  assert.equal(git("rev-parse", "refs/remotes/origin/main"), commit);
  assert.equal(
    git("ls-remote", "--exit-code", "origin", "refs/heads/main"),
    commit + "\trefs/heads/main",
  );
  for (const line of git("ls-tree", "-rz", commit)
    .split("\0")
    .filter(Boolean)) {
    const match = /^100644 blob ([a-f0-9]{40})\t([^\n]+)$/.exec(line);
    assert(
      match && !match[2].startsWith(".github/workflows/"),
      "Unexpected source file",
    );
    const bytes = regular(match[2]);
    assert.equal(
      createHash("sha1")
        .update("blob " + bytes.length + "\0")
        .update(bytes)
        .digest("hex"),
      match[1],
      "Checkout differs from main",
    );
  }
}
export function noOverlay() {
  assert(
    !readdirSync(".").some((f) => /^\.(env|dev\.vars)/.test(f)),
    "Use a clean checkout without local environment files",
  );
}
export function verifyPackage(directory, id, commit) {
  const files = render(commit);
  const assets = "workers/default/assets/";
  const expected = [
    "config.json",
    "workers/default/worker.config.json",
    ...Object.keys(files).map((n) => assets + n),
  ];
  const actual = [];
  function walk(prefix) {
    for (const item of readdirSync(directory + "/" + prefix, {
      withFileTypes: true,
    })) {
      const path = prefix + item.name;
      if (item.isDirectory()) walk(path + "/");
      else {
        assert(item.isFile(), "Expected ordinary package file");
        actual.push(path);
      }
    }
  }
  walk("");
  assert.deepEqual(
    actual.sort(),
    expected.sort(),
    "Unexpected package contents",
  );
  const read = (path) => regular(directory + "/" + path);
  try {
    assert.deepEqual(JSON.parse(read("config.json")), {
      producer: { name: "cf", version: "1.1.0" },
      settings: { accountId: id },
      buildContext: { isPreview: false, mode: "production" },
    });
    assert.deepEqual(JSON.parse(read("workers/default/worker.config.json")), {
      name,
      compatibilityDate: "2026-10-24",
      assets: { notFoundHandling: "404-page" },
      workersDev: true,
      previewUrls: false,
    });
  } catch {
    throw Error(
      "Unexpected Cloudflare account, build context or Worker configuration",
    );
  }
  for (const [path, bytes] of Object.entries(files))
    assert(read(assets + path).equals(bytes), "Packaged file changed: " + path);
}
function readAccount(id, token, request) {
  assert(token, "Missing CLOUDFLARE_API_TOKEN");
  return async function get(path) {
    const response = await request(
      "https://api.cloudflare.com/client/v4/accounts/" +
        id +
        "/workers/" +
        path,
      {
        method: "GET",
        redirect: "error",
        signal: AbortSignal.timeout(15000),
        headers: { Authorization: "Bearer " + token },
      },
    );
    assert(
      response.ok,
      "Cannot confirm Cloudflare target, HTTP " + response.status,
    );
    const body = await response.json();
    assert(body.success === true, "Could not verify Cloudflare target");
    return body;
  };
}
export async function fresh(id, token, request = fetch) {
  const get = readAccount(id, token, request);
  const subdomain = await get("subdomain");
  assert(
    subdomain.result?.subdomain === "loftwah",
    "Wrong workers.dev subdomain",
  );
  const scripts = await get("scripts-search?name=" + name);
  const inventory = await get("scripts");
  assert(
    Array.isArray(inventory.result) &&
      inventory.result.length &&
      inventory.result.every(
        (row) =>
          typeof row?.id === "string" && row.id !== name && row.name !== name,
      ) &&
      (inventory.result_info?.total_count ?? inventory.result.length) ===
        inventory.result.length,
    "Worker already present or inventory incomplete",
  );
  assert(
    Array.isArray(scripts.result) &&
      !scripts.result.length &&
      (scripts.result_info?.total_count ?? 0) === 0,
    "Expected a fresh Worker name. Stop and review the existing deployment.",
  );
}

// Distinct from first publication. Pin both the public build and the live account
// version. Never forward the provider token to a public URL.
export async function existing(id, token, env, request = fetch) {
  const previous = env.QUESTIONS_PREVIOUS_COMMIT;
  const version = env.QUESTIONS_PREVIOUS_VERSION;
  const checksum = env.QUESTIONS_PREVIOUS_BUILD_SHA256;
  assert.match(previous ?? "", /^[a-f0-9]{40}$/);
  assert.notEqual(previous, env.QUESTIONS_COMMIT, "Already live");
  assert.match(version ?? "", /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/);
  assert.match(checksum ?? "", /^[a-f0-9]{64}$/);
  const get = readAccount(id, token, request);
  const script = async (suffix) =>
    (await get("scripts/" + name + "/" + suffix)).result;
  assert.equal((await get("subdomain")).result?.subdomain, "loftwah");
  const subdomain = await script("subdomain");
  assert(
    subdomain.enabled === true && subdomain.previews_enabled === false,
    "Review the public target",
  );
  const settings = await script("settings");
  assert(
    settings.compatibility_date === "2026-10-24" &&
      settings.logpush === false &&
      !settings.placement?.mode,
    "Review Worker settings",
  );
  for (const value of [
    settings.compatibility_flags,
    settings.bindings,
    settings.tags ?? [],
    settings.tail_consumers ?? [],
  ])
    assert(
      Array.isArray(value) && !value.length,
      "Unexpected Worker configuration",
    );
  const current = await script("versions/" + version);
  assert(
    current.id === version &&
      Array.isArray(current.resources?.bindings) &&
      !current.resources.bindings.length,
    "Unexpected version or bindings",
  );
  const result = await request(origin + "/build.json", {
    method: "GET",
    redirect: "error",
    credentials: "omit",
    cache: "no-store",
    signal: AbortSignal.timeout(10000),
  });
  assert.equal(result.status, 200);
  const bytes = Buffer.from(await result.arrayBuffer());
  assert.equal(digest(bytes), checksum, "Live build digest changed");
  const record = JSON.parse(bytes);
  assert(
    record.schema === "questions.release/1" && record.source === previous,
    "Unexpected live release",
  );
  const deployed = (await script("deployments")).deployments[0];
  assert(
    deployed.versions.length === 1 &&
      deployed.versions[0].version_id === version &&
      deployed.versions[0].percentage === 100,
    "Expected the reviewed single deployment at 100%",
  );
  console.log("Prior version for recovery:", version, previous);
}
