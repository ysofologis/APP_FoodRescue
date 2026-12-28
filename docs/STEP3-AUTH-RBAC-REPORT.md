# Milestone 1 — Step 3: Auth & RBAC Completion Report

Branch: `step3/auth-rbac` (fast-forwarded onto `main` locally; not pushed).
Baseline: `7f9345b` (origin/main). Steps 4/5/6 not started.

## 1. Provisioning decision — transactional (same use-case), not event-driven

Donor and recipient registration now provisions the linked `AuthAccount`
(role + `linkedId` → donor/recipient record) **inside the registration
use-case** (`RegisterDonorCommandHandler`,
`RegisterRecipientCommandHandler`, via the auth-owned
`AuthAccountProvisioner` port).

Reasons:
- An account-less donor/recipient is *unusable* (cannot log in to create
  or claim), so credential validation and duplicate-email 409s must
  surface synchronously on the registration response.
- The provisioner runs **before** the domain record is saved, so a
  failure (409 duplicate email, weak password) leaves no orphaned
  donor/recipient behind. SQLite + one-repo-per-call means there is no
  real multi-aggregate transaction; ordering gives the clean failure
  mode for the demo.
- `AuthAccountProvisionedEvent` is still published for auditability, so
  the event-driven path is available later without API change.

To be copied into the context map at Step 6.

## 2. Write endpoints → required role(s) → enforcing layer

| Endpoint | Required role(s) (RolesGuard) | Deeper rule enforced in |
|---|---|---|
| `POST /api/donors` | public by design (self-registration + provisioning) | use-case (password ≥ 8, 409 dup email) |
| `POST /api/recipients` | public by design (same) | use-case (same) |
| `POST /api/auth/login` | public | — |
| `POST /api/listings` | DONOR (admin implicit) | **use-case**: `dto.donorId` must equal JWT `linkedId` (ownership, FR-DM) |
| `POST /api/listings/:id/claim` | RECIPIENT (admin implicit) | **use-case**: recipient must be `VERIFIED` (FR-RM-01/BR-02/BR-03) and may claim only for itself; **domain**: `FoodListing.claim` status/window invariants |
| `POST /api/distribution-runs` | DRIVER, ADMIN | — |
| `POST /api/distribution-runs/:id/assign-driver` | DRIVER, ADMIN | controller: driver may assign only itself |
| `POST /api/distribution-runs/:id/confirm-pickup` | DONOR, DRIVER, VERIFIER, ADMIN | **use-case** (two-sided, FR-LT-04): requester must own ALL run listings (donor side) or be the assigned driver/staff (`RunPartyReadPort` ACL) |
| `POST /api/distribution-runs/:id/confirm-delivery` | RECIPIENT, DRIVER, VERIFIER, ADMIN | **use-case**: requester must be the assigned driver or a recipient that claimed a run listing (receipt side); other parties 403 |
| `POST /api/distribution-runs/:id/cancel` | DRIVER, ADMIN | — |
| `POST /api/verifications` | VERIFIER, ADMIN | (was already guarded) verifierId from JWT |
| `POST /api/verifications/blacklist` | VERIFIER, ADMIN | (was already guarded) |
| `POST /api/disputes/:id/resolve` | VERIFIER, ADMIN | controller: resolver id taken from JWT `linkedId`, body value ignored |
| `POST /api/impact` | VERIFIER, ADMIN | (staff write; becomes internal once Step 4 wires delivery→impact) |
| `PUT/PATCH` edits of listings | n/a — no edit endpoints exist yet (FR-DM "edit" is Step 4 territory; create-ownership covered) | — |

`JwtAuthGuard` additionally loads the backing account and rejects
401 when it is missing or **deactivated**, so a live token cannot
outlive its account (E2E-covered).

## 3. Read endpoint decisions

| Endpoint | Decision | Why |
|---|---|---|
| `GET /api/impact/public` | **stays unauthenticated** | FR-IA-01 public transparency |
| `GET /api/listings`, `GET /api/listings/:id` | any authenticated role | marketplace browse is the recipient journey; donors/admins too |
| `GET /api/donors/:id`, `/impact`, `/dashboard` | authenticated; **self-or-staff** (403 otherwise) | donor dashboard is private (FR-DM-05) |
| `GET /api/recipients/:id/impact` | self-or-staff | |
| `GET /api/recipients`, `GET /api/recipients/:id` | VERIFIER, ADMIN | directory includes PENDING applications (FR-TV-01) |
| `GET /api/verifiers` (both controllers) | VERIFIER, ADMIN | staff roster; public transparency page reads `/impact/public` only |
| `GET /api/drivers/:id/runs` | authenticated; DRIVER self-or-staff | |
| `GET /api/disputes` | VERIFIER, ADMIN | staff workflow (FR-TV-03) |
| `GET /api/impact/report` | VERIFIER, ADMIN | per-org reporting; public totals live on `/impact/public` |

Nothing is left open by accident; the only unauthenticated routes are
`/api/auth/login`, `/api/donors`, `/api/recipients` (registration) and
`/api/impact/public`.

## 4. Token limits (demo scope, also in README + .env.example)

- **No refresh tokens. No password-change endpoint.** Stated scope-out
  per the milestone doc; single access token, `JWT_EXPIRES_IN`
  (default `24h`).
- `JWT_SECRET` **must come from the environment** — it was previously
  hard-coded (`dev-secret-change-me` fallback in `auth.module.ts`); now
  the app refuses to boot without it outside `NODE_ENV=test`.
- Deactivated accounts lose access immediately on the next request
  (guard re-reads the account), which softens the no-revocation gap.
- No public driver signup: `AuthBootstrap` seeds one DRIVER account
  (`DRIVER_EMAIL`/`DRIVER_PASSWORD`, `SEED_DEMO_DRIVER=false` to skip).
  FR-LT-01 (driver registration) remains a later step.

## 5. Frontend

- `core/auth/auth.guard.ts`: `roleGuard(...roles)` added (token **and**
  role match), `authGuard` kept for any-authenticated use.
- Routes: `/donor` → DONOR only; `/recipient` → RECIPIENT only;
  `/donor/register`, `/recipient/register` are now **public flat
  routes** (they were unreachable behind a token-presence guard before —
  registration must work pre-login); wrong-role → `/impact`.
- Registration pages/DTOs add the required `password` field; login
  redirects each role to its dashboard; header nav shows role-appropriate
  links. Login/register flows verified live against a smoke server.

## 6. Tests & builds

- Unit (`backend: npm test`): **194 passed / 0 failed** (15 suites; was
  176/12). New: provisioner (idempotency/409/hash/event), claim use-case
  (unverified 403, suspended 403, self-only, staff ok, happy 200),
  pickup/delivery party checks.
  - Node-20 CI compatibility: unit specs now import `@nestjs/common`
    exceptions; a `moduleNameMapper` stub (`test/unit/nest-stubs/`) keeps
    plain-jest CommonJS green on the CI baseline (NestJS 12 is ESM-only
    and `require(esm)` needs Node ≥ 24.9). Verified under node v20.19.5
    and v26.15.1. No SIGBUS/unrs-resolver issue seen this run.
- E2E (`npm run test:e2e`): **45 passed / 0 failed** (2 suites; was 3).
  `happy-path.e2e-spec.ts` rewritten to use legitimate roles end-to-end
  (incl. unverified-claim 403 before verification, donor-side pickup and
  recipient-side delivery via tokens). New `auth-rbac.e2e-spec.ts`: 401
  on every write endpoint unauthenticated, 403 wrong-role per table,
  ownership spoofing 403, deactivated-account 403→401, public impact 200
  anonymous.
- Auth-related unit coverage (`jest --coverage`):
  auth/domain 95–100 %, auth/infrastructure/provisioning 100 %,
  donor/application/commands 26 %→higher for the three touched handlers
  (guard layer itself is exercised by E2E; presentation coverage by
  design comes from the Supertest suites).
- Builds: `backend npm run build` ✔, `frontend npm run build` ✔
  (dist artifacts committed, as they are tracked in this repo).
- Live smoke (temp DB in /tmp, port 3931, then removed): admin/driver
  seeds, donor register+login+create listing, wrong-role run 403,
  unauthenticated 401, public impact 200, boot refusal without
  `JWT_SECRET`.

## 7. Commit list (origin/main..HEAD)

| Hash | Title |
|---|---|
| 9d9f05e | wip(step3): auth core — env-only JWT secret, DRIVER role, provisioner port + impl, CurrentUser decorator, run-party port |
| 9ec0aeb | feat(auth): RBAC guards on all write controllers, transactional account provisioning, verified-only claims, two-sided run confirmation |
| 143b6c0 | feat(frontend): role-aware route guard, public registration routes, password fields |
| ee15277 | test(auth): RBAC E2E matrix, use-case specs, Node-20 stubs for unit jest |
| 4a2c535 | build(frontend): refresh committed dist artifacts after role-guard changes |
| bc382ba | docs: Step 3 RBAC/limits in READMEs and .env.example |
| 5d12cbe | docs(trust): note duplicate /verifiers read route stays guarded on both controllers |
| (this) | docs(report): Step 3 report |

## 8. ⚠️ Concurrent-writer incident (for the coordinator)

While this task ran, **another agent was working in the same checkout**
(a11y/WCAG task). Between 15:53 and 16:01 EET it created commits on
`main` and `a11y/wcag-2.2-aa-audit`, ran `git reset --hard`, and switched
the checked-out branch mid-session; a hard reset at ~16:01 destroyed
several of my in-progress tracked-file edits. Mitigations applied: work
moved to dedicated branch `step3/auth-rbac` with frequent commits; the
a11y branch pointer was restored to its last state as the other worker
left it (`d3546b4`, incl. `0f814e7` audit + `a7ca8ec` focus-visible
commits — its frontend html changes are NOT in main/this branch, which
stays pure 7f9345b+Step 3). The untracked root `package-lock.json` was
left untouched. **Recommendation:** serialize writers or use separate
worktrees; the two change sets touch frontend files (`app.component.html`
etc.) and will need a deliberate merge.

## 9. Confirmations

- No push performed; `main` fast-forwarded locally to the Step 3 tip (branch
  `step3/auth-rbac` kept as the working branch).
- No `.env`, `*.db`, `coverage/` files staged in any commit.
- Tree clean except the untouched untracked `package-lock.json`.
- Smoke server stopped, ports free, temp DBs/logs removed.
- Steps 4, 5, 6 not started; a11y branch preserved at `d3546b4`.
