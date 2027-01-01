import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { assets } from "../scripts/files.mjs";

test("strict checks reach every shipped Questions module", (t) => {
  const compiler = resolve("node_modules/typescript/bin/tsc");
  const args = [compiler, "--project", "tsconfig.json", "--pretty", "false"];
  execFileSync(process.execPath, args, { stdio: "inherit" });
  const cwd = mkdtempSync(join(tmpdir(), "questions-types-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  cpSync("tsconfig.json", join(cwd, "tsconfig.json"));
  const modules = assets.filter((name) => name.endsWith(".mjs"));
  for (const file of modules) {
    const target = join(cwd, "public", file);
    cpSync(join("public", file), target);
    appendFileSync(
      target,
      '\n/** @type {number} */\nconst typeProbe = "wrong";\nfunction implicit(value) { return value; }\n',
    );
  }
  const failed = spawnSync(process.execPath, args, { cwd, encoding: "utf8" });
  assert.notEqual(failed.status, 0);
  const diagnostics = failed.stdout.replaceAll("\\", "/").split("\n");
  for (const file of modules) {
    const errors = diagnostics.filter((line) =>
      line.startsWith("public/" + file + "("),
    );
    for (const code of ["TS2322", "TS7006"])
      assert(
        errors.some((line) => line.includes(code)),
        file + " missed " + code,
      );
  }
});
