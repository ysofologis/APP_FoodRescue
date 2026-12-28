# Milestone 1 — Step 5: Frontend Features (Logistics, Trust, Analytics)

Date: 2026-12-28. Branch: `main` (local commits only, **no push**).
Baseline: `69a6119` (Step 4 report tip). Scope discipline: Step 6
(docs hardening) untouched; untracked root `package-lock.json`
untouched; backend domain/auth logic untouched.

---

## 1. A11Y BRANCH RECONCILIATION — Decision: **A (merged)**

### Evidence

| Check | Result |
|---|---|
| Branch state pre-flight | `a11y/wcag-2.2-aa-audit` @ `d3546b4`, local == `origin/a11y/wcag-2.2-aa-audit`; main @ `69a6119` in sync with origin/main; tree clean except untracked root `package-lock.json` |
| Conflict safety | `git merge-tree --write-tree main a11y/...` → clean tree, **0 conflict markers** |
| Merge commit | **`ea903b1`** — `Merge branch 'a11y/wcag-2.2-aa-audit' into main` — auto-merged `app.component.html`, `donor-register.page.html`, `recipient-register.page.html` via `ort`, no manual conflict resolution needed |
| Content shipped | WCAG 2.2 AA audit fixes (skip-link, focus-visible, heading order, table captions/`scope`, `role=alert/status`, contrast), page `<title>` per route, `scripts/a11y-check.mjs` axe gate + CI job, Node-20 ws fallback |
| Post-merge verification | `npm run build` ✔, `npm run a11y` ✔ (all routes clean), then the three **new** Step 5 feature routes were added to the gate's route list and pass as well (12/12 PASS) |
| Branch intact | `a11y/wcag-2.2-aa-audit` still at `d3546b4` (local and origin); nothing deleted, nothing force-pushed, no history rewritten |

**Rationale for A:** Step 5 builds new UI in the same files the a11y
branch touched (`app.component.*`, feature html). Merging first meant
the new pages were written *to* the a11y conventions (h1-per-page,
captioned tables, role=alert/status, aria-labels) instead of creating
a second reconciliation debt, and the axe gate immediately covers the
new routes. The merge was verifiably conflict-free, so B's "defer"
path would only have preserved divergence for no benefit.

---

## 2. Features built (in milestone order)

### 2.1 Logistics — FR-LT-04 (commit `ae49c11`)

| Artifact | Path | Notes |
|---|---|---|
| ACL service | `core/api/logistics-api.service.ts` | `LogisticsApiService` over `/api/distribution-runs` (list/create/assign-driver/confirm-pickup/confirm-delivery/cancel) |
| Mappers + invariants | `core/api/logistics-mappers.ts` | `validateRunForm` (name 2–255, UUID driver, ≥1 UUID listing, valid date, notes ≤500 — mirrors `CreateRunDto`), `toCreateRunDto` (trim + ISO-8601), `validateCancelReason` (3–500), `runActionsFor` state machine (SCHEDULED→IN_TRANSIT→DELIVERED; cancel before DELIVERED) |
| Run board | `logistics-feature/driver-runs.page.*` | My-runs table (backend narrows DRIVER tokens to own runs), create-run form with CLAIMED-listing picker (`GET /api/listings?status=CLAIMED`), role-aware staff variant |
| Run detail | `logistics-feature/run-detail.page.*` | Loads run via the list endpoint (**backend exposes no `GET /distribution-runs/:id`** — noted in §4), listings resolved through `/api/listings`, action buttons gated by `runActionsFor` |
| Routes | `/logistics` (list), `/logistics/:id` (detail) | `roleGuard('DRIVER','VERIFIER','ADMIN')` — matches the Step 3 backend guard matrix (server also enforces per-party checks) |

### 2.2 Trust — FR-TV-01/02/03 (commit `8ec18e0`)

| Artifact | Path | Notes |
|---|---|---|
| ACL service | `core/api/trust-api.service.ts` | `/api/verifications`, `/api/verifications/blacklist`, `/api/disputes?openOnly=`, `/api/disputes/:id/resolve`, `/api/verifiers`, pending-queue via `/api/recipients?verifiedOnly=false` |
| Mappers | `core/api/trust-mappers.ts` | UUID/type/length rules mirroring `VerifyOrganizationDto`/`BlacklistOrganizationDto`; **resolution ≥10 chars mirrors the Step 4-fixed `DisputeResolutionService` domain rule (not just the 3-char DTO rule)**; `canResolveDispute` (OPEN only) |
| Dashboard | `trust-feature/verification-dashboard.page.*` | Applications queue with inline Verify, verify/blacklist-by-id forms with reason logging, open-dispute queue with resolve drawer, active-verifiers panel |
| Route | `/trust` | `roleGuard('VERIFIER','ADMIN')` |

### 2.3 Analytics — FR-IA-01 (commit `35d77b3`)

| Artifact | Path | Notes |
|---|---|---|
| ACL service | `core/api/analytics-api.service.ts` | staff `GET /api/impact/report` (VERIFIER/ADMIN); per-user impact + public totals **reuse the existing `DonorApiService` / `PublicImpactApiService`** — same endpoints, same data as the public impact page |
| Mappers | `core/api/analytics-mappers.ts` | `impactShare` (capped, guards 0/NaN), `sumMetrics` |
| Donor page | `analytics-feature/donor-impact.page.*` | own totals + share-of-network table + DISTRIBUTED listing count |
| Recipient page | `analytics-feature/recipient-impact.page.*` | meals received + share-of-network table |
| Staff report | `analytics-feature/impact-report.page.*` | metrics table + aggregate, cross-referenced with the public numbers |
| Routes | `/analytics/donor` (DONOR), `/analytics/recipient` (RECIPIENT), `/analytics/report` (VERIFIER/ADMIN) | parent `authGuard`, children per-role `roleGuard` |

### 2.4 Wiring (commit `d7d2628`) + harness (commit `d1010a9`)

- `app.routes.ts`: all six new routes with Step 3 guards (no guard
  logic changed — existing `authGuard`/`roleGuard` reused).
- `app.component.html`: role-aware nav (driver → Runs;
  verifier/admin → Verify/Runs/Report; donor/recipient → Impact).
- `login.page.ts`: per-role landing — DRIVER → `/logistics`,
  VERIFIER/ADMIN → `/trust` (previously staff landed on `/impact`
  because they had no surface; Step 5 gives them one).
- Donor/recipient dashboards link into their `/analytics/*` pages.
- **Karma harness** (the Step 0–4 gap): the frontend shipped no karma
  deps, no `karma.conf.js`, no builder `include`, and `npm test` could
  not run at all. Added `karma`, `karma-jasmine`,
  `karma-chrome-launcher`, `jasmine-core`, `@types/jasmine`; a
  headless-Chrome config (`--no-sandbox`, local-friendly); wired
  `karmaConfig` + `include: ["**/*.spec.ts"]` into `angular.json`;
  `types: ["jasmine"]` in tsconfig. **`npm test` now runs real specs.**
- `scripts/a11y-check.mjs`: ROUTES extended with the five new route
  paths; all pass the axe WCAG 2.2 AA gate.

---

## 3. Acceptance evidence

### 3.1 End-to-end UI walkthrough (real backend, real /api, no mocks)

Fresh backend on a throwaway temp DB (`DB_PATH=/tmp/frn-e2e/ui-acceptance.db`,
random JWT secret, `ng serve` on :4321 with `/api` proxy); seed: donor
"UI Bakehouse" + recipient "UI Shelter" registered via API, admin
verified the recipient, recipient claimed the listing. Driven with
headless Chrome (agent-browser), network log as evidence:

| Step | Route/UI action | Network | Result |
|---|---|---|---|
| Driver login | `driver@foodrescue.local` (seeded) → auto-land | POST `/api/auth/login` 200 | lands on `/logistics` |
| Create run | fill name, tick "UI Croissants" (CLAIMED), submit | POST `/api/distribution-runs` 200 | run `f742a703…` SCHEDULED, appears in board |
| **Pickup** | run detail → "Confirm pickup" | POST `/api/distribution-runs/f742a703…/confirm-pickup` **200** | notice "IN_TRANSIT", status chip IN_TRANSIT, delivery button appears |
| **Delivery** | run detail → "Confirm delivery" | POST `/api/distribution-runs/f742a703…/confirm-delivery` **200** | status DELIVERED, cancel hidden (state machine) |
| Impact reflection | (server) DeliveryCompleted → subscriber | GET `/api/impact/public` | `11 meals / 12.5 CO₂ / 5 kg` — real delivery data |
| **Verifier verify** | admin → `/trust`, refresh, inline "Verify" on PENDING "UI Shelter Two" | POST `/api/verifications` **200** | notice "Verified RECIPIENT 862d53db…", row flips PENDING→VERIFIED |
| **Verifier blacklist** | blacklist-by-id with reason | POST `/api/verifications/blacklist` **200** | notice "Blacklisted RECIPIENT fa292a97…" |
| Staff report | `/analytics/report` | GET `/api/impact/report`, `/api/impact/public` | 11 / 12.5 / 5 — **identical to public page** |
| **Donor impact** | donor login → `/analytics/donor` | GET `/api/donors/:id/impact`, `/api/impact/public` | own totals 11/12.5/5, share table 100% |
| **Recipient impact** | recipient login → `/analytics/recipient` | GET `/api/recipients/:id/impact`, `/api/impact/public` | 11/12.5/5 |
| Guards | recipient opens `/trust`, `/analytics/report` | — | redirected to `/impact` (roleGuard) |

### 3.2 Test/build matrix

| Command | Result |
|---|---|
| backend `npm test` | **22 suites / 242 tests passed** (unchanged — no backend code touched) |
| backend `npm run test:e2e` | **4 suites / 54 tests passed** (happy path still green over /api) |
| backend `npm run build` | green |
| frontend `npm test` | **34 tests passed, 0 failed** (was: not runnable — now real: AuthService 4, guards 6, logistics mappers 5, trust mappers 5, trust ACL 4, analytics mappers 2, DriverRunsPage 3, RunDetailPage 5) |
| frontend `npm run build` | green — initial 403.22 kB, under the 500 kB warning / 1 MB error budget |
| frontend `npm run a11y` | **12/12 routes PASS** (incl. 5 new Step 5 routes) |

New frontend test coverage: guards (Step 3 matrix incl. Step 5
routes), all three mapper modules, TrustApiService ACL contract, and
both logistics pages (HTTP-level, `HttpTestingController` — requests
assert against the real `/api` paths).

---

## 4. Not wired / deliberately left (say-so, not faked)

1. **Dispute *opening***: no backend write endpoint creates disputes
   (`DisputeAggregate.create` exists only in domain + specs; the trust
   controller has list/resolve only). The UI therefore shows and
   resolves the queue but offers no "open dispute" button; with no
   seeded disputes the queue displays "No open disputes". Backend
   endpoint = Step 4/6 territory, out of Step 5 scope.
2. **Run detail by id**: backend has no `GET /distribution-runs/:id`;
   the detail page fetches the list and filters client-side (fine for
   demo-scale data).
3. **Donor applications queue**: no `GET /api/donors` list endpoint
   (by Step 3 design); the trust page verifies **recipients** inline
   from the queue and **donors by UUID** via the by-id form. Verifying
   a donor end-to-end from a list needs that backend read first.
4. **Driver registration**: still seeded-only (`SEED_DEMO_DRIVER`),
   per Step 3 decision — no UI.
5. **Self-signed pickup as donor** (the literal "donor confirms
   handover" side): works server-side (party check `donorOwnsAllListings`)
   but has no donor-side run UI; the donor dashboard shows listing
   status transitions. A donor run picker was judged redundant for the
   demo (driver-side covers FR-LT-04 in the UI; E2E covers both
   sides); easy follow-up if wanted.
6. **Committed dist**: refreshed tracked-only (`frontend/dist`),
   matching the Step 3 convention; new *untracked* build caches
   (webpack/vite packs) intentionally left out of commits.
7. `.angular/cache/…/angular-compiler.db{,-lock}` appear in the
   filtered "staged db" grep above only because **Step 3 already
   tracked** those build caches; no runtime `*.db`, `.env`, or
   coverage file is staged anywhere.

## 5. Commits

| Hash | Title | Files |
|---|---|---|
| `ea903b1` | Merge branch 'a11y/wcag-2.2-aa-audit' into main (decision A) | 16 files (a11y gate + html fixes, from the branch) |
| `d1010a9` | test(frontend): karma+headless-Chrome harness so ng test actually runs | package.json, package-lock.json, angular.json, karma.conf.js, tsconfig.json, auth.service.spec.ts |
| `ae49c11` | feat(frontend): logistics feature (FR-LT-04) | logistics-api.service, logistics-mappers(+spec), driver-runs.page(+html/css/spec), run-detail.page(+html/css/spec), auth.guard.spec |
| `8ec18e0` | feat(frontend): trust feature (FR-TV) | trust-api.service(+spec), trust-mappers(+spec), verification-dashboard.page(+html/css) |
| `35d77b3` | feat(frontend): analytics feature (FR-IA-01) | analytics-api.service, analytics-mappers(+spec), donor/recipient-impact.page, impact-report.page (+html/css ×3) |
| `d7d2628` | feat(frontend): wire routes, role guards, nav + a11y route list | app.routes.ts, app.component.html/.ts, login.page.ts, donor/recipient dashboards, scripts/a11y-check.mjs |
| `ae56466` | build(frontend): refresh committed dist artifacts | frontend/dist (tracked set), .angular compiler cache (tracked set) |
| (this) | docs(step5): features report | docs/STEP5-FEATURES-REPORT.md |

## 6. Confirmations

- **Tree clean** except the untouched untracked root `package-lock.json`
  (and build-local caches `frontend/.angular/cache/{angular,babel,vite}-webpack`
  regenerated by builds; untracked, left alone).
- **No push** performed (main is local-only ahead of origin/main).
- **No `.env`, runtime `*.db`, or `coverage/` staged** in any commit
  (backend/food-rescue.db untouched on disk and in git).
- **No servers left running** (backend :3000 and `ng serve` :4321
  killed and verified down; temp DB deleted; browser sessions closed).
- **Step 6 untouched**: no context-map, per-aggregate READMEs,
  README fixes, migrations, or compose hardening in these commits —
  only this report file under `docs/`.
- **a11y branch intact**: still at `d3546b4` (local == origin), per
  decision A it was *merged into* main; not deleted, not rewritten.
