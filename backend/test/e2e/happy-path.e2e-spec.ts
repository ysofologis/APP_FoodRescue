import 'reflect-metadata';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../../src/app.module';

/**
 * E2E — happy path over the real AppModule + /api prefix (Milestone 1,
 * Step 2). Mirrors the Step 1 browser smoke:
 *
 *   login (seeded ADMIN) → register donor → register recipient →
 *   create listing → claim → create distribution run → confirm pickup →
 *   confirm delivery → explicit POST /api/impact → GET /api/impact/public
 *
 * Self-contained: a unique temp SQLite file (never the repo's
 * food-rescue.db), test-only ADMIN_EMAIL/ADMIN_PASSWORD/JWT_SECRET set in
 * process.env before bootstrap (process env wins over backend/.env in
 * @nestjs/config), no fixed port (supertest binds the http server itself),
 * temp DB removed in afterAll. Secrets are random per run and never
 * printed.
 *
 * ── Step 4 exclusions (known defects, deliberately NOT asserted) ──────
 * 1. analytics impact-metric.repository.ts getAggregateMetrics() reads
 *    result.kgDelivered instead of the aliased totalKgDelivered, so the
 *    public totalKgDelivered always reports 0. We assert only
 *    totalMealsSaved / totalCo2Avoided here; DO NOT add a kg > 0
 *    assertion until Step 4 fixes the alias bug.
 * 2. There is no delivery → impact subscriber: public impact totals only
 *    change via the explicit POST /api/impact below, so the flow records
 *    impact manually. Once Step 4 wires DeliveryCompleted → impact, this
 *    explicit call should be dropped and totals asserted automatically.
 * 3. docker-compose healthchecks target /health which no controller
 *    serves — unrelated to this flow, out of scope here.
 *
 * The listing is expected to reach DISTRIBUTED via the committed
 * cross-context subscribers (pickup/delivery → donor context).
 */

const HOUR = 3_600_000;

describe('Happy path E2E (/api prefix)', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  let tempDir: string;
  let dbPath: string;
  let adminToken: string;

  const uuid = () => randomUUID();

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

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api'); // mirrors src/main.ts
    await app.init(); // runs Auth/Trust bootstrap (seed admin + verifier)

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

  it('rejects the unprefixed route (/auth/login → 404) proving the global /api prefix', async () => {
    await http
      .post('/auth/login')
      .send({ email: 'x@y.test', password: 'whatever-123' })
      .expect(404);
  });

  it('walks the full donor→recipient→logistics→impact journey', async () => {
    // 1. Register donor (201)
    const donorRes = await http
      .post('/api/donors')
      .send({
        name: 'E2E Supermarket',
        contactEmail: 'ops@e2e-super.example.test',
        businessLicense: 'E2E-LICENSE',
      })
      .expect(201);
    const donorId = donorRes.body.id as string;
    expect(donorRes.body.status).toBe('PENDING');

    // 2. Register recipient (201)
    const recipientRes = await http
      .post('/api/recipients')
      .send({
        name: 'E2E Shelter',
        orgType: 'SHELTER',
        contactEmail: 'hello@e2e-shelter.example.test',
      })
      .expect(201);
    const recipientId = recipientRes.body.id as string;

    // 3. Create listing (201) — window strictly in the future
    const listingRes = await http
      .post('/api/listings')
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

    // 4. Recipient claims the listing (200)
    const claimRes = await http
      .post(`/api/listings/${listingId}/claim`)
      .send({ listingId, recipientId })
      .expect(200);
    expect(claimRes.body.status).toBe('CLAIMED');
    expect(claimRes.body.claimedBy).toBe(recipientId);

    // 5. Create distribution run for the claimed listing (201)
    const runRes = await http
      .post('/api/distribution-runs')
      .send({
        name: 'E2E delivery run',
        driverId: uuid(),
        listingIds: [listingId],
        scheduledPickup: new Date(Date.now() + 2 * HOUR).toISOString(),
      })
      .expect(201);
    const runId = runRes.body.id as string;
    expect(runRes.body.status).toBe('SCHEDULED');

    // 6. Confirm pickup (200) — donor subscriber flips the listing
    const pickupRes = await http
      .post(`/api/distribution-runs/${runId}/confirm-pickup`)
      .send({})
      .expect(200);
    expect(pickupRes.body.status).toBe('IN_TRANSIT');

    // 7. Confirm delivery (200) — listing should become DISTRIBUTED
    const deliveryRes = await http
      .post(`/api/distribution-runs/${runId}/confirm-delivery`)
      .send({})
      .expect(200);
    expect(deliveryRes.body.status).toBe('DELIVERED');

    const listingAfter = await http
      .get(`/api/listings/${listingId}`)
      .expect(200);
    expect(listingAfter.body.status).toBe('DISTRIBUTED');

    // 8. Explicit impact recording (201). Step 4 exclusion #2: today
    //    nothing records impact automatically on delivery, so the test
    //    posts it as the demo flow does.
    await http
      .post('/api/impact')
      .send({
        donorId,
        recipientId,
        mealsSaved: 120,
        co2KgAvoided: 310.5,
        kgDelivered: 10,
      })
      .expect(201);

    // 9. Public dashboard reflects the meals saved (200).
    //    Step 4 exclusion #1: totalKgDelivered is NOT asserted — the
    //    repository alias bug keeps it at 0 until Step 4 fixes it.
    const publicRes = await http.get('/api/impact/public').expect(200);
    expect(publicRes.body.totalMealsSaved).toBeGreaterThan(0);
    expect(publicRes.body.totalMealsSaved).toBeGreaterThanOrEqual(120);
    expect(publicRes.body.totalCo2Avoided).toBeGreaterThanOrEqual(310.5);

    // 10. Recipient impact view via donor-context ACL read (200)
    const recipientImpact = await http
      .get(`/api/recipients/${recipientId}/impact`)
      .expect(200);
    expect(recipientImpact.body.recipientId).toBe(recipientId);
    expect(recipientImpact.body.totalMealsSaved).toBeGreaterThanOrEqual(120);
  });
});
