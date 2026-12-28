import 'reflect-metadata';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { SYSTEM_DEMO_DRIVER_ID } from '../../src/shared/config/system-ids';

/**
 * E2E — Step 4 matching & priority (FR-RM-03 reduced scope, FR-RM-04
 * waitlist-on-claim, BR-02/BR-03).
 *
 * Over the real /api surface with legitimate Step 3 roles:
 *  - an UNVERIFIED recipient cannot waitlist or get matches (403/[]);
 *  - a verified recipient joins a CLAIMED listing's waitlist and takes
 *    the priority position computed by MatchingPriorityPolicy (a shelter
 *    arriving second still lands ahead of a plain org);
 *  - duplicate joins 409; joins on AVAILABLE listings 422 (claim instead);
 *  - GET matches returns AVAILABLE listings sorted with category affinity.
 */

const HOUR = 3_600_000;
const PW = 'match-pass-123';

describe('Matching & waitlist E2E (Step 4)', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  let tempDir: string;
  let adminToken: string;
  let donorToken: string;
  let donorId: string;

  const login = async (email: string, password: string) =>
    (
      await http
        .post('/api/auth/login')
        .send({ email, password })
        .expect(200)
    ).body.accessToken as string;

  const bearer = (t: string) => ({ Authorization: `Bearer ${t}` });

  const registerRecipient = async (
    name: string,
    orgType: string,
    email: string,
    preferred?: string[],
  ) => {
    const res = await http
      .post('/api/recipients')
      .send({ name, orgType, contactEmail: email, password: PW, preferredCategories: preferred })
      .expect(201);
    return { id: res.body.id as string, token: await login(email, PW) };
  };

  const createListing = async (title: string, category: string) => {
    const res = await http
      .post('/api/listings')
      .set(bearer(donorToken))
      .send({
        title,
        donorId,
        category,
        quantityValue: 8,
        quantityUnit: 'kg',
        condition: 'FRESH',
        storageRequirement: 'AMBIENT',
        pickupWindowStart: new Date(Date.now() + HOUR).toISOString(),
        pickupWindowEnd: new Date(Date.now() + 4 * HOUR).toISOString(),
        pickupLocation: 'Matching depot',
      })
      .expect(201);
    return res.body.id as string;
  };

  beforeAll(async () => {
    tempDir = mkdtempSync(join(tmpdir(), 'frn-match-'));
    process.env.DB_PATH = join(tempDir, 'matching.sqlite');
    process.env.DB_SYNCHRONIZE = 'true';
    process.env.DB_LOGGING = 'false';
    process.env.JWT_SECRET = randomBytes(32).toString('hex');
    process.env.ADMIN_EMAIL = 'match-admin@foodrescue.test';
    process.env.ADMIN_PASSWORD = `a-${randomBytes(9).toString('hex')}`;
    process.env.DRIVER_EMAIL = 'match-driver@foodrescue.test';
    process.env.DRIVER_PASSWORD = `d-${randomBytes(9).toString('hex')}`;
    process.env.LISTING_EXPIRY_JOB = 'false';

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
    http = request(app.getHttpServer());

    adminToken = await login(
      process.env.ADMIN_EMAIL!,
      process.env.ADMIN_PASSWORD!,
    );
    const donorRes = await http
      .post('/api/donors')
      .send({
        name: 'Matching Grocer',
        contactEmail: 'grocer@matching.test',
        password: PW,
      })
      .expect(201);
    donorId = donorRes.body.id;
    donorToken = await login('grocer@matching.test', PW);
    // touch the seeded driver constant so route setup mirrors happy path
    void SYSTEM_DEMO_DRIVER_ID;
  });

  afterAll(async () => {
    if (app) await app.close();
    if (tempDir) rmSync(tempDir, { recursive: true, force: true });
  });

  it('unverified recipient cannot join a waitlist (403) nor get matches (empty list)', async () => {
    const claimed = await createListing('Match target', 'BAKERY');
    const pending = await registerRecipient(
      'Pending Shelter',
      'SHELTER',
      'pending@matching.test',
    );

    await http
      .post(`/api/recipients/${pending.id}/waitlist`)
      .set(bearer(pending.token))
      .send({ listingId: claimed })
      .expect(403);

    // claim it first so the listing is CLAIMED (staff claim for test setup)
    await http
      .post('/api/verifications')
      .set(bearer(adminToken))
      .send({ organizationId: pending.id, organizationType: 'RECIPIENT' })
      .expect(200);
    // re-register a second PENDING recipient for the negative checks
    const still = await registerRecipient(
      'Still Pending NGO',
      'OTHER',
      'still@matching.test',
    );
    await http
      .post(`/api/recipients/${still.id}/waitlist`)
      .set(bearer(still.token))
      .send({ listingId: claimed })
      .expect(403);
    const matches = await http
      .get(`/api/recipients/${still.id}/matches`)
      .set(bearer(still.token))
      .expect(200);
    expect(matches.body).toEqual([]);
  });

  it('verified recipients queue by priority: shelter arriving second takes position 1', async () => {
    const listingId = await createListing('Priority loaf', 'BAKERY');

    const other = await registerRecipient('Other NGO', 'OTHER', 'other@matching.test');
    const shelter = await registerRecipient('Priority Shelter', 'SHELTER', 'p-shelter@matching.test');
    for (const r of [other, shelter]) {
      await http
        .post('/api/verifications')
        .set(bearer(adminToken))
        .send({ organizationId: r.id, organizationType: 'RECIPIENT' })
        .expect(200);
    }

    // claim with the first recipient
    await http
      .post(`/api/listings/${listingId}/claim`)
      .set(bearer(other.token))
      .send({ listingId, recipientId: other.id })
      .expect(200);

    // OTHER joins first → position 1
    const first = await http
      .post(`/api/recipients/${other.id}/waitlist`)
      .set(bearer(other.token))
      .send({ listingId })
      .expect(201);
    expect(first.body.position).toBe(1);

    // SHELTER joins second → higher priority inserts at position 1
    const second = await http
      .post(`/api/recipients/${shelter.id}/waitlist`)
      .set(bearer(shelter.token))
      .send({ listingId })
      .expect(201);
    expect(second.body.position).toBe(1);
    expect(second.body.priorityScore).toBeGreaterThan(first.body.priorityScore);
    expect(second.body.queueLength).toBe(2);
  });

  it('duplicate waitlist join → 409; join on an AVAILABLE listing → 422', async () => {
    const claimed = await createListing('Once only', 'BAKERY');
    const available = await createListing('Claim me instead', 'BAKERY');
    const r = await registerRecipient('Once Shelter', 'SHELTER', 'once@matching.test');
    await http
      .post('/api/verifications')
      .set(bearer(adminToken))
      .send({ organizationId: r.id, organizationType: 'RECIPIENT' })
      .expect(200);
    await http
      .post(`/api/listings/${claimed}/claim`)
      .set(bearer(r.token))
      .send({ listingId: claimed, recipientId: r.id })
      .expect(200);

    await http
      .post(`/api/recipients/${r.id}/waitlist`)
      .set(bearer(r.token))
      .send({ listingId: claimed })
      .expect(201);
    await http
      .post(`/api/recipients/${r.id}/waitlist`)
      .set(bearer(r.token))
      .send({ listingId: claimed })
      .expect(409);
    await http
      .post(`/api/recipients/${r.id}/waitlist`)
      .set(bearer(r.token))
      .send({ listingId: available })
      .expect(422);
  });

  it('verified recipient gets AVAILABLE listings as sorted suggestions with category affinity', async () => {
    const r = await registerRecipient(
      'Matched Shelter',
      'SHELTER',
      'matched@matching.test',
      ['BAKERY'],
    );
    await http
      .post('/api/verifications')
      .set(bearer(adminToken))
      .send({ organizationId: r.id, organizationType: 'RECIPIENT' })
      .expect(200);

    // one AVAILABLE BAKERY and one AVAILABLE PRODUCE listing
    const bakery = await createListing('Suggestion bread', 'BAKERY');
    const produce = await createListing('Suggestion veggies', 'VEGETABLES');

    const res = await http
      .get(`/api/recipients/${r.id}/matches`)
      .set(bearer(r.token))
      .expect(200);

    const rows = res.body as Array<{
      listingId: string;
      categoryMatch: boolean;
      score: number;
    }>;
    const ids = rows.map((r) => r.listingId);
    expect(ids).toContain(bakery);
    expect(ids).toContain(produce);
    const bakeryRow = rows.find((r) => r.listingId === bakery)!;
    const produceRow = rows.find((r) => r.listingId === produce)!;
    expect(bakeryRow.categoryMatch).toBe(true);
    expect(produceRow.categoryMatch).toBe(false);
    // +10 category-affinity bonus puts the preferred BAKERY listing
    // strictly ahead of the equally-windowed PRODUCE one.
    expect(bakeryRow.score).toBeGreaterThan(produceRow.score);
    expect(ids.indexOf(bakery)).toBeLessThan(ids.indexOf(produce));
  });

  it('waitlist requires auth (401) and rejects other-role tokens (403)', async () => {
    const r = await registerRecipient('Authless Shelter', 'SHELTER', 'authless@matching.test');
    await http
      .post(`/api/recipients/${r.id}/waitlist`)
      .send({ listingId: '00000000-0000-4000-8000-000000000000' })
      .expect(401);
    await http
      .post(`/api/recipients/${r.id}/waitlist`)
      .set(bearer(donorToken))
      .send({ listingId: '00000000-0000-4000-8000-000000000000' })
      .expect(403);
  });
});
