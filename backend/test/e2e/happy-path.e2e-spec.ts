import 'reflect-metadata';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { SYSTEM_DEMO_DRIVER_ID } from '../../src/shared/config/system-ids';

/**
 * E2E — happy path over the real AppModule + /api prefix (Milestone 1,
 * Steps 2 + 3). Step 3 makes every write endpoint role-guarded, so this
 * journey now logs in with LEGITIMATE tokens end to end:
 *
 *   login (seeded ADMIN) → login (seeded DRIVER) →
 *   register donor (+account) → login donor →
 *   register recipient (+account) → login recipient →
 *   ADMIN verifies the recipient (FR-RM-01 precondition) →
 *   DONOR creates listing → VERIFIED RECIPIENT claims →
 *   DRIVER creates run → DRIVER confirms pickup →
 *   RECIPIENT confirms delivery → ADMIN records impact →
 *   GET /api/impact/public (unauthenticated, FR-IA-01)
 *
 * Self-contained: a unique temp SQLite file (never the repo's
 * food-rescue.db), test-only ADMIN/DRIVER credentials and a random
 * JWT_SECRET in process.env before bootstrap, no fixed port, temp DB
 * removed in afterAll. Secrets are random per run and never printed.
 *
 * ── Step 4 defect status ─────────────────────────────────────────────
 * 1. FIXED: getAggregateMetrics() read result.kgDelivered instead of the
 *    aliased totalKgDelivered, so GET /api/impact/public always reported
 *    totalKgDelivered: 0. The alias bug is fixed; the kg total is now
 *    asserted below.
 * 2. FIXED: DeliveryCompleted → impact is reflected automatically by
 *    the analytics DeliveryImpactSubscriber (kg-derived meals/CO₂ per
 *    delivered listing). The explicit POST /api/impact below remains to
 *    prove the backfill endpoint still works, and totals assert both.
 * 3. /health is now served by a minimal HealthController and the compose
 *    healthchecks target it (separate Step 4 commit; not exercised here).
 *
 * The listing is expected to reach DISTRIBUTED via the committed
 * cross-context subscribers (pickup/delivery → donor context).
 */

const HOUR = 3_600_000;

async function login(
  http: ReturnType<typeof request>,
  email: string,
  password: string,
): Promise<string> {
  const res = await http
    .post('/api/auth/login')
    .send({ email, password })
    .expect(200);
  return res.body.accessToken as string;
}

describe('Happy path E2E (/api prefix, Step 3 roles)', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  let tempDir: string;
  let dbPath: string;
  let adminToken: string;
  let driverToken: string;
  let donorToken: string;
  let recipientToken: string;

  const uuid = () => randomUUID();
  const donorPassword = `donor-${randomBytes(9).toString('hex')}`;
  const recipientPassword = `recip-${randomBytes(9).toString('hex')}`;

  beforeAll(async () => {
    tempDir = mkdtempSync(join(tmpdir(), 'frn-e2e-'));
    dbPath = join(tempDir, 'e2e.sqlite');

    // Test-only environment; process.env takes precedence over backend/.env.
    process.env.DB_PATH = dbPath;
    process.env.DB_SYNCHRONIZE = 'true';
    process.env.DB_LOGGING = 'false';
    process.env.JWT_SECRET = randomBytes(32).toString('hex');
    process.env.ADMIN_EMAIL = 'e2e-admin@foodrescue.test';
    process.env.ADMIN_PASSWORD = `e2e-${randomBytes(9).toString('hex')}`;
    process.env.DRIVER_EMAIL = 'e2e-driver@foodrescue.test';
    process.env.DRIVER_PASSWORD = `drv-${randomBytes(9).toString('hex')}`;

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api'); // mirrors src/main.ts
    await app.init(); // runs Auth/Trust bootstrap (seed admin + driver + verifier)

    http = request(app.getHttpServer());
  });

  afterAll(async () => {
    if (app) await app.close();
    // better-sqlite3 may leave -wal/-shm siblings; wipe the whole temp dir.
    if (tempDir) rmSync(tempDir, { recursive: true, force: true });
  });

  it('seeds the admin account and logs in (200, token issued)', async () => {
    const res = await http
      .post('/api/auth/login')
      .send({ email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD })
      .expect(200);

    expect(res.body.accessToken).toEqual(expect.any(String));
    expect(res.body.role).toBe('ADMIN');
    expect(res.body.linkedId).toEqual(expect.any(String));
    adminToken = res.body.accessToken;
  });

  it('seeds the demo driver account and logs in (200)', async () => {
    driverToken = await login(
      http,
      process.env.DRIVER_EMAIL!,
      process.env.DRIVER_PASSWORD!,
    );
  });

  it('rejects the unprefixed route (/auth/login → 404) proving the global /api prefix', async () => {
    await http
      .post('/auth/login')
      .send({ email: 'x@y.test', password: 'whatever-123' })
      .expect(404);
  });

  it('walks the full donor→recipient→logistics→impact journey with legitimate roles', async () => {
    // 1. Register donor (201) — provisions its auth account (Step 3)
    const donorRes = await http
      .post('/api/donors')
      .send({
        name: 'E2E Supermarket',
        contactEmail: 'ops@e2e-super.example.test',
        password: donorPassword,
        businessLicense: 'E2E-LICENSE',
      })
      .expect(201);
    const donorId = donorRes.body.id as string;
    expect(donorRes.body.status).toBe('PENDING');

    // 1b. Login as the new donor
    donorToken = await login(http, 'ops@e2e-super.example.test', donorPassword);

    // 2. Register recipient (201) + login
    const recipientRes = await http
      .post('/api/recipients')
      .send({
        name: 'E2E Shelter',
        orgType: 'SHELTER',
        contactEmail: 'hello@e2e-shelter.example.test',
        password: recipientPassword,
      })
      .expect(201);
    const recipientId = recipientRes.body.id as string;
    recipientToken = await login(
      http,
      'hello@e2e-shelter.example.test',
      recipientPassword,
    );

    // 3. Create listing as the DONOR (201) — window strictly in the future
    const listingRes = await http
      .post('/api/listings')
      .set('Authorization', `Bearer ${donorToken}`)
      .send({
        title: 'E2E bakery surplus',
        donorId,
        category: 'BAKERY',
        quantityValue: 10,
        quantityUnit: 'kg',
        condition: 'FRESH',
        storageRequirement: 'AMBIENT',
        pickupWindowStart: new Date(Date.now() + HOUR).toISOString(),
        pickupWindowEnd: new Date(Date.now() + 4 * HOUR).toISOString(),
        pickupLocation: 'Athens test depot',
      })
      .expect(201);
    const listingId = listingRes.body.id as string;
    expect(listingRes.body.status).toBe('AVAILABLE');

    // 3b. UNVERIFIED recipient may NOT claim yet (BR-02/BR-03)
    await http
      .post(`/api/listings/${listingId}/claim`)
      .set('Authorization', `Bearer ${recipientToken}`)
      .send({ listingId, recipientId })
      .expect(403);

    // 3c. ADMIN verifies the recipient; the trust event flips it VERIFIED
    await http
      .post('/api/verifications')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        organizationId: recipientId,
        organizationType: 'RECIPIENT',
        notes: 'e2e reference check ok',
      })
      .expect(200);

    // 4. VERIFIED recipient claims the listing (200)
    const claimRes = await http
      .post(`/api/listings/${listingId}/claim`)
      .set('Authorization', `Bearer ${recipientToken}`)
      .send({ listingId, recipientId })
      .expect(200);
    expect(claimRes.body.status).toBe('CLAIMED');
    expect(claimRes.body.claimedBy).toBe(recipientId);

    // 5. DRIVER creates a distribution run for the claimed listing (201)
    const runRes = await http
      .post('/api/distribution-runs')
      .set('Authorization', `Bearer ${driverToken}`)
      .send({
        name: 'E2E delivery run',
        driverId: SYSTEM_DEMO_DRIVER_ID,
        listingIds: [listingId],
        scheduledPickup: new Date(Date.now() + 2 * HOUR).toISOString(),
      })
      .expect(201);
    const runId = runRes.body.id as string;
    expect(runRes.body.status).toBe('SCHEDULED');

    // 6. Pickup (200) — assigned DRIVER confirms the donor-side handover
    const pickupRes = await http
      .post(`/api/distribution-runs/${runId}/confirm-pickup`)
      .set('Authorization', `Bearer ${driverToken}`)
      .send({})
      .expect(200);
    expect(pickupRes.body.status).toBe('IN_TRANSIT');

    // 6b. The DONOR may not confirm delivery — that is the receipt side
    await http
      .post(`/api/distribution-runs/${runId}/confirm-delivery`)
      .set('Authorization', `Bearer ${donorToken}`)
      .send({})
      .expect(403);

    // 7. RECIPIENT (claiming party) confirms delivery (200)
    const deliveryRes = await http
      .post(`/api/distribution-runs/${runId}/confirm-delivery`)
      .set('Authorization', `Bearer ${recipientToken}`)
      .send({})
      .expect(200);
    expect(deliveryRes.body.status).toBe('DELIVERED');

    const listingAfter = await http
      .get(`/api/listings/${listingId}`)
      .set('Authorization', `Bearer ${donorToken}`)
      .expect(200);
    expect(listingAfter.body.status).toBe('DISTRIBUTED');

    // 8b. Step 4 (BR-05): before the explicit backfill, the delivery
    //     event alone must already have recorded a kg-derived metric
    //     for the 10 kg listing. derived = round(10 / 0.45) = 22 meals,
    //     co2 = 10 * 2.5 = 25 kg, kg = 10.
    const derivedMeals = Math.round(10 / 0.45);
    const derivedCo2 = 10 * 2.5;

    // 8. Explicit impact recording (201) by ADMIN (backfill tool).
    await http
      .post('/api/impact')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        donorId,
        recipientId,
        mealsSaved: 120,
        co2KgAvoided: 310.5,
        kgDelivered: 10,
      })
      .expect(201);

    // 9. Public dashboard reflects the totals (200) WITHOUT a token
    //    (FR-IA-01). Step 4 regression pin: totalKgDelivered is no
    //    longer stuck at 0 despite 10 kg recorded (SUM alias bug).
    const publicRes = await http.get('/api/impact/public').expect(200);
    expect(publicRes.body.totalMealsSaved).toBeGreaterThan(0);
    expect(publicRes.body.totalMealsSaved).toBeGreaterThanOrEqual(
      120 + derivedMeals,
    );
    expect(publicRes.body.totalCo2Avoided).toBeGreaterThanOrEqual(
      310.5 + derivedCo2,
    );
    // explicit 10 kg + automatic 10 kg (delivery→impact reflection)
    expect(publicRes.body.totalKgDelivered).toBeGreaterThanOrEqual(20);

    // 10. Recipient impact view with the recipient's own token (200)
    const recipientImpact = await http
      .get(`/api/recipients/${recipientId}/impact`)
      .set('Authorization', `Bearer ${recipientToken}`)
      .expect(200);
    expect(recipientImpact.body.recipientId).toBe(recipientId);
    expect(recipientImpact.body.totalMealsSaved).toBeGreaterThanOrEqual(120);
  });
});
