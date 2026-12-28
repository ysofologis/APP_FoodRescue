# Food Rescue Backend — NestJS DDD

NestJS backend for the Community Food Rescue & Redistribution Network.

## Architecture

- **Bounded Contexts**: donor, recipient, logistics, trust, analytics, auth
- **Pattern**: Hexagonal / Ports & Adapters
- **Database**: SQLite (File Mode) for dev, swappable for production
- **Events**: NestJS CQRS `EventBus` with `@EventsHandler` subscribers
- **Testing**: Jest + Supertest

## Project Structure

```
src/
├── donor/              # Bounded Context: Donor Management
│   ├── domain/
│   │   ├── aggregates/     # Rich domain models
│   │   ├── value-objects/  # Immutable value types
│   │   ├── events/         # Domain events
│   │   ├── repositories/   # Repository interfaces
│   │   └── services/       # Domain services
│   ├── application/
│   │   ├── commands/       # Command handlers (CQRS)
│   │   ├── queries/        # Query handlers (CQRS)
│   │   └── dto/            # Data transfer objects
│   └── infrastructure/
│       ├── repositories/   # DB implementations
│       └── event-publishers/
├── recipient/          # Bounded Context: Recipient & Matching
├── logistics/          # Bounded Context: Logistics & Transport
├── trust/              # Bounded Context: Trust & Verification
├── analytics/          # Bounded Context: Impact Analytics
├── auth/               # JWT authentication, roles, and guards
└── shared/             # Shared kernel, API contracts, config
```

## Getting Started

```bash
cd backend
npm install
npm run start:dev
```

## API Prefix

`src/main.ts` calls `app.setGlobalPrefix('api')`, so every HTTP route is served under `/api` (e.g. `POST /api/auth/login`, `GET /api/impact/public`). The frontend services call `/api/...` directly; `frontend/proxy.conf.json` forwards `/api` to the backend unchanged and the production nginx proxy (`frontend/Dockerfile`) passes it through, so no path rewrite is configured anywhere. Keep the prefix if you add controllers — do not hard-code `api/` inside `@Controller(...)` paths.

## Authentication

The API uses JWT bearer tokens. Auth accounts contain a bcrypt password hash, a role (`DONOR`, `RECIPIENT`, `VERIFIER`, or `ADMIN`), and a `linkedId` identifying the donor, recipient, or verifier record associated with the account.

Log in with `POST /api/auth/login`:

```bash
curl -sS http://localhost:3000/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"admin@foodrescue.local","password":"admin-pass-123"}'
```

The response contains `accessToken`, `role`, and `linkedId`. Send the token on protected requests with `Authorization: Bearer <token>`. Tokens are signed with `JWT_SECRET` and expire after `JWT_EXPIRES_IN` (default 24h).

`JwtAuthGuard` validates the token (and that the backing account is still active), `RolesGuard` enforces `@Roles(...)` metadata, and `ADMIN` is always allowed through role checks. Since Step 3 **every write endpoint is guarded**: donor listing creation (DONOR, own donor id), claiming (RECIPIENT, verified + self — also enforced in the use-case), distribution runs (DRIVER/ADMIN create/assign/cancel; pickup DONOR/DRIVER-side, delivery RECIPIENT/DRIVER-side, party-checked in the use-cases), verifications/blacklist/disputes (VERIFIER/ADMIN), impact recording (VERIFIER/ADMIN). `GET /api/impact/public` stays unauthenticated (FR-IA-01).

On first startup, the auth context seeds an administrator account, a demo `DRIVER` account (`DRIVER_EMAIL`/`DRIVER_PASSWORD`, disable with `SEED_DEMO_DRIVER=false`), and the trust context seeds the matching platform verifier. Override the development credentials with `ADMIN_EMAIL` and `ADMIN_PASSWORD`. `JWT_SECRET` must come from the environment: the app refuses to boot without it outside `NODE_ENV=test`; `JWT_EXPIRES_IN` (default `24h`) tunes token lifetime. There are no refresh tokens and no password-change endpoint (demo scope, stated in the root README).

```env
PORT=3000
DB_PATH=./food-rescue.db
DB_SYNCHRONIZE=true
DB_LOGGING=false
JWT_SECRET=replace-with-a-long-random-secret
ADMIN_EMAIL=admin@foodrescue.local
ADMIN_PASSWORD=replace-with-a-strong-password
```

Registration provisioning: `POST /api/donors` and `POST /api/recipients` now take a required `password` and provision the linked auth account inside the same use-case (decision: transactional, not event-driven — see the root README). Remaining limitations: no refresh tokens / password change, and no public driver signup (drivers are seeded; FR-LT-01 deferred).

## Testing

```bash
cd backend
npm test          # unit tests — domain aggregates/VOs + Step-3 application-layer specs (claim use-case, provisioner, run confirmations; Nest stubs via jest moduleNameMapper so CI's Node 20 can run them)
npm run test:e2e  # Supertest E2E over the real AppModule + /api prefix: role-legit happy path + auth/RBAC matrix (Node >= 24.9 required, see note)
npm run test:cov  # coverage report (domain folders are the spec target, §7.1)
```

- Unit specs live next to the code under `src/**/domain/*.spec.ts` and assert invariants plus emitted domain events via `src/shared/kernel/domain-event-test-utils.ts` (the aggregates return `[aggregate, event]` tuples, so no EventBus mocking is needed).
- The E2E script runs jest with `--experimental-vm-modules` because NestJS 12 packages ship as ESM while the source compiles to CommonJS (that suite needs Node ≥ 24.9 for jest's require(esm) support; unit tests and `npm test` run on the Node 20 baseline used by Docker and CI).
- The E2E suite (`test/e2e/`) is self-contained: it points `DB_PATH` at a unique temp SQLite file under the OS temp dir, sets test-only `JWT_SECRET`/`ADMIN_EMAIL`/`ADMIN_PASSWORD`, boots the app without a fixed port (supertest binds the server), and deletes the temp database in `afterAll`. It never touches `backend/food-rescue.db`.
- Step 4 (2026-12-28): the previously pinned defects are FIXED — `getAggregateMetrics` now reads the aliased `totalKgDelivered` column (public kg totals are real), and a `DeliveryImpactSubscriber` reflects `DeliveryCompleted` into analytics automatically (kg-derived meals/CO₂ per delivered listing; `POST /api/impact` remains as the admin backfill tool). The happy-path E2E now asserts `totalKgDelivered > 0` and the automatic reflection. Compose healthchecks target `/api/health`, served by a minimal `HealthController`. See `docs/STEP4-DOMAIN-GAPS-REPORT.md`.

## Key Domain Events

- `VerificationCompleted` — A trust decision verifies or suspends a donor or recipient and writes an audit entry
- `PickupConfirmed` — A logistics run moves claimed listings to `PICKED_UP`
- `DeliveryCompleted` — A logistics run moves delivered listings to `DISTRIBUTED`
- `DonorCreated` / `FoodListingCreated` / `FoodListingClaimed` — Informational donor and listing lifecycle events
- `ListingExpiring` / `ListingExpired` — FR-DM-03 expiry job (Step 4): advance notice + AVAILABLE → `EXPIRED` transition
- `ListingPickedUp` / `ListingDistributed` / `ListingCancelled` — per-listing handover-trail events (Step 4 event-less-transition fix)
- `RecipientWaitlisted` — FR-RM-04 priority queue join (Step 4, recipient context)
- `DistributionRunCreated` / `ImpactRecorded` — Informational logistics and analytics events
