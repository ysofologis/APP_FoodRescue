import 'reflect-metadata';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { EventBus } from '@nestjs/cqrs';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { ListingExpiryJob } from '../../src/donor/application/services/listing-expiry.job';
import { ListingExpiringEvent } from '../../src/donor/domain/events/listing-expiring.event';
import { ListingExpiredEvent } from '../../src/donor/domain/events/listing-expired.event';

/**
 * E2E — FR-DM-03 listing expiry (Step 4).
 *
 * Proves the expiry JOB drives the real state change end to end:
 * a listing created AVAILABLE through the API becomes EXPIRED in the
 * database after one job pass, visible again through the API, with
 * ListingExpiredEvent emitted. Also proves the advance-notice
 * ListingExpiringEvent fires for windows closing inside the horizon.
 *
 * The wall-clock timer is disabled (LISTING_EXPIRY_JOB=false) and the
 * job's clock is injected instead, so the test never sleeps; runOnce()
 * is the exact same code path the timer calls.
 */

const HOUR = 3_600_000;
const PW = 'expiry-pass-123';

describe('Listing expiry E2E (FR-DM-03, Step 4)', () => {
  let app: INestApplication;
  let http: ReturnType<typeof request>;
  let tempDir: string;
  let donorToken: string;
  let donorId: string;
  let job: ListingExpiryJob;
  let published: unknown[];

  beforeAll(async () => {
    tempDir = mkdtempSync(join(tmpdir(), 'frn-exp-'));
    process.env.DB_PATH = join(tempDir, 'expiry.sqlite');
    process.env.DB_SYNCHRONIZE = 'true';
    process.env.DB_LOGGING = 'false';
    process.env.JWT_SECRET = randomBytes(32).toString('hex');
    process.env.ADMIN_EMAIL = 'exp-admin@foodrescue.test';
    process.env.ADMIN_PASSWORD = `a-${randomBytes(9).toString('hex')}`;
    process.env.LISTING_EXPIRY_JOB = 'false'; // manual ticks only

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
    http = request(app.getHttpServer());

    // record every event published through the in-process bus
    const bus = app.get(EventBus);
    published = [];
    const original = bus.publish.bind(bus);
    bus.publish = ((event: unknown, ...rest: unknown[]) => {
      published.push(event);
      return original(event as never, ...(rest as never[]));
    }) as typeof bus.publish;

    // admin login (seeded) → verify not needed for donor registration
    await http
      .post('/api/auth/login')
      .send({ email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD })
      .expect(200);

    const donorRes = await http
      .post('/api/donors')
      .send({
        name: 'Expiry Grocer',
        contactEmail: 'grocer@expiry.test',
        password: PW,
      })
      .expect(201);
    donorId = donorRes.body.id;
    donorToken = (
      await http
        .post('/api/auth/login')
        .send({ email: 'grocer@expiry.test', password: PW })
        .expect(200)
    ).body.accessToken;

    job = app.get(ListingExpiryJob);
  });

  afterAll(async () => {
    if (app) await app.close();
    if (tempDir) rmSync(tempDir, { recursive: true, force: true });
  });

  const createListing = async (title: string, startInMs: number, endInMs: number) => {
    const res = await http
      .post('/api/listings')
      .set('Authorization', `Bearer ${donorToken}`)
      .send({
        title,
        donorId,
        category: 'BAKERY',
        quantityValue: 5,
        quantityUnit: 'kg',
        condition: 'FRESH',
        storageRequirement: 'AMBIENT',
        pickupWindowStart: new Date(Date.now() + startInMs).toISOString(),
        pickupWindowEnd: new Date(Date.now() + endInMs).toISOString(),
        pickupLocation: 'Expiry depot',
      })
      .expect(201);
    expect(res.body.status).toBe('AVAILABLE');
    return res.body.id as string;
  };

  it('job.runOnce() drives AVAILABLE -> EXPIRED for a past-window listing, persisted and visible via the API', async () => {
    const listingId = await createListing('Closing today', 10 * 60_000, 20 * 60_000);

    // Inject a clock 25 minutes ahead — the window is now fully elapsed.
    const originalNow = job.now;
    job.now = () => new Date(Date.now() + 25 * 60_000);
    job.noticeHorizonMs = 1 * HOUR;
    try {
      const expired = await job.runOnce();
      expect(expired.map((l) => l.id)).toContain(listingId);
    } finally {
      job.now = originalNow;
    }

    // State change visible through the public listing read (donor token).
    const after = await http
      .get(`/api/listings/${listingId}`)
      .set('Authorization', `Bearer ${donorToken}`)
      .expect(200);
    expect(after.body.status).toBe('EXPIRED');

    // ListingExpiredEvent was emitted on the bus with matching payload.
    const ev = published.find(
      (e) => e instanceof ListingExpiredEvent && e.listingId === listingId,
    );
    expect(ev).toBeInstanceOf(ListingExpiredEvent);
  });

  it('emits ListingExpiringEvent (advance notice) for a listing closing within the horizon', async () => {
    const listingId = await createListing('Closing soon', 5 * 60_000, 30 * 60_000);

    await job.runOnce(); // real clock; window ends in 30 min < horizon

    const notice = published.find(
      (e) => e instanceof ListingExpiringEvent && e.listingId === listingId,
    );
    expect(notice).toBeInstanceOf(ListingExpiringEvent);

    // still claimable — notice must NOT change state
    const res = await http
      .get(`/api/listings/${listingId}`)
      .set('Authorization', `Bearer ${donorToken}`)
      .expect(200);
    expect(res.body.status).toBe('AVAILABLE');
  });

  it('an EXPIRED listing can no longer be claimed even by a verified recipient', async () => {
    const listingId = await createListing('Expiring immediately', 10 * 60_000, 15 * 60_000);

    // register + verify a recipient, then expire the listing out from
    // under it before the claim attempt
    const recipientRes = await http
      .post('/api/recipients')
      .send({
        name: 'Expiry Shelter',
        orgType: 'SHELTER',
        contactEmail: 'shelter@expiry.test',
        password: PW,
      })
      .expect(201);
    const recipientId = recipientRes.body.id;
    const recipientToken = (
      await http
        .post('/api/auth/login')
        .send({ email: 'shelter@expiry.test', password: PW })
        .expect(200)
    ).body.accessToken;
    const adminToken = (
      await http
        .post('/api/auth/login')
        .send({ email: process.env.ADMIN_EMAIL, password: process.env.ADMIN_PASSWORD })
        .expect(200)
    ).body.accessToken;
    await http
      .post('/api/verifications')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ organizationId: recipientId, organizationType: 'RECIPIENT' })
      .expect(200);

    const originalNow = job.now;
    job.now = () => new Date(Date.now() + 20 * 60_000);
    try {
      await job.runOnce();
    } finally {
      job.now = originalNow;
    }

    // Domain invariant (claim() status guard) surfaces as 422 via the
    // DomainErrorFilter — the listing is EXPIRED, not AVAILABLE.
    const claimRes = await http
      .post(`/api/listings/${listingId}/claim`)
      .set('Authorization', `Bearer ${recipientToken}`)
      .send({ listingId, recipientId });
    expect([422, 400, 409]).toContain(claimRes.status);
    expect(JSON.stringify(claimRes.body) + claimRes.text).toMatch(/EXPIRED|expired/i);
  });
});
