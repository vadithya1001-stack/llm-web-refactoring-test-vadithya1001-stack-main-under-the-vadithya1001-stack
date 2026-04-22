# Issue 1 — Credential storage + client/API trust

## 1. Credential storage vulnerability

### What
`apps/api/src/services/utils.ts` hashed passwords with:

```ts
createHash("sha256").update(password + "salt").digest("hex");
```

- **SHA-256 is not a password KDF.** It's designed to be fast; modern GPUs compute
  billions of SHA-256/s. A stolen `users` dump can be cracked offline in minutes
  for common passwords.
- **Static salt.** Every user shared the same salt `"salt"`, so a single rainbow
  table works against all accounts and identical passwords produce identical
  hashes (obvious from a quick `SELECT passwordHash, COUNT(*)`).
- **No work factor.** No ability to raise cost over time.

### Exploit
1. Attacker gains read access to `users` (SQL injection, backup leak, compromised
   replica, insider).
2. They precompute `sha256(guess + "salt")` for any wordlist and join against
   the stolen hashes. Password reuse across services is then compromised too.

### Severity
**Critical** for any service holding real credentials. Stolen hashes are
effectively plaintext for weak-to-moderate passwords.

### Fix
Swap to **scrypt** (built into Node — zero new dependencies). Parameters
`N=2^14, r=8, p=1, keylen=64` follow OWASP's 2023 interactive-login guidance.
Each hash carries a random 16-byte salt and is stored as
`scrypt$<saltHex>$<hashHex>`, so the algorithm and parameters travel with the
hash and we can rotate later.

### Backwards-compatible migration
We don't have plaintexts for seeded users, so a one-shot rehash is impossible.
Instead:

1. `verifyPassword` detects the stored format. `scrypt$…` → scrypt verify.
   Bare 64-char hex → treat as the legacy SHA-256+`"salt"` hash and compare with
   `timingSafeEqual`.
2. On a **successful** login against a legacy hash, `loginUser` silently
   rehashes the password with scrypt and updates the row. Best-effort — a
   failed write never blocks the login.
3. Every successful login migrates the user. Accounts that never log in stay on
   the legacy format until an operator forces a password reset — acceptable
   because the legacy verify path is still gated by the correct plaintext, but
   the risk should be closed by forcing a reset for dormant accounts.

### Tests
`apps/api/src/services/auth.security.test.ts`:

- New hashes are not SHA-256+`"salt"` and differ per call (per-user salt).
- `verifyPassword` still accepts a legacy SHA-256 hash (proves the migration
  window works) and rejects the wrong password.
- Logging in with a seeded legacy hash succeeds **and** rewrites the stored
  hash to `scrypt$…`.
- Wrong password against a legacy hash is rejected.

## 2. Trust establishment between client and API

### What
`apps/api/src/middleware/auth.ts` used to do:

```ts
const JWT_SECRET = process.env.GRPC_JWT_SECRET || "chirp-grpc-jwt-secret-key-at-least-32-chars";
```

- **The fallback is in the public source.** Any attacker who reads the repo can
  sign a valid admin JWT and call the gRPC API as any user.
- No environment validation — a production deploy missing the env var silently
  ran with the well-known default.

### Exploit
```ts
jwt.sign({ userId: "victim-id", username: "victim", role: "admin" },
         "chirp-grpc-jwt-secret-key-at-least-32-chars");
```
Paste the result into any handler's `sessionToken` field and you're authenticated
as that user with admin privileges.

### Severity
**Critical.** Full authentication bypass by reading a file.

### Fix
`resolveJwtSecret()` in [middleware/auth.ts](../apps/api/src/middleware/auth.ts):

- Uses `process.env.GRPC_JWT_SECRET` when it's ≥ 32 chars.
- **Throws** at startup when `NODE_ENV === "production"` and the env var is unset
  or too short — fail fast instead of silently insecure.
- In dev/test, falls back to `randomBytes(32)` per process with a console warning.
  Sessions don't survive a restart, which is strictly safer than a public
  constant.

### Tests
`apps/api/src/middleware/auth.security.test.ts`:

- A token signed with the formerly-hardcoded default is rejected by
  `validateSessionToken`.
- A token signed with any attacker-chosen secret is rejected.

Together they prove the forgery vector is closed.

## Deploy checklist (follow-up)

- Set `GRPC_JWT_SECRET` in every non-dev environment (`openssl rand -hex 32`).
- Plan a forced-reset flow for accounts that haven't logged in within N days so
  the legacy-hash population drains to zero.
- Terminate TLS on the gRPC listener once infra is ready
  (`apps/api/src/grpc/server.ts` currently uses
  `ServerCredentials.createInsecure()` — out of scope for this commit).
