# Task 5 — Build pipeline & developer experience

## Audit findings

### CI (before)

`.github/workflows/test.yml` ran exactly one step: a third-party
`speechify-recruiting/llm-test-action`. No install, no typecheck, no lint,
no unit tests, no build. Any PR could be merged red.

### Monorepo build config (turbo.json)

Issues spotted:

- `db:generate`, `db:migrate`, `db:seed` had no `cache: false`. These are
  **stateful side-effectful commands** — `db:migrate` mutates a real file.
  Leaving them cacheable meant turbo could happily skip a migration run and
  claim success with a stale DB.
- `test:e2e` also lacked `cache: false`; its side effect is spawning a real
  dev server and hitting it, which should never be cached.
- Per-package `lint` scripts were missing from `api`, `db-schema`,
  `grpc-client`, `proto`, `shared-types`. `pnpm run lint` (via
  `turbo run lint`) silently skipped five packages.

### Root scripts

- `lint` delegated to turbo, which picked up only 3 of 8 packages. Replaced
  with a single `biome check .` at the root — biome respects `.gitignore` and
  the monorepo layout, so one call covers everything.
- No `setup:hooks` entry for the git hook installer.

### Pre-commit

Nothing. First time a contributor hit a `biome check` failure was in CI.

## Changes

1. **`.github/workflows/ci.yml`** — new pipeline:
   - Installs pnpm 9.15 + Node 20 with pnpm cache.
   - `pnpm install --frozen-lockfile` — bails if the lockfile drifts.
   - `pnpm run proto:generate` — prerequisite for typecheck/build in every
     consumer package.
   - `pnpm run lint` — whole-repo Biome.
   - `turbo run typecheck --filter=...[origin/<base>]` — only changed
     packages and their transitive dependents when run on a PR, full run on
     pushes to main.
   - Same filtered pattern for `test:unit` and `build`.
   - Fails fast (each step runs only if the previous succeeded).
   - Caches `.turbo/` between runs via `actions/cache`, keyed per-branch
     with sensible restore-keys for fast resumes.
   - `concurrency:` cancels superseded runs on the same branch so a force-
     push to a PR doesn't run CI twice.
   - Preserves the existing `test.yml` workflow (assessment harness).

2. **`.githooks/pre-commit`** + **`scripts/setup-hooks.mjs`**:
   - `setup:hooks` is opt-in — it writes `git config core.hooksPath
     .githooks` on demand. We deliberately do *not* auto-install on
     `pnpm install` because silently mutating a contributor's git config
     (and breaking sandboxed/CI environments) is worse than asking once.
   - The hook runs `biome check --staged --no-errors-on-unmatched`, so it's
     fast on big diffs and a no-op when nothing staged matches biome's
     include globs. The typecheck + unit-test gate lives in CI; pre-commit
     stays sub-second so developers don't develop the `--no-verify` habit.

3. **`turbo.json`**:
   - `cache: false` on `db:generate`, `db:migrate`, `db:seed`, `test:e2e`.
   - Kept `^build` dependencies on `lint`/`typecheck`/`test`/`test:unit` so
     proto bindings are generated before anything that consumes them.
   - `dev` already had `cache: false, persistent: true` — unchanged.

4. **`package.json`** (root):
   - `lint` → `biome check .` (was `turbo run lint`, which missed 5 packages).
   - Added `setup:hooks` → `node ./scripts/setup-hooks.mjs`.

5. **`docs/SETUP.md`** — a <50-line developer setup guide. Prereqs,
   first-run, everyday commands, env vars, test accounts, hooks, CI, reset.

## Net result

- Every PR runs a real validation pipeline: install → proto → lint →
  typecheck → unit tests → build, fail-fast, filtered to affected packages
  via turbo so a PR touching one app doesn't rebuild the other.
- Local contributors get a sub-second pre-commit Biome check they can opt
  into with one command.
- Setup docs live in one file, short enough to actually be read.
