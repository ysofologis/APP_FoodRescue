import 'reflect-metadata';

import { FoodListing } from './food-listing.aggregate';
import { FoodListingCreatedEvent } from '../events/food-listing-created.event';
import { FoodListingClaimedEvent } from '../events/food-listing-claimed.event';
import { ListingExpiringEvent } from '../events/listing-expiring.event';
import { FoodCategory } from '../value-objects/food-category.vo';
import { Condition } from '../value-objects/condition.vo';
import { StorageRequirement } from '../value-objects/storage-requirement.vo';
import { Quantity } from '../value-objects/quantity.vo';
import { expectEvent } from '../../../shared/kernel/domain-event-test-utils';

/**
 * Unit tests for the FoodListing aggregate (donor context).
 *
 * Invariants covered (USER-TASK FR-DM-02/FR-DM-03, BR-02):
 *  - create() initialises AVAILABLE status, expiresAt = pickupWindowEnd,
 *    and returns the FoodListingCreatedEvent.
 *  - claim() only from AVAILABLE, only before the pickup window ends,
 *    records claimant/time and returns FoodListingClaimedEvent.
 *  - A second claim is rejected (one-claim-per-listing, FR-RM-04).
 *  - confirmPickup() requires CLAIMED; completeDistribution() requires
 *    PICKED_UP; cancel() is rejected once DISTRIBUTED.
 *
 * Step 4 note: no code path ever sets status EXPIRED and
 * ListingExpiringEvent is never emitted (FR-DM-03 gap). Tests assert the
 * behaviour that exists today — the expired-window rejection inside
 * claim() — without weakening or redesigning the aggregate.
 */

const HOUR = 3_600_000;
const hoursFromNow = (h: number): Date => new Date(Date.now() + h * HOUR);
const donorId = 'donor-1';
const recipientId = 'recipient-1';

function createListing(
  overrides: { start?: Date; end?: Date } = {},
): [FoodListing, FoodListingCreatedEvent] {
  const start = overrides.start ?? hoursFromNow(1);
  const end = overrides.end ?? hoursFromNow(4);
  return FoodListing.create(
    'Assorted bakery surplus',
    donorId,
    FoodCategory.BAKERY,
    new Quantity(12, 'kg'),
    Condition.FRESH,
    StorageRequirement.AMBIENT,
    start,
    end,
    '12 Stadiou St, Athens',
    'Day-old bread, sealed bags',
    'gluten',
    'https://example.test/bread.jpg',
  );
}

describe('FoodListing (aggregate, donor context)', () => {
  describe('create()', () => {
    it('initialises a fresh AVAILABLE listing with all metadata', () => {
      const start = hoursFromNow(1);
      const end = hoursFromNow(4);
      const [listing] = createListing({ start, end });

      expect(listing.id).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
      );
      expect(listing.title).toBe('Assorted bakery surplus');
      expect(listing.donorId).toBe(donorId);
      expect(listing.category).toBe(FoodCategory.BAKERY);
      expect(listing.quantity).toBeInstanceOf(Quantity);
      expect(listing.condition).toBe(Condition.FRESH);
      expect(listing.storageRequirement).toBe(StorageRequirement.AMBIENT);
      expect(listing.description).toBe('Day-old bread, sealed bags');
      expect(listing.allergens).toBe('gluten');
      expect(listing.photoUrl).toBe('https://example.test/bread.jpg');
      expect(listing.pickupLocation).toBe('12 Stadiou St, Athens');
      expect(listing.pickupWindowStart).toEqual(start);
      expect(listing.pickupWindowEnd).toEqual(end);
      expect(listing.status).toBe('AVAILABLE');
      expect(listing.claimedAt).toBeUndefined();
      expect(listing.claimedBy).toBeUndefined();
    });

    it('ties expiry to the end of the pickup window (FR-DM-03 intent)', () => {
      const end = hoursFromNow(6);
      const [listing] = createListing({ end });
      expect(listing.expiresAt).toEqual(end);
    });

    it('returns a FoodListingCreatedEvent carrying listing identity and payload', () => {
      const [listing, event] = createListing();

      expectEvent(event, FoodListingCreatedEvent);
      expect(event.listingId).toBe(listing.id);
      expect(event.title).toBe(listing.title);
      expect(event.donorId).toBe(donorId);
      expect(event.category).toBe(FoodCategory.BAKERY);
      expect(event.quantity.value).toBe(12);
      expect(event.quantity.unit).toBe('kg');
    });
  });

  describe('claim()', () => {
    it('transitions AVAILABLE -> CLAIMED and returns FoodListingClaimedEvent', () => {
      const [listing] = createListing();
      const before = Date.now();

      const [returned, event] = listing.claim(recipientId);

      expect(returned).toBe(listing);
      expect(listing.status).toBe('CLAIMED');
      expect(listing.claimedBy).toBe(recipientId);
      expect(listing.claimedAt).toBeInstanceOf(Date);
      expect(listing.claimedAt!.getTime()).toBeGreaterThanOrEqual(before);

      expectEvent(event, FoodListingClaimedEvent);
      expect(event.listingId).toBe(listing.id);
      expect(event.recipientId).toBe(recipientId);
      expect(event.claimedAt).toEqual(listing.claimedAt);
    });

    it('rejects a second claim — one claim per listing (FR-RM-04)', () => {
      const [listing] = createListing();
      listing.claim(recipientId);

      expect(() => listing.claim('recipient-2')).toThrow(
        'Cannot claim listing in status: CLAIMED',
      );
      // first claimant unchanged
      expect(listing.claimedBy).toBe(recipientId);
    });

    it('rejects claims while not AVAILABLE after cancellation', () => {
      const [listing] = createListing();
      listing.cancel();

      expect(() => listing.claim(recipientId)).toThrow(
        'Cannot claim listing in status: CANCELLED',
      );
    });

    it('rejects claims once the pickup window has ended', () => {
      // Window fully in the past (aggregate factory does not validate the
      // window itself; DonorValidationService does — covered in its spec).
      const [listing] = createListing({
        start: hoursFromNow(-5),
        end: hoursFromNow(-1),
      });

      expect(() => listing.claim(recipientId)).toThrow(
        'Pickup window has expired',
      );
      expect(listing.status).toBe('AVAILABLE');
    });
  });

  describe('confirmPickup()', () => {
    it('requires CLAIMED status', () => {
      const [listing] = createListing();
      expect(() => listing.confirmPickup()).toThrow(
        'Listing must be claimed before pickup confirmation',
      );
    });

    it('transitions CLAIMED -> PICKED_UP without emitting an event', () => {
      const [listing] = createListing();
      listing.claim(recipientId);

      const result = listing.confirmPickup();

      expect(result).toBeUndefined(); // void — no event on this transition today
      expect(listing.status).toBe('PICKED_UP');
    });

    it('cannot be repeated after PICKED_UP', () => {
      const [listing] = createListing();
      listing.claim(recipientId);
      listing.confirmPickup();

      expect(() => listing.confirmPickup()).toThrow(
        'Listing must be claimed before pickup confirmation',
      );
    });
  });

  describe('completeDistribution()', () => {
    it('requires PICKED_UP status', () => {
      const [listing] = createListing();
      expect(() => listing.completeDistribution()).toThrow(
        'Listing must be picked up before distribution completion',
      );
      listing.claim(recipientId);
      expect(() => listing.completeDistribution()).toThrow(
        'Listing must be picked up before distribution completion',
      );
    });

    it('transitions PICKED_UP -> DISTRIBUTED', () => {
      const [listing] = createListing();
      listing.claim(recipientId);
      listing.confirmPickup();

      listing.completeDistribution();

      expect(listing.status).toBe('DISTRIBUTED');
    });
  });

  describe('cancel()', () => {
    it('is allowed before distribution completes', () => {
      for (const step of [0, 1, 2] as const) {
        const [listing] = createListing();
        if (step >= 1) listing.claim(recipientId);
        if (step >= 2) listing.confirmPickup();

        listing.cancel();

        expect(listing.status).toBe('CANCELLED');
      }
    });

    it('is rejected once DISTRIBUTED', () => {
      const [listing] = createListing();
      listing.claim(recipientId);
      listing.confirmPickup();
      listing.completeDistribution();

      expect(() => listing.cancel()).toThrow(
        'Cannot cancel a completed distribution',
      );
      expect(listing.status).toBe('DISTRIBUTED');
    });
  });

  it('documents the FR-DM-03 gap: ListingExpiringEvent exists but nothing emits it or sets EXPIRED (Step 4)', () => {
    // The event class is constructible (shape pinned below) yet no code
    // path in src/ creates it and FoodListing has no expire() method;
    // expiry today is only the claim-time window guard above.
    const event = new ListingExpiringEvent('listing-9', 'Vanishing surplus', hoursFromNow(1));
    expect(event.listingId).toBe('listing-9');
    expect(event.title).toBe('Vanishing surplus');
    expect(event.expiresAt).toBeInstanceOf(Date);
    expect((FoodListing as unknown as Record<string, unknown>)['expire']).toBeUndefined();
  });

  it('walks the full happy lifecycle AVAILABLE -> CLAIMED -> PICKED_UP -> DISTRIBUTED', () => {
    const [listing] = createListing();
    const events: unknown[] = [];

    const [, claimEvent] = listing.claim(recipientId);
    events.push(claimEvent);
    listing.confirmPickup();
    listing.completeDistribution();

    expect(events).toHaveLength(1);
    expectEvent(events[0], FoodListingClaimedEvent);
    expect(listing.status).toBe('DISTRIBUTED');
  });
});
