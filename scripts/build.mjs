import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { assets, digest, json, regular } from "./files.mjs";

export function sourceCommit() {
  if (!existsSync(".git")) return null;
  try {
    const git = (...args) =>
      execFileSync("git", args, {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      }).trim();
    return git("status", "--porcelain")
      ? null
      : git("rev-parse", "--verify", "HEAD");
  } catch {
    return null;
  }
}
export function render(source = sourceCommit()) {
  const files = Object.fromEntries(
    assets.map((file) => [file, regular("public/" + file)]),
  );
  files["app.manifest.json"] = regular("app.manifest.json");
  files["_headers"] = regular("site/_headers");
  files["build.json"] = Buffer.from(
    json({
      schema: "questions.release/1",
      source,
      sha256: Object.fromEntries(
        Object.entries(files).map(([name, bytes]) => [name, digest(bytes)]),
      ),
    }),
  );
  return files;
}
export function build() {
  const files = render();
  rmSync("dist", { recursive: true, force: true });
  for (const [name, bytes] of Object.entries(files)) {
    const path = resolve("dist", name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, bytes);
  }
  console.log("Built", Object.keys(files).length, "reviewed static files.");
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) build();
