import 'reflect-metadata';

import { ListingExpiryJob } from './listing-expiry.job';
import { FoodListing } from '../../domain/aggregates/food-listing.aggregate';
import { FoodCategory } from '../../domain/value-objects/food-category.vo';
import { Condition } from '../../domain/value-objects/condition.vo';
import { StorageRequirement } from '../../domain/value-objects/storage-requirement.vo';
import { Quantity } from '../../domain/value-objects/quantity.vo';
import { ListingExpiringEvent } from '../../domain/events/listing-expiring.event';
import { ListingExpiredEvent } from '../../domain/events/listing-expired.event';
import { expectEvent } from '../../../shared/kernel/domain-event-test-utils';

/**
 * Unit tests for the FR-DM-03 expiry job (Step 4). The repository is an
 * in-memory stub and the clock is injected, so the full tick semantics —
 * notice window, expiry transition, persistence, event emission — are
 * proven without a database or wall-clock waits. The end-to-end job→DB
→event wiring is covered by test/e2e/listing-expiry.e2e-spec.ts.
 */

const HOUR = 3_600_000;

function listing(windowEnd: Date, donorId = 'donor-1'): FoodListing {
  const [l] = FoodListing.create(
    'Surplus',
    donorId,
    FoodCategory.BAKERY,
    new Quantity(5, 'kg'),
    Condition.FRESH,
    StorageRequirement.AMBIENT,
    new Date(windowEnd.getTime() - 3 * HOUR),
    windowEnd,
    'Depot',
  );
  return l;
}

function stubRepo(listings: FoodListing[], now: Date) {
  return {
    saved: [] as FoodListing[],
    published: [] as unknown[],
    async findExpired(at: Date) {
      return listings.filter((l) => l.isPastPickupWindow(at));
    },
    async findClosingWithin(at: Date, until: Date) {
      return listings.filter(
        (l) =>
          l.status === 'AVAILABLE' &&
          l.pickupWindowEnd >= at &&
          l.pickupWindowEnd <= until,
      );
    },
    async save(l: FoodListing) {
      this.saved.push(l);
    },
    _now: now,
  };
}

function job(
  listings: FoodListing[],
  now: Date,
): { job: ListingExpiryJob; repo: ReturnType<typeof stubRepo>; published: unknown[] } {
  const repo = stubRepo(listings, now);
  const published: unknown[] = [];
  const j = new ListingExpiryJob(repo as never, {
    publish: (e: unknown) => published.push(e),
  } as never);
  j.now = () => now;
  j.noticeHorizonMs = 1 * HOUR;
  return { job: j, repo, published };
}

describe('ListingExpiryJob (FR-DM-03, Step 4)', () => {
  // Clock anchored to the real wall clock so FoodListing.claim()'s
  // internal guard (wall clock vs window end) stays satisfiable.
  const now = new Date();

  it('expires AVAILABLE listings past the window: status, save, ListingExpiredEvent', async () => {
    const stale = listing(new Date(now.getTime() - 1 * HOUR));
    const fresh = listing(new Date(now.getTime() + 10 * HOUR));
    const { job: j, repo, published } = job([stale, fresh], now);

    const expired = await j.runOnce();

    expect(expired).toEqual([stale]);
    expect(stale.status).toBe('EXPIRED');
    expect(fresh.status).toBe('AVAILABLE');
    expect(repo.saved).toEqual([stale]);

    const ev = expectEvent(published[0], ListingExpiredEvent);
    expect(ev.listingId).toBe(stale.id);
    expect(ev.donorId).toBe('donor-1');
  });

  it('emits ListingExpiringEvent for windows closing inside the notice horizon', async () => {
    const soon = listing(new Date(now.getTime() + 30 * 60_000)); // 30min
    const far = listing(new Date(now.getTime() + 10 * HOUR));
    const { job: j, published } = job([soon, far], now);

    await j.runOnce();

    const notice = expectEvent(published[0], ListingExpiringEvent);
    expect(notice.listingId).toBe(soon.id);
    expect(notice.expiresAt).toEqual(soon.pickupWindowEnd);
    // far-future listing gets neither notice nor expiry
    expect(published).toHaveLength(1);
    expect(far.status).toBe('AVAILABLE');
  });

  it('notices a closing listing only once across ticks (dedupe)', async () => {
    const soon = listing(new Date(now.getTime() + 30 * 60_000));
    const { job: j, published } = job([soon], now);

    await j.runOnce();
    await j.runOnce();

    expect(published.filter((e) => e instanceof ListingExpiringEvent)).toHaveLength(1);
  });

  it('leaves claimed and already-expired listings alone', async () => {
    // claim() rejects past-window listings by design, so build the
    // CLAIMED fixture inside its window and freeze past it by moving
    // the tick clock forward instead.
    const later = new Date(now.getTime() + 10 * HOUR);
    const claimed = listing(later);
    claimed.claim('r-1');
    const already = listing(new Date(now.getTime() - 2 * HOUR));
    already.expire(new Date(now.getTime() - HOUR));

    const { job: j, repo } = job([claimed, already], later);
    j.now = () => later;
    const expired = await j.runOnce();

    expect(expired).toHaveLength(0);
    expect(repo.saved).toHaveLength(0);
    expect(claimed.status).toBe('CLAIMED');
    expect(already.status).toBe('EXPIRED');
  });

  it('does not start a timer when the job is disabled or stopped', () => {
    const { job: j } = job([], now);
    const prev = process.env.LISTING_EXPIRY_JOB;
    process.env.LISTING_EXPIRY_JOB = 'false';
    try {
      j.start();
      expect((j as unknown as { timer?: unknown }).timer).toBeUndefined();
    } finally {
      if (prev === undefined) delete process.env.LISTING_EXPIRY_JOB;
      else process.env.LISTING_EXPIRY_JOB = prev;
    }
    j.stop(); // idempotent
  });
});
