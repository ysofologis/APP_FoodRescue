import 'reflect-metadata';

import { ListingWaitlistAggregate } from './listing-waitlist.aggregate';
import { RecipientWaitlistedEvent } from '../events/recipient-waitlisted.event';
import { expectEvent } from '../../../shared/kernel/domain-event-test-utils';

/**
 * Unit tests for the FR-RM-04 waitlist aggregate (Step 4, recipient
 * context). Invariants pinned:
 *  - join() inserts at the priority position (score desc), FCFS
 *    (joinedAt) as the tie-breaker, recipientId as the final tie-break;
 *  - one position per recipient per listing (duplicates rejected);
 *  - position is 1-based and next() exposes the queue head;
 *  - join() emits RecipientWaitlistedEvent with the computed position;
 *  - remove() keeps ordering intact and rejects unknown recipients;
 *  - invalid scores are rejected.
 */

const listingId = 'listing-1';

function waitlist(): ListingWaitlistAggregate {
  return ListingWaitlistAggregate.create(listingId)[0];
}

describe('ListingWaitlistAggregate (FR-RM-04, Step 4)', () => {
  describe('join() ordering invariants', () => {
    it('inserts ahead of lower-priority entries regardless of arrival order', () => {
      const w = waitlist();
      const t0 = new Date('2026-01-15T10:00:00Z');

      w.join('r-late-low', 40, new Date(t0.getTime() + 1000));
      const [, event] = w.join('r-late-high', 90, new Date(t0.getTime() + 2000));
      w.join('r-first-mid', 60, t0);

      expect(w.entries.map((e) => e.recipientId)).toEqual([
        'r-late-high',
        'r-first-mid',
        'r-late-low',
      ]);
      expect(w.positionOf('r-late-high')).toBe(1);
      expect(w.next()?.recipientId).toBe('r-late-high');

      const ev = expectEvent(event, RecipientWaitlistedEvent);
      expect(ev.listingId).toBe(listingId);
      expect(ev.recipientId).toBe('r-late-high');
      expect(ev.priorityScore).toBe(90);
      expect(ev.position).toBe(1);
    });

    it('breaks equal-priority ties first-come-first-served', () => {
      const w = waitlist();
      const t0 = new Date('2026-01-15T10:00:00Z');

      w.join('r-first', 50, t0);
      w.join('r-second', 50, new Date(t0.getTime() + 1000));
      w.join('r-third', 50, new Date(t0.getTime() + 2000));

      expect(w.entries.map((e) => e.recipientId)).toEqual([
        'r-first',
        'r-second',
        'r-third',
      ]);
      // a later arrival with the same score can never overtake FCFS
      w.join('r-late-equal', 50, new Date(t0.getTime() + 3000));
      expect(w.entries.map((e) => e.recipientId)).toEqual([
        'r-first',
        'r-second',
        'r-third',
        'r-late-equal',
      ]);
    });

    it('is fully deterministic on identical timestamps via recipientId', () => {
      const w = waitlist();
      const t0 = new Date('2026-01-15T10:00:00Z');
      w.join('r-z', 50, t0);
      w.join('r-a', 50, t0);
      expect(w.entries.map((e) => e.recipientId)).toEqual(['r-a', 'r-z']);
    });

    it('rejects a duplicate recipient and invalid scores', () => {
      const w = waitlist();
      w.join('r-1', 70);
      expect(() => w.join('r-1', 80)).toThrow(
        'Recipient r-1 is already on the waitlist for this listing',
      );
      expect(() => w.join('r-2', NaN)).toThrow(
        'Invalid waitlist priority score',
      );
      expect(() => w.join('r-3', -1)).toThrow(
        'Invalid waitlist priority score',
      );
      expect(w.entries).toHaveLength(1);
    });
  });

  describe('remove() / next()', () => {
    it('removes an entry and re-derives the head', () => {
      const w = waitlist();
      w.join('r-top', 90);
      w.join('r-second', 60);

      w.remove('r-top');

      expect(w.next()?.recipientId).toBe('r-second');
      expect(w.positionOf('r-top')).toBeUndefined();
      expect(() => w.remove('r-ghost')).toThrow(
        'Recipient r-ghost is not on the waitlist for this listing',
      );
    });

    it('an empty queue has no head', () => {
      expect(waitlist().next()).toBeUndefined();
    });
  });
});
