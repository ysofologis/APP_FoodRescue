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

The response contains `accessToken`, `role`, and `linkedId`. Send the token on protected requests with `Authorization: Bearer <token>`. Tokens are signed with `JWT_SECRET` and expire after 24 hours.

`JwtAuthGuard` validates the token and `RolesGuard` enforces `@Roles(...)` metadata. `ADMIN` is always allowed through role checks. The verification and blacklist endpoints currently require a `VERIFIER` or `ADMIN` account.

On first startup, the auth context seeds an administrator account and the trust context seeds the matching platform verifier. Override the development credentials with `ADMIN_EMAIL` and `ADMIN_PASSWORD`; always replace `JWT_SECRET` outside local development.

```env
PORT=3000
DB_PATH=./food-rescue.db
DB_SYNCHRONIZE=true
DB_LOGGING=false
JWT_SECRET=replace-with-a-long-random-secret
ADMIN_EMAIL=admin@foodrescue.local
ADMIN_PASSWORD=replace-with-a-strong-password
```

Current limitations: donor and recipient registration does not yet create auth accounts, there is no refresh-token flow, and only the trust verification write endpoints are protected. See the root `README.md` for the complete authentication flow and frontend behavior.

## Key Domain Events

- `VerificationCompleted` — A trust decision verifies or suspends a donor or recipient and writes an audit entry
- `PickupConfirmed` — A logistics run moves claimed listings to `PICKED_UP`
- `DeliveryCompleted` — A logistics run moves delivered listings to `DISTRIBUTED`
- `DonorCreated` / `FoodListingCreated` / `FoodListingClaimed` — Informational donor and listing lifecycle events
- `DistributionRunCreated` / `ImpactRecorded` — Informational logistics and analytics events
