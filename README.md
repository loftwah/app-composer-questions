# Questions

Ask a maker about a choice they made. The owner reads the question privately, writes an answer and decides whether to publish it. A public answer can appear on a connected page. Edit, report or withdraw it and the old link stops showing that answer on the next read.

[Try the fictional room](https://app-composer-questions.loftwah.workers.dev/). Try a question, then choose **Try moderation**. Changes in the example last until reload. Nothing goes to a creator.

## Run your own room

Use Node 22.24 or the pinned compatible Node 24 or 26 release. Run `node server.mjs` in a private directory on your machine. It needs no dependency install, cloud account or Composer service. Keep the printed owner URL private. The fragment is removed from the address bar on load. Reopen the printed link after refreshing. Restart the process to invalidate it.

1. Open the owner link in one browser. Edit the prompt and rules. Make the room public, accept questions and save.
2. Open the audience link in a separate browser on the same machine. Ask a question and keep the private removal code.
3. Refresh the owner queue. Approve the question, save a text reply and publish it. Refresh the audience page to copy the answer link.
4. Feature the answer to put it first. Edit or withdraw it and refresh the old link. The old version disappears. A report also hides an answer until review.
5. Use the removal code to delete the question and reply, even if the room is private. An owner can also delete them. Copies saved elsewhere remain.

Local storage lives in `questions.sqlite` beside the command. The local server listens only on loopback. Do not expose it as an internet service. A public room means anyone who can reach that host with the room link can read published answers.

## Remix

Open **Edit settings and visibility**, choose Tide, Compact and 80 characters, then export the remix. Ask a coding agent to update just the topic and prompt in that file. Load it back, check the preview fields and save. Try an 81-character question. Imports cannot enable public visibility or submissions. Only plain text is supported. The export excludes questions, replies, access keys, visibility and contact information.

## Contracts and limits

The MIT source, CSS and speech bubble mark are original. The static Worker contains only the five public files, manifest, headers and release receipt. It has no privileged binding. Opening a hosted room uses an opaque room key and only the public Composer API with credentials omitted. The local host implements the same v1 operations independently. `app.manifest.json` declares the presentation fields and the adapter contract. No video, payments or uploads.

- `GET /api/questions/:room` returns public `questions/v1` settings and answers. A `question/v1` submission uses `action: ask`, a fresh random 64-character lowercase hex removal token, explicit consent, the current policy revision, text and alias. Only a hash of the token reaches persistent room storage. Removal codes stay in the submitting tab’s session storage when available. Forget saved codes on shared devices.
- The owner approves the question and saves an `answer/v1` text draft. Publication and featuring are separate choices. Each public `featureable-item/v1` gives a provider, resource, ID, revision, current visibility and `open-item/v1` URL. Always resolve that reference again. Omit missing, stale or private items. The room does not push text to another app.
- Up to 40 records, 20 submissions and 12 reports per UTC day per room. Private entries leave the queue after 30 days without edits. The next room write removes expired rows from the stored document. The operator manages local backup retention. Reports can interrupt publication, so review them before restoring content. The alias is unverified. Avoid sensitive information.

Run `pnpm install --frozen-lockfile`, `pnpm check` and `pnpm browser` with Playwright Chromium and WebKit installed. The browser test uses isolated sessions and a temporary in-memory SQLite database. The static package excludes local records and server code.
