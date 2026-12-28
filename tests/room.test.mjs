import test from "node:test";
import assert from "node:assert/strict";
import {
  blank,
  defaults,
  contribute,
  moderate,
  ownerView,
  publicView,
  remix,
} from "../public/model.mjs";
const key = crypto.randomUUID();
const open = {
  action: "settings",
  config: defaults,
  visible: true,
  accepting: true,
};
const ask = {
  action: "ask",
  text: "What would you build first?",
  alias: "",
  consent: true,
  token: "a".repeat(64),
  revision: 1,
};
const edit = (room, action, fields = {}) =>
  moderate(room, {
    action,
    id: room.items[0].id,
    revision: room.items[0].revision,
    ...fields,
  });
const visible = () => moderate(blank(), open);
test("closed by default, no free-form authority and consent is required", async () => {
  assert.throws(() => publicView(blank(), key));
  await assert.rejects(contribute(blank(), ask));
  for (const patch of [
    { consent: false },
    { text: "x" },
    { text: "<img>" },
    { text: "https://example.test" },
    { alias: "Alex" },
    { stage: "published" },
    { revision: 0 },
  ]) {
    await assert.rejects(contribute(visible(), { ...ask, ...patch }));
  }
});
test("private questions have no duplicate oracle, proofs never leave the store, decline erases", async () => {
  const { room } = await contribute(visible(), ask);
  assert.deepEqual(publicView(room, key), publicView(visible(), key));
  assert.equal((await contribute(room, ask)).room.items.length, 1);
  const second = await contribute(room, { ...ask, token: "b".repeat(64) });
  assert.equal(second.room.items.length, 2);
  assert.equal("proof" in ownerView(room).items[0], false);
  assert.ok(!JSON.stringify(edit(room, "decline")).includes(ask.text));
});
test("only the published revision can be featured, revoked or replaced", async () => {
  const { room } = await contribute(visible(), ask);
  assert.throws(() => edit(room, "feature"));
  assert.throws(() => edit(room, "publish"));
  const draft = edit(edit(room, "approve"), "answer", {
    answer: "Start with one page.",
  });
  assert.equal(publicView(draft, key).items.length, 0);
  const featured = edit(edit(draft, "publish"), "feature");
  assert.equal(publicView(featured, key).items[0].featured, true);
  const updated = edit(featured, "answer", {
    answer: "Make the first button work.",
  });
  assert.equal(publicView(updated, key).items.length, 0);
  assert.equal(
    publicView(edit(updated, "publish"), key).items[0].featured,
    false,
  );
  assert.throws(() =>
    moderate(updated, { action: "delete", id: room.items[0].id, revision: 1 }),
  );
  const closed = moderate(featured, {
    ...open,
    accepting: false,
    visible: false,
  });
  assert.throws(() => publicView(closed, key));
  assert.equal(publicView(moderate(closed, open), key).items.length, 0);
  assert.equal(
    (await contribute(closed, { action: "remove", token: ask.token })).room
      .items.length,
    0,
  );
});
test("remix changes behaviour and appearance but can never opt into publishing", async () => {
  const data = {
    schema: "questions.remix/v1",
    config: { ...defaults, limit: 80, theme: "tide", identity: "alias" },
  };
  const config = remix(data);
  assert.throws(() => remix({ ...data, visible: true }));
  assert.throws(() => remix({ ...data, config: { ...defaults, video: true } }));
  const room = moderate(blank(), { ...open, config });
  assert.equal(publicView(room, key).config.theme, "tide");
  await assert.rejects(contribute(room, ask));
  await assert.rejects(
    contribute(room, { ...ask, text: "z".repeat(81), alias: "Lou" }),
  );
  assert.equal(
    (await contribute(room, { ...ask, alias: "Lou" })).room.items.length,
    1,
  );
});
test("per-room caps and expiry bound abuse", async () => {
  let room = visible();
  for (let i = 0; i < 20; i++)
    room = (
      await contribute(room, { ...ask, token: String(i).padStart(64, "0") })
    ).room;
  await assert.rejects(contribute(room, ask), { status: 429 });
  assert.equal(ownerView(room, Date.now() + 31 * 86400000).items.length, 0);
});
