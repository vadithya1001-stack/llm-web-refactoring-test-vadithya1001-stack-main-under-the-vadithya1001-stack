# Chirp — developer setup

## Prerequisites

- **Node.js** 20+ (LTS). `node --version`
- **pnpm** 9.15+. `corepack enable && corepack prepare pnpm@9.15.0 --activate`
- **Git**.

## First-time setup

```bash
pnpm install                   # install every workspace
pnpm run proto:generate        # generate TS bindings from .proto files
pnpm run db:generate           # generate Drizzle migrations (no-op if up to date)
pnpm run db:migrate            # apply migrations to ./chirp.db
pnpm run db:seed               # load alice/bob/charlie/diana/admin test users
pnpm run setup:hooks           # install the git pre-commit hook (opt-in)
```

## Everyday commands

```bash
pnpm run dev                   # api + user app + admin app, all at once
pnpm run dev:api               # api only (http://localhost:3001, grpc :50051)
pnpm run dev:user              # user app only (http://localhost:3000)
pnpm run dev:admin             # admin app only (http://localhost:3002)

pnpm run lint                  # Biome lint + format check, whole repo
pnpm run lint:fix              # Biome auto-fix
pnpm run typecheck             # Turbo: tsc --noEmit in each package
pnpm run test                  # all tests
pnpm run test:unit             # unit tests only
```

## Environment variables

- `GRPC_JWT_SECRET` — **required** in production (min 32 chars). Dev falls
  back to a per-process random secret and logs a warning.
- `DATABASE_URL` — defaults to `file:./chirp.db`.
- `GRPC_PORT` / `HTTP_PORT` — default 50051 / 3001.

## Test accounts (after seed)

| Email                | Password      | Role      |
|----------------------|---------------|-----------|
| alice@test.com       | password123   | user      |
| bob@test.com         | password123   | user      |
| admin@chirp.test     | admin123      | admin     |
| moderator@chirp.test | mod123        | moderator |

## Git hooks

`pnpm run setup:hooks` points `core.hooksPath` at `./.githooks`. The
pre-commit hook runs `biome check --staged` — fast enough that you won't
want to bypass it. Disable with `git config --unset core.hooksPath`.

## CI

`.github/workflows/ci.yml` runs on every PR and push to main: install → proto
generate → lint → typecheck → unit tests → build. Each step fails fast.
Typecheck / test / build are filtered with Turbo so only changed packages
(and their dependents) rebuild on PRs.

## Reset everything

```bash
pnpm run clean
rm -f chirp.db chirp.db-shm chirp.db-wal
pnpm install && pnpm run proto:generate && pnpm run db:migrate && pnpm run db:seed
```
