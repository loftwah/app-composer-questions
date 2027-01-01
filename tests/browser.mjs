import assert from "node:assert/strict";
import { start } from "../server.mjs";
const { chromium, webkit } = await import(
  process.env.PLAYWRIGHT_MODULE || "playwright"
);
for (const [engine, width] of [
  [chromium, 320],
  [webkit, 390],
  [chromium, 1366],
]) {
  const host = await start(":memory:");
  const browser = await engine.launch();
  try {
    const a = await browser.newPage({ viewport: { width, height: 870 } });
    const b = await browser.newPage({ viewport: { width, height: 870 } });
    const errors = [];
    for (const page of [a, b]) {
      page.setDefaultTimeout(5000);
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("dialog", (dialog) => dialog.accept());
      await page.route("**/*", (route) =>
        new URL(route.request().url()).origin === host.base
          ? route.continue()
          : route.abort(),
      );
    }
    const click = (p, name) =>
      p.getByRole("button", { name, exact: true }).click();
    const see = (p, text) =>
      p.getByText(text, { exact: true }).first().waitFor();
    await a.goto(host.owner);
    await b.goto(host.audience);
    await see(b, "Room unavailable");
    await a.getByLabel("Room title").fill("The workshop");
    // A host callback may reject with a non-Error. The editor must stay usable.
    await a.evaluate(() => {
      const original = window.fetch;
      window.fetch = () => {
        window.fetch = original;
        return Promise.reject(null);
      };
    });
    await click(a, "Refresh queue");
    await a.getByText(/Your draft is still here/).waitFor();
    assert.equal(await a.getByLabel("Room title").inputValue(), "The workshop");
    assert(await a.getByLabel("Room title").isEnabled());
    await a.getByLabel("Theme").selectOption("tide");
    await a.getByLabel("Make the room public").check();
    await a.getByLabel("Accept new questions").check();
    await click(a, "Save room");
    await see(a, "Saved.");
    await b.reload();
    await see(b, "The workshop");
    assert.equal(await b.locator(".q-tide").count(), 1);
    await b.getByLabel("Your question").fill("What was the first decision?");
    await b.getByRole("checkbox").check();
    await click(b, "Send for review");
    await see(b, "Sent for private review.");
    const token = await b.locator("code").innerText();
    const publicRoom = () =>
      b.request
        .get(host.base + "/api/questions/" + host.key)
        .then((r) => r.json());
    assert.equal((await publicRoom()).items.length, 0);
    await click(a, "Refresh queue");
    await click(a, "Approve question");
    await a.getByLabel("Answer", { exact: true }).fill("We chose the timber.");
    await click(a, "Save answer");
    await click(a, "Publish");
    await click(a, "Feature");
    await see(a, "Remove feature");
    const [answer] = (await publicRoom()).items;
    assert.equal(answer.featured, true);
    await b.goto(host.audience);
    await click(b, "Read answers · 1");
    assert.equal(
      await b.evaluate(() => document.activeElement.textContent),
      "Answers · 1",
    );
    await b.goto(answer.url);
    await see(b, "We chose the timber.");
    assert.equal(await b.getByRole("article").count(), 1);
    assert.ok(
      await b.evaluate(
        () =>
          document
            .querySelector("article")
            .compareDocumentPosition(document.querySelector("textarea")) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ),
    );
    for (const page of [a, b])
      assert.ok(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      );
    await click(a, "Withdraw");
    await see(a, "Publish");
    await b.reload();
    await see(b, "This version is no longer public.");
    await click(a, "Publish");
    await see(a, "Feature");
    await b.goto(host.audience);
    await b.locator("summary").filter({ hasText: "Report" }).click();
    await click(b, "Send report");
    await see(b, "Reported for review.");
    assert.equal((await publicRoom()).items.length, 0);
    await b.getByText("Remove my question").click();
    await b.getByLabel("Removal code").fill(token);
    await click(b, "Remove permanently");
    await see(b, "Question removed.");
    await click(a, "Refresh queue");
    await see(a, "Review queue · 0");
    // Simulate a committed request whose acknowledgement never arrived.
    let received;
    const committed = new Promise((resolve) => {
      received = resolve;
    });
    await b.route(
      "**/api/questions/*",
      async (route) => {
        if (route.request().method() !== "POST") return route.fallback();
        const response = await route.fetch();
        received(response.ok());
        await route.abort();
      },
      { times: 1 },
    );
    await b.getByLabel("Your question").fill("How did you test it?");
    await b.getByRole("checkbox").check();
    await click(b, "Send for review");
    assert.equal(await committed, true);
    await b.reload();
    const recovered = await b.locator("code").last().innerText();
    assert.ok(recovered !== token && recovered.length === 64);
    await b.getByText("Remove my question").click();
    await b.getByLabel("Removal code").fill(recovered);
    await click(b, "Remove permanently");
    await see(b, "Question removed.");
    await click(a, "Refresh queue");
    await see(a, "Review queue · 0");
    assert.deepEqual(errors, []);
    console.log(
      engine.name(),
      width,
      "two contexts, moderation, feature, withdrawal, report and removal passed",
    );
  } finally {
    await browser.close();
    await host.stop();
  }
}
