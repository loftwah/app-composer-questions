import { createHash } from "node:crypto";
import { lstatSync, readFileSync, realpathSync } from "node:fs";
import { resolve } from "node:path";
import assert from "node:assert/strict";

export const assets = [
  "index.html",
  "questions.mjs",
  "model.mjs",
  "style.css",
  "mark.svg",
];
export const digest = (value) =>
  createHash("sha256").update(value).digest("hex");
export const json = (obj) => JSON.stringify(obj, null, 2) + "\n";
export function regular(path) {
  assert(
    lstatSync(path).isFile() && realpathSync(path) === resolve(path),
    "Expected ordinary file: " + path,
  );
  return readFileSync(path);
}
