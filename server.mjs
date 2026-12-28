// Single-room, loopback-only host. The production static build never contains this file.
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { pathToFileURL } from "node:url";
import {
  blank,
  contribute,
  moderate,
  ownerView,
  publicView,
  Invalid,
  requireThat,
} from "./public/model.mjs";

export async function start(file = "questions.sqlite", port = 0) {
  const db = new DatabaseSync(file);
  db.exec(
    "CREATE TABLE IF NOT EXISTS room(id INTEGER PRIMARY KEY CHECK(id=1), public TEXT NOT NULL, state TEXT NOT NULL)",
  );
  db.prepare("INSERT OR IGNORE INTO room VALUES(1,?,?)").run(
    crypto.randomUUID(),
    JSON.stringify(blank()),
  );
  const read = () => db.prepare("SELECT * FROM room WHERE id=1").get();
  const key = read().public;
  const token = randomBytes(32).toString("hex");
  const types = {
    "/": "text/html",
    "/questions.mjs": "text/javascript",
    "/model.mjs": "text/javascript",
    "/style.css": "text/css",
    "/mark.svg": "image/svg+xml",
    "/questions/mark.svg": "image/svg+xml",
  };
  let hits = 0,
    minute = 0,
    base;
  const server = createServer(async (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader(
      "Content-Security-Policy",
      "default-src 'none'; style-src 'self'; script-src 'self'; img-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    );
    const json = (data, status = 200) => {
      res.writeHead(status, { "Content-Type": "application/json" });
      res.end(JSON.stringify(data));
    };
    try {
      requireThat(
        req.headers.host === new URL(base).host,
        "Local requests only.",
        403,
      );
      const path = new URL(req.url, base).pathname;
      if (req.method === "GET" && Object.hasOwn(types, path)) {
        const name = path === "/" ? "index.html" : path.split("/").pop();
        const body = readFileSync(new URL("./public/" + name, import.meta.url));
        res.writeHead(200, { "Content-Type": types[path] + "; charset=utf-8" });
        return res.end(body);
      }
      if (req.method === "GET" && path === "/local-room") return json({ key });
      const owner = path === "/owner";
      requireThat(
        owner || path === "/api/questions/" + key,
        "No room here.",
        404,
      );
      if (owner)
        requireThat(
          req.headers.authorization === "Bearer " + token,
          "Open the owner link printed at startup.",
          403,
        );
      if (req.method === "GET") {
        const room = JSON.parse(read().state);
        return json(
          owner ? ownerView(room) : publicView(room, key, base + "/"),
        );
      }
      requireThat(
        req.method === "POST" &&
          req.headers.origin === base &&
          req.headers["content-type"] === "application/json",
        "Use the local app.",
        403,
      );
      const current = Math.floor(Date.now() / 60000);
      if (current !== minute) {
        minute = current;
        hits = 0;
      }
      if (!owner) requireThat(++hits <= 60, "Try again in a minute.", 429);
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        requireThat(size <= 8192, "Request too big.", 413);
        chunks.push(chunk);
      }
      const input = JSON.parse(Buffer.concat(chunks).toString());
      const before = read().state,
        room = JSON.parse(before);
      if (owner)
        requireThat(
          room.revision === input.expected,
          "Refresh the queue before saving.",
          409,
        );
      const next = owner
        ? moderate(room, input.command)
        : (await contribute(room, input)).room;
      requireThat(
        db
          .prepare("UPDATE room SET state=? WHERE state=?")
          .run(JSON.stringify(next), before).changes === 1,
        "Another edit landed. Refresh before saving.",
        409,
      );
      return json(owner ? ownerView(next) : { ok: true });
    } catch (e) {
      if (e instanceof Invalid) return json({ error: e.message }, e.status);
      return json({ error: "Could not read this request." }, 400);
    }
  });
  await new Promise((resolve, reject) =>
    server.once("error", reject).listen(port, "127.0.0.1", resolve),
  );
  base = "http://127.0.0.1:" + server.address().port;
  return {
    base,
    key,
    owner: base + "/#owner=" + token,
    audience: base + "/?room=" + key,
    stop: () =>
      new Promise((resolve) =>
        server.close(() => {
          db.close();
          resolve();
        }),
      ),
  };
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  process.umask(0o077);
  const { owner, audience } = await start("questions.sqlite", 4178);
  console.log(
    "Private owner link (keep this in your terminal)\n" +
      owner +
      "\nAudience link\n" +
      audience,
  );
}
