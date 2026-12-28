# Milestone 1 — Step 4: Differentiating Domain Gaps — Closure Report

Date: 2026-12-28. Branch: `main` (local commits only, no push). Baseline:
`add0609` (Step 3 report). Scope discipline: Step 5 (frontend features)
and Step 6 (docs hardening / context-map file) untouched; the
`a11y/wcag-2.2-aa-audit` branch untouched; untracked root
`package-lock.json` untouched.

Every Step 4 bullet from the milestone is below with an explicit
decision: **IMPLEMENTED** (+ code paths + tests) or **SCOPED OUT**
(+ rationale, to be copied into the Step 6 context map). Nothing is
left "assumed done".

## 1. Decision matrix (summary)

| # | Milestone bullet / defect | Decision | Where |
|---|---|---|---|
| 1 | Listing expiry FR-DM-03 | **IMPLEMENTED** (in-process demo timer, documented) | `donor/domain/aggregates/food-listing.aggregate.ts` (`expire()`, `isPastPickupWindow()`), `donor/domain/events/listing-expired.event.ts`, `donor/application/services/listing-expiry.job.ts`, repo port + impl `findExpired`/`findClosingWithin` |
| 2 | Matching & priority FR-RM-03/04/05 | **IMPLEMENTED (documented subset)**: priority policy + waitlist + priority-sorted suggestions; geocoded distance + full engine **SCOPED OUT** | `recipient/domain/services/matching-priority.policy.ts`, `recipient/domain/aggregates/listing-waitlist.aggregate.ts`, `recipient/application/commands/join-waitlist.command.ts`, `recipient/application/queries/get-matching-listings.query.ts`, controller `POST /api/recipients/:id/waitlist`, `GET /api/recipients/:id/matches` |
| 3 | Claim aggregate decision | **KEPT claim-on-listing — deliberate** (rationale §3) | `donor/application/commands/claim-listing.command.ts` header |
| 4 | Two-sided confirmation FR-LT-04/BR-03 | **VERIFIED complete** (Step 3 work; no single-sided path found) | logistics confirm-pickup/delivery use-cases + `RunPartyReadPort`; E2E-pinned |
| 5 | Outbox §7.1 | **SCOPED OUT** (rationale §6) | — |
| 6 | Audit trail scope FR-CC-01 | **DECLARED**: verifier audit is the demo's audit boundary; listing-trail events now exist for a future audit subscriber (§7) | trust `VerificationAuditSubscriber` (unchanged) |
| 7 | Defect: `result.kgDelivered` alias bug | **FIXED** | `analytics/infrastructure/repositories/impact-metric.repository.ts` |
| 8 | Defect: delivery→impact reflection | **IMPLEMENTED** | `analytics/application/subscribers/delivery-impact.subscriber.ts`, `analytics/application/ports/delivered-listing-read.port.ts`, `analytics/infrastructure/acl/delivered-listing-read.adapter.ts`, `ImpactMetricAggregate.fromDeliveredKg()` |
| 9 | Defect: `/health` 404 under compose healthcheck | **FIXED** | `shared/presentation/health.controller.ts` (`GET /api/health`), `docker-compose.yml` + `docker-compose.dev.yml` now probe `/api/health` |
| 10 | Gap: event-less listing transitions | **FIXED** for FoodListing (pickup/distributed/cancelled events); donor/run void transitions **SCOPED OUT** (§5) | `donor/domain/events/listing-{picked-up,distributed,cancelled}.event.ts` + subscribers |
| 11 | Gap: placeholder object-events | **FIXED** — `VerifierCreatedEvent` class; `create()` returns real `ImpactRecordedEvent` | trust + analytics aggregates |
| 12 | Gap: kg-derived impact maths | **FIXED** — derivation moved into analytics domain (0.45 kg/meal, 2.5 kg CO₂e/kg, Feeding-America / US-EPA demo conventions) | `ImpactMetricAggregate.fromDeliveredKg()` |
| 13 | Gap: DisputeResolutionService rule mismatch | **FIXED** — command defers to the domain service (≥10 chars, single rule) | `trust/application/commands/resolve-dispute.command.ts` |

## 2. Listing expiry (FR-DM-03) — implemented

Domain: `FoodListing.expire(now)` performs the guarded terminal
transition `AVAILABLE → EXPIRED` (rejects any other status, and rejects
while the window is still open) and returns a
`ListingExpiredEvent`. `isPastPickupWindow(now)` keeps the "past the
window" predicate on the aggregate; the job re-checks it against its own
injected clock, so the rule lives in the domain, not the scheduler.

Job: `ListingExpiryJob` (`donor/application/services/`) runs one pass
(`runOnce()`): emits `ListingExpiringEvent` for AVAILABLE listings whose
window closes inside the notice horizon (deduped per process; horizon
`LISTING_EXPIRY_NOTICE_HOURS`, default 1h), then expires everything
already past, saving and publishing `ListingExpiredEvent` per listing.
`claim()` on an EXPIRED listing fails the existing status invariant
(surfaces as 422 through `DomainErrorFilter`).

**Demo-scope documentation (task asked explicitly):** the trigger is a
lightweight **in-process `setInterval`** (period
`LISTING_EXPIRY_INTERVAL_MS`, default 60s, `unref()`'d so it never
keeps the process or a test harness alive), started on module init and
opt-out with `LISTING_EXPIRY_JOB=false`. Rationale: the demo runs a
single API process with one SQLite file; a Nest `@nestjs/schedule` cron
adds a dependency with no behavioural difference at this scale, and a
durable/queue-based scheduler is meaningless without the outbox (§6).
`runOnce()` is the single code path shared by the timer, the unit specs
(stub repo + injected clock) and the E2E.

Tests: aggregate transition specs (`food-listing.aggregate.spec.ts` —
guards, event payload, terminal-ness), job specs
(`listing-expiry.job.spec.ts` — 5 cases), integration E2E
(`test/e2e/listing-expiry.e2e-spec.ts` — real `/api` + SQLite: job
drives AVAILABLE→EXPIRED visible via `GET /api/listings/:id`,
`ListingExpiredEvent` observed on the bus, advance notice emitted,
EXPIRED listing unclaimable by a verified recipient).

## 3. The Claim aggregate — decision: keep claim-on-listing (explicit, no drift)

§6 names `Claim` a core aggregate; today claiming is a state transition
on `FoodListing` inside the donor context. **Decision: deliberate keep.**

Rationale:
- The claim's core invariants — *one claim per listing* (FR-RM-04) and
  *window still open* (FR-DM-03) — are properties of the listing's own
  state machine. Under the demo's one-aggregate-per-transaction
  consistency boundary, only `FoodListing` can enforce them atomically.
  A recipient-owned `Claim` aggregate would still require a
  listing-side status guard, i.e. two aggregates must agree per claim —
  exactly the cross-boundary write the demo cannot make atomic without
  sagas/outbox (§6). It would add failure modes without removing an
  invariant.
- Step 3 already placed the *recipient-side* policy (verified-only,
  self-only) in the claim use-case, so the recipient context governs
  who may claim; the donor aggregate governs what may be claimed.
- Recipient-owned intent modelling — which §6 arguably wants from
  `Claim` — is delivered by the new **`ListingWaitlistAggregate`** in
  the recipient context (§4), reading listing state through an ACL
  port, never mutating donor aggregates.

Context-boundary impact: donor owns claim state; recipient owns
waitlist state; the boundary is read-only ACLs in both directions
(`RecipientLookupPort`, `WaitlistTargetReadPort`). The decision is
recorded at the top of `claim-listing.command.ts` and must be mirrored
into the Step 6 context map.

## 4. Matching & priority (FR-RM-03/04/05, BR-02/BR-03) — implemented subset, rest scoped out

Implemented:
- `MatchingPriorityPolicy` (recipient domain service): FR-RM-05's four
  factors as a configurable weighted score — org type (shelter >
  community kitchen/food bank > other via injectable ranks), reliability
  (`reliabilityScore`), need (`capacity.needLevel`, default 50 —
  no new persisted column), distance factor. Score bounded 0..100;
  deterministic ordering: score ↓ → reliability ↓ → id. Module factory
  accepts `MATCHING_WEIGHTS` env override.
- `ListingWaitlistAggregate` (FR-RM-04): per-listing ordered queue;
  `join(recipientId, score)` inserts at the priority position with
  first-come-first-served (`joinedAt`) as the equal-score tie-breaker
  and recipientId as the final deterministic tie; one position per
  recipient; `remove`/`next`/`positionOf`; emits
  `RecipientWaitlistedEvent`. Persisted via
  `listing_waitlists` (TypeORM, `DB_SYNCHRONIZE` demo convention).
- Use-cases: `JoinWaitlistCommandHandler` refuses **unverified**
  recipients (same trust gate as claiming — BR-02/BR-03 enforced in the
  use-case, not only the guard), non-`CLAIMED` listings (422: claim
  AVAILABLE directly), cross-recipient joins (403 self-or-staff),
  duplicates (409). `GetMatchingListingsQueryHandler` (FR-RM-03,
  reduced scope): AVAILABLE listings ranked by policy score + bounded
  +10 preferred-category affinity bonus; **an unverified recipient
  receives an empty list** (matching is a verified-org privilege).
- HTTP: `POST /api/recipients/:id/waitlist`,
  `GET /api/recipients/:id/matches` (RECIPIENT self or staff).

Scope-outs (explicit):
- **Geospatial distance.** Addresses are free-text strings in both
  contexts; geocoding/routing is out of demo scope (throw-away
  neutral: the policy treats unknown distance by dropping the factor
  and renormalising, so wiring a geocoder later changes only the
  caller). The milestone itself allows "reduce scope to a documented,
  tested subset (priority-sorted suggestions only)" — that is exactly
  this subset.
- **Promotion on release.** No claim-release/cancellation-of-claim
  path exists in the donor aggregate (cancel() exists but no
  "give-back"), so waitlist promotion (`next()` → claim offer) is not
  wired. `next()` exists and is tested; the consumer is Step 5+
  territory.
- Dietary-restriction enforcement in matching (FR-RM-02 data is now
  captured at registration) — the engine keeps it out of scoring for
  the demo; allergen fields exist on listings but cross-checking
  allergens vs restrictions is deferred (documented, not silent).

Tests: policy specs (weights, ranks, distance behaviour, invalid
config), waitlist ordering invariants (priority insertion, FCFS ties,
determinism, duplicates), join-command specs (verified-only, claimed-
only, self-only, 409, priority ordering shelter-over-OTHER), query
specs (empty-for-unverified, affinity ordering, bounds), and
`test/e2e/matching-waitlist.e2e-spec.ts` (5 journeys over `/api` with
real roles).

## 5. Event-less transitions — donor listings fixed; two siblings scoped out

Fixed: `FoodListing.confirmPickup/completeDistribution/cancel` now
return `[listing, ListingPickedUp|ListingDistributed|ListingCancelled
Event]` (same tuple convention as create/claim) and the pickup/delivery
subscribers publish them, completing the per-listing handover trail.

Scoped out (deliberate, documented):
- `DonorAggregate.verify()/suspend()` stay event-less: the donor
  lifecycle decision is *owned* by trust and already observable via
  `VerificationCompletedEvent` + the persisted audit entry; adding a
  donor-side echo event would duplicate the trail without a consumer.
- `DistributionRunAggregate.cancel()` stays event-less for the demo:
  `listing.cancel()` has no production caller today (no run-cancel →
  listing-cancel wiring; re-offering cancelled food is Step 5+ logic).
  When that wiring lands, emit a `RunCancelledEvent` then.

## 6. Outbox (§7.1) — scoped out, with context-map note

Decision: **no outbox for the demo.** Events remain in-process via
`@nestjs/cqrs` EventBus. Rationale:
- Single API process, single SQLite file, synchronous handlers; there
  is no second consumer process to deliver to, so at-least-once vs
  at-most-once collapses to "same tick, or never".
- The Step 4 additions that actually *needed* delivery guarantees
  (expiry job, delivery→impact) are idempotent-by-state: `expire()`
  refuses non-AVAILABLE, the pickup/delivery subscribers skip
  already-transitioned listings, `claim()` guards status. A replay
  cannot double-apply.
- A SQLite outbox table + dispatcher would add machinery with no test
  surface distinguishable from the direct path in one process.
Context-map note for Step 6: "domain events are in-process, at-most-
once per tick, with state-idempotent consumers; outbox deferred to any
multi-process evolution." If the project ever splits workers (e.g. a
real notification service), the `DomainEvent` subclasses are already
serialisable payloads for an outbox envelope.

## 7. Audit trail scope (FR-CC-01) — declared boundary

Decision: the **trust verifier audit (`verifier_audit`,
`VerificationAuditSubscriber`) is the demo's audit boundary**, extended
in spirit by the per-listing event trail added this step
(`FoodListingClaimed`, `ListingPickedUp`, `ListingDistributed`,
`ListingCancelled`, `RecipientWaitlisted`, delivery events) which is
**available** to an audit subscriber but not yet persisted outside the
process. Rationale: FR-CC-01's "full audit log of all critical actions"
needs a cross-context append-only store; inventing one inside the
donor/recipient contexts would blur consistency boundaries right before
Step 6's context map defines them. The event classes are the contract;
wiring a durable `AuditLogEntry` (the DTO shape already exists in
`shared/api/audit-log.dto.ts`) is an explicitly-deferred item.
No silent gap: claims/handovers are currently reconstructable from
listing state + the run aggregate, and verified through E2E assertions.

## 8. Pinned defects from Steps 1–2 — disposition

1. **`totalKgDelivered: 0`** (`result.kgDelivered` vs alias) — fixed in
   `analytics/infrastructure/repositories/impact-metric.repository.ts`;
   happy-path E2E now asserts `totalKgDelivered >= 20` (backfilled 10 +
   auto-derived 10).
2. **No delivery→impact subscriber** — implemented as
   `DeliveryImpactSubscriber` (kg-derived via
   `ImpactMetricAggregate.fromDeliveredKg`, one metric per delivered
   claimed kg listing; skips unclaimed/non-kg/zero with logs).
   `POST /api/impact` remains as the staff backfill tool (unit specs
   unchanged). Non-kg units (e.g. 'units', 'pcs') are the documented
   gap: Quantity carries no per-item mass, so only kg listings get
   automatic impact; mixed-unit totals stay backfill-only.
3. **`/health` healthcheck 404** — `HealthController` added at
   `/api/health` (global prefix), both compose files updated; E2E pins
   200 without a token. Liveness-only by design; dependency-aware
   readiness (DB ping) is Step 6 demo-hardening.
4. **EXPIRED transition / event-less transitions / placeholder
   object-events / dispute rule / kg maths** — §§2, 5, and
   commit `fix(trust)`/`fix(domain)` above; all five Step-2-pinned
   findings closed or scoped with rationale.

## 9. Test evidence

Run from `backend/` on this host (Node 26 for E2E per the documented
≥24.9 requirement; unit suite is stub-based and Node-20-safe):

- `npm test` — **22 suites, 242 tests, all passed** (baseline Step 3:
  15 suites / 194 tests → +7 suites / +48 tests: expiry aggregate+job,
  waitlist, policy, join command, matching query, delivery→impact,
  resolve-dispute).
- `npm run test:e2e` — **4 suites, 54 tests, all passed** (baseline
  45 → +5 expiry, +waitlist/matching suite). Includes the Step-1/3
  happy path over `/api` with legitimate roles (donor/recipient/
  driver/admin) still green, now additionally asserting kg totals and
  automatic impact reflection.
- Coverage (`npm run test:cov`, unit suite): all-files statements
  33.7% (Step 3 baseline 27.5% — up). Domain folders: analytics 100%,
  donor aggregates 96.6% stmts / **100% branch** (baseline 96.15/100;
  funcs up 66.7→71.4%), recipient aggregates 100%, recipient services
  96.2%, logistics 100%, trust aggregates 97.4% / services 100%, auth
  unchanged ~95%: **no domain coverage regression**, every area added
  this step is covered.
- `npm run build` (nest build) clean; `tsc --noEmit` shows only the
  pre-existing spec-only diagnostics pattern (jest globals come from
  the jest tsconfig, unchanged from Step 3).

## 10. Commits (local on main, in order)

| Hash | Title | Key files |
|---|---|---|
| `e4a1745` | fix(analytics): read the aliased totalKgDelivered column in getAggregateMetrics | impact-metric.repository.ts, happy-path e2e |
| `453834f` | feat(donor): FR-DM-03 listing expiry — expire() transition + expiry job | food-listing.aggregate(+spec), listing-expired.event, listing-expiry.job(+spec), repo port/impl, donor.module, listing-expiry.e2e-spec |
| `1757cd8` | feat(analytics): reflect delivery completion into impact metrics automatically | impact aggregate, delivered-listing-read port+adapter, delivery-impact.subscriber(+spec), analytics.module, happy-path e2e |
| `77b97b7` | fix(health): serve /api/health and point compose healthchecks at it | health.controller, app.module, docker-compose(.dev).yml, auth-rbac e2e |
| `0f4f663` | feat(donor): event the silent listing transitions (event-less-transition fix) | listing-{picked-up,distributed,cancelled}.event, food-listing aggregate+subscribers+specs |
| `f510ab5` | fix(domain): replace placeholder object-events with real event classes | verifier-created.event, verifier+impact aggregates, record-impact.command, specs |
| `63855c3` | fix(trust): resolve-dispute defers to DisputeResolutionService (rule mismatch) | resolve-dispute.command(+spec), dispute spec header |
| `3081b33` | feat(recipient): matching priority policy + waitlist-on-claim (FR-RM-03/04/05) | matching-priority.policy(+spec), listing-waitlist.aggregate(+spec), join-waitlist.command(+spec), get-matching-listings.query(+spec), waitlist ACL port/adapter, controller, module, matching-waitlist.e2e-spec, recipient aggregate(+spec) |
| `4ede7f1` | docs(step4): domain-gaps closure report, claim-aggregate decision, env knobs | this report, claim-listing.command header, backend/README, .env.example |
| `24e8251` | test(donor): pin expire() default-clock branch; refresh report evidence | food-listing.aggregate.spec, this report |
| `e6cab74` → head | docs(kernel): event-test-utils comments + unused-import cleanup | domain-event-test-utils, verifier/impact specs |

(Exact hashes: `git log --oneline add0609..HEAD`.)

## 11. Confirmation checklist

- Tree clean after final commit (only the pre-existing untracked root
  `package-lock.json` remains, untouched).
- No `.env`, `*.db`, `coverage/`, `dist/` staged (gitignore-verified;
  `.env.example` tracked with the new Step 4 knobs).
- No push performed; `origin/main` still at `add0609`.
- `a11y/wcag-2.2-aa-audit` branch untouched; no frontend changes;
  auth/RBAC (Step 3) unchanged; no UI work; Step 5/6 not started.
- Every Step 4 bullet: implemented+tested or scoped-out in writing
  above; the Claim decision is explicit in code and in this report.
