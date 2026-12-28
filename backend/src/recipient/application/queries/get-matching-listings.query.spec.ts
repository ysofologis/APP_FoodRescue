import 'reflect-metadata';

import { NotFoundException } from '@nestjs/common';

import {
  GetMatchingListingsQuery,
  GetMatchingListingsQueryHandler,
} from './get-matching-listings.query';
import { RecipientAggregate } from '../../domain/aggregates/recipient.aggregate';
import { MatchingPriorityPolicy } from '../../domain/services/matching-priority.policy';
import { WaitlistTargetListing, WaitlistTargetReadPort } from '../ports/waitlist-target-read.port';

/**
 * Use-case tests for FR-RM-03 priority-sorted suggestions (Step 4
 * reduced scope, documented). Pins the trust gate (unverified gets
 * nothing — matching is a verified-organization privilege, BR-02),
 * category-affinity ordering, and the bounded score.
 */

const avail = (
  id: string,
  category: string,
  endsInMin: number,
  title = 'Food',
): WaitlistTargetListing => ({
  id,
  title,
  status: 'AVAILABLE',
  pickupWindowEnd: new Date(Date.now() + endsInMin * 60_000),
  category,
});

function build(
  recipient: RecipientAggregate | null,
  listings: WaitlistTargetListing[],
) {
  const port: WaitlistTargetReadPort = {
    async findById() {
      return null;
    },
    async findAvailable() {
      return listings;
    },
  };
  const h = new GetMatchingListingsQueryHandler(
    { async findById() { return recipient; } } as never,
    port,
    new MatchingPriorityPolicy(),
  );
  return h;
}

function verified(orgType: string, preferred: string[] = []) {
  const [r] = RecipientAggregate.create('Org', orgType, 'o@o.test');
  r.status = 'VERIFIED';
  r.preferredCategories = preferred;
  return r;
}

describe('GetMatchingListingsQueryHandler (FR-RM-03, Step 4)', () => {
  it('unknown recipient → 404', async () => {
    const h = build(null, []);
    await expect(h.execute(new GetMatchingListingsQuery('ghost'))).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('unverified recipient gets NO suggestions (verified-only matching, BR-02/BR-03)', async () => {
    const [pending] = RecipientAggregate.create('Org', 'SHELTER', 'o@o.test');
    const h = build(pending, [avail('l-1', 'BAKERY', 60)]);
    const result = await h.execute(new GetMatchingListingsQuery(pending.id));
    expect(result).toEqual([]);
  });

  it('verified recipient receives every AVAILABLE listing scored and sorted', async () => {
    const r = verified('SHELTER', ['BAKERY']);
    const h = build(r, [
      avail('l-low', 'VEGETABLES', 60, 'Veggies'),
      avail('l-hit', 'BAKERY', 120, 'Bread'),
    ]);

    const result = await h.execute(new GetMatchingListingsQuery(r.id));

    expect(result.map((s) => s.listingId)).toEqual(['l-hit', 'l-low']);
    expect(result[0].categoryMatch).toBe(true);
    expect(result[1].categoryMatch).toBe(false);
    // category affinity bonus = +10 over the org-level base score
    expect(result[0].score).toBe(result[1].score + 10);
    for (const s of result) {
      expect(s.score).toBeGreaterThanOrEqual(0);
      expect(s.score).toBeLessThanOrEqual(100);
    }
  });

  it('no preferred categories → every listing matches (affinity is a bonus, not a filter)', async () => {
    const r = verified('COMMUNITY_KITCHEN');
    const h = build(r, [avail('l-1', 'DAIRY', 60)]);
    const result = await h.execute(new GetMatchingListingsQuery(r.id));
    expect(result).toHaveLength(1);
    expect(result[0].categoryMatch).toBe(true);
  });
});
