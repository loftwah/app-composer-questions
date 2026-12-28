import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { render, sourceCommit } from "./build.mjs";
import {
  account,
  checkout,
  fresh,
  existing,
  noOverlay,
  origin,
  verifyPackage,
} from "./guard.mjs";

async function verify(commit) {
  assert(commit, "Verify from a clean checkout");
  const files = render(commit);
  for (const [name, bytes] of Object.entries(files)) {
    if (name === "_headers") continue;
    const path = name.replace(/index\.html$/, "").replace(/\.html$/, "");
    const response = await fetch(origin + "/" + path, {
      redirect: "error",
      signal: AbortSignal.timeout(15000),
    });
    assert.equal(response.status, 200, path);
    assert(
      Buffer.from(await response.arrayBuffer()).equals(bytes),
      "Unexpected public bytes for " + name,
    );
    for (const line of files._headers.toString().trim().split("\n").slice(1)) {
      const [key, value] = line.trim().split(": ");
      assert.equal(response.headers.get(key), value, key + " for " + name);
    }
    if (name.endsWith(".js") || name.endsWith(".mjs"))
      assert.match(
        response.headers.get("content-type") ?? "",
        /^(text|application)\/javascript(;|$)/,
      );
  }
  const missing = await fetch(origin + "/no-such-questions-page", {
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  assert.equal(missing.status, 404);
  console.log("Public bytes, CSP and missing path verified.", commit);
}

async function release(mode) {
  if (mode === "--verify") return verify(sourceCommit());
  const offline = mode === "--offline";
  noOverlay();
  const id = offline ? "1".repeat(32) : account(process.env);
  const commit = offline ? sourceCommit() : process.env.QUESTIONS_COMMIT;
  if (!offline) checkout(commit);
  const token = process.env.CLOUDFLARE_API_TOKEN;
  const home = mkdtempSync(resolve(tmpdir(), "questions-release-"));
  const pkg = ".cloudflare/output/v1";
  try {
    const env = {
      PATH: process.env.PATH,
      HOME: home,
      CI: "1",
      CLOUDFLARE_SEND_METRICS: "false",
    };
    execFileSync(process.execPath, ["--test", "tests/*.test.mjs"], {
      env,
      stdio: "inherit",
    });
    execFileSync(process.execPath, ["scripts/build.mjs"], {
      env,
      stdio: "inherit",
    });
    const cf = (args, auth = {}) =>
      execFileSync(resolve("node_modules/.bin/cf"), args, {
        env: { ...env, QUESTIONS_ACCOUNT_ID: id, ...auth },
        stdio: "inherit",
      });
    const deploy = [
      "deploy",
      "--mode",
      "production",
      "--prebuilt",
      "--no-provision",
    ];
    cf(["build", "--mode", "production"]);
    verifyPackage(pkg, id, commit);
    cf([...deploy, "--dry-run"]);
    verifyPackage(pkg, id, commit);
    if (offline)
      return console.log(
        "Offline packaging passed. The account and public host were not queried.",
      );
    checkout(commit);
    const update = mode === "--check-update" || mode === "--publish-update";
    if (update) {
      assert.match(process.env.QUESTIONS_PREVIOUS_COMMIT ?? "", /^[a-f0-9]{40}$/);
      execFileSync("git", [
        "merge-base",
        "--is-ancestor",
        process.env.QUESTIONS_PREVIOUS_COMMIT,
        commit,
      ]);
      await existing(id, token, process.env);
    } else await fresh(id, token);
    noOverlay();
    verifyPackage(pkg, id, commit);
    console.log(
      update ? "Reviewed update verified" : "Fresh target verified",
      origin,
      commit,
    );
    if (mode === "--publish" || mode === "--publish-update") {
      cf(deploy, { CLOUDFLARE_API_TOKEN: token, CLOUDFLARE_ACCOUNT_ID: id });
      for (let i = 0; ; i++) {
        try {
          await verify(commit);
          break;
        } catch (error) {
          if (i >= 5) throw error;
          await wait(5000);
        }
      }
    }
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
}
const [mode, ...extra] = process.argv.slice(2);
assert(
  !extra.length &&
    ["--offline", "--verify", "--dry-run", "--publish", "--check-update", "--publish-update"].includes(mode),
  "Unknown release option",
);
await release(mode);
