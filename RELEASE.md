# Releasing Questions

The hosted reader serves static files. The local SQLite file, owner link, moderation server and all room data stay outside the release. A room address reads the public projection from Maestro. The example without a room runs in this tab. No Worker bindings or access grants are needed.

Run `pnpm install --frozen-lockfile`, `pnpm check`, `pnpm browser` and `pnpm package:check` first. Browser tests need Playwright Chromium and WebKit installed. The packaging check uses a placeholder account and a temporary home. Inspect the eight files in `dist`. Only the five files in the reader, the manifest, build receipt and response headers belong there.

Run `pnpm lint` to check the browser modules for unused locals and parameters, missing returns and switch fallthrough. `pnpm format:check` checks those modules, the test files, the package and TypeScript settings and the local server with Prettier. `pnpm check` runs both checks before the tests.

For the first deployment, use the existing authorised release environment with the Cloudflare API token and matching account ID. Set `QUESTIONS_ACCOUNT_ID` to that same ID, `QUESTIONS_ORIGIN` to `https://app-composer-questions.loftwah.workers.dev` and `QUESTIONS_COMMIT` to the reviewed main commit. Run `pnpm preflight`, then `pnpm release`. Each command checks GitHub main, the clean source tree, destination account, vacant Worker name, exact package and absence of bindings. The release retries verification during propagation. It uploads once.

Run `pnpm verify` against a clean checkout of the published revision to check every public byte and the security headers. If verification fails, check the existing deployment before any further action. The initial publisher refuses to replace an existing Worker. A subsequent release needs a reviewed update path pinned to the previous deployment and traffic allocation.

The packaging guard and its tests adapt the MIT-licensed [Migration Map release](https://github.com/loftwah/app-composer-migration-map/tree/64b873a4). The reader, moderation and storage code belong to Questions.

## Updating the same static site

Keep the original publication command for first use. For an authorised update, run the same local checks and set the same account, origin and new commit. Record the previous deployment for recovery. Set `QUESTIONS_PREVIOUS_VERSION` to the single version serving all traffic, `QUESTIONS_PREVIOUS_COMMIT` to the source in the live build record and `QUESTIONS_PREVIOUS_BUILD_SHA256` to the SHA-256 of the exact public `/build.json` bytes.

Run `node scripts/release.mjs --check-update` first. Confirm the prior version and commit, then use `node scripts/release.mjs --publish-update` and `pnpm verify`. Stop if the target changes. Coordinate any consumer pins with the release. The update guard and its tests follow the [Migration Map implementation](https://github.com/loftwah/app-composer-migration-map/tree/5e2d3db7a90e6df61dd4472fd1df30a034d769ef) under MIT.
