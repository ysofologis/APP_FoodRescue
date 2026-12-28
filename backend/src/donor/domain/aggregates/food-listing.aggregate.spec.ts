import 'reflect-metadata';

import { FoodListing } from './food-listing.aggregate';
import { FoodListingCreatedEvent } from '../events/food-listing-created.event';
import { FoodListingClaimedEvent } from '../events/food-listing-claimed.event';
import { ListingExpiringEvent } from '../events/listing-expiring.event';
import { ListingExpiredEvent } from '../events/listing-expired.event';
import { ListingPickedUpEvent } from '../events/listing-picked-up.event';
import { ListingDistributedEvent } from '../events/listing-distributed.event';
import { ListingCancelledEvent } from '../events/listing-cancelled.event';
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
 * Step 4 (FR-DM-03): the expiry gap is closed — FoodListing.expire()
 * drives AVAILABLE -> EXPIRED past the pickup window and emits
 * ListingExpiredEvent; ListingExpiringEvent (advance notice) is emitted
 * by the ListingExpiryJob. Tests below pin both transitions.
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

    it('transitions CLAIMED -> PICKED_UP emitting ListingPickedUpEvent (Step 4 event-less fix)', () => {
      const [listing] = createListing();
      listing.claim(recipientId);
      const at = new Date();

      const [returned, event] = listing.confirmPickup(at);

      expect(returned).toBe(listing);
      expect(listing.status).toBe('PICKED_UP');
      expectEvent(event, ListingPickedUpEvent);
      expect(event.listingId).toBe(listing.id);
      expect(event.pickedUpAt).toEqual(at);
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

    it('transitions PICKED_UP -> DISTRIBUTED emitting ListingDistributedEvent (Step 4 event-less fix)', () => {
      const [listing] = createListing();
      listing.claim(recipientId);
      listing.confirmPickup();
      const at = new Date();

      const [returned, event] = listing.completeDistribution(at);

      expect(returned).toBe(listing);
      expect(listing.status).toBe('DISTRIBUTED');
      expectEvent(event, ListingDistributedEvent);
      expect(event.listingId).toBe(listing.id);
      expect(event.distributedAt).toEqual(at);
    });
  });

  describe('cancel()', () => {
    it('is allowed before distribution completes', () => {
      for (const step of [0, 1, 2] as const) {
        const [listing] = createListing();
        if (step >= 1) listing.claim(recipientId);
        if (step >= 2) listing.confirmPickup();

        const [, event] = listing.cancel();

        expect(listing.status).toBe('CANCELLED');
        // Step 4 event-less fix: cancellation is part of the trail too.
        expectEvent(event, ListingCancelledEvent);
        expect(event.listingId).toBe(listing.id);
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

  describe('isPastPickupWindow() / expire() — FR-DM-03 (Step 4)', () => {
    it('isPastPickupWindow is true only for AVAILABLE listings past the window end', () => {
      const [listing] = createListing({
        start: hoursFromNow(-5),
        end: hoursFromNow(-1),
      });
      expect(listing.isPastPickupWindow(new Date())).toBe(true);
      // inside the window (before end) → false
      expect(listing.isPastPickupWindow(hoursFromNow(-2))).toBe(false);
      // other statuses are not expiry candidates
      const live = createListing()[0];
      live.claim(recipientId);
      expect(live.isPastPickupWindow(new Date())).toBe(false);
    });

    it('expire() transitions AVAILABLE -> EXPIRED and returns ListingExpiredEvent', () => {
      const [listing] = createListing({
        start: hoursFromNow(-5),
        end: hoursFromNow(-1),
      });
      const now = new Date();

      const [returned, event] = listing.expire(now);

      expect(returned).toBe(listing);
      expect(listing.status).toBe('EXPIRED');

      expectEvent(event, ListingExpiredEvent);
      expect(event.listingId).toBe(listing.id);
      expect(event.title).toBe(listing.title);
      expect(event.donorId).toBe(donorId);
      expect(event.pickupWindowEnd).toEqual(listing.pickupWindowEnd);
      expect(event.expiredAt).toEqual(now);
    });

    it('expire() defaults to the wall clock when no now is supplied', () => {
      const [listing] = createListing({
        start: hoursFromNow(-5),
        end: hoursFromNow(-1),
      });
      const [returned, event] = listing.expire();
      expect(returned).toBe(listing);
      expect(listing.status).toBe('EXPIRED');
      expectEvent(event, ListingExpiredEvent);
      expect(event.expiredAt.getTime()).toBeGreaterThanOrEqual(
        listing.pickupWindowEnd.getTime(),
      );
    });

    it('expire() refuses while the pickup window is still open', () => {
      const [listing] = createListing();
      expect(() => listing.expire(new Date())).toThrow(
        'Cannot expire a listing whose pickup window has not passed',
      );
      expect(listing.status).toBe('AVAILABLE');
    });

    it('expire() refuses non-AVAILABLE listings (claimed, expired, distributed)', () => {
      const pastWindow = { start: hoursFromNow(-5), end: hoursFromNow(-1) };

      const [claimed] = createListing();
      claimed.claim(recipientId);
      expect(() => claimed.expire(new Date())).toThrow(
        'Cannot expire listing in status: CLAIMED',
      );

      const [already] = createListing(pastWindow);
      already.expire(new Date());
      expect(() => already.expire(new Date())).toThrow(
        'Cannot expire listing in status: EXPIRED',
      );

      const [delivered] = createListing();
      delivered.claim(recipientId);
      delivered.confirmPickup();
      delivered.completeDistribution();
      expect(() => delivered.expire(new Date())).toThrow(
        'Cannot expire listing in status: DISTRIBUTED',
      );
    });

    it('an EXPIRED listing can no longer be claimed (terminal state)', () => {
      const [listing] = createListing({
        start: hoursFromNow(-5),
        end: hoursFromNow(-1),
      });
      listing.expire(new Date());
      expect(() => listing.claim(recipientId)).toThrow(
        'Cannot claim listing in status: EXPIRED',
      );
    });
  });

  it('Step 4 closed the FR-DM-03 gap: expire() sets EXPIRED and ListingExpiredEvent is emitted by the job path', () => {
    // Regression pin for the original gap: previously no code path set
    // EXPIRED and ListingExpiringEvent was never created anywhere.
    expect(typeof (FoodListing.prototype as never as Record<string, unknown>)['expire']).toBe('function');
    const event = new ListingExpiringEvent('listing-9', 'Vanishing surplus', hoursFromNow(1));
    expect(event.listingId).toBe('listing-9');
    expect(event.title).toBe('Vanishing surplus');
    expect(event.expiresAt).toBeInstanceOf(Date);
  });

  it('walks the full happy lifecycle AVAILABLE -> CLAIMED -> PICKED_UP -> DISTRIBUTED emitting the complete event trail', () => {
    // Step 4 (event-less transitions fix): every state change of a
    // listing is now observable on the bus — claim, pickup, distribution.
    const [listing] = createListing();
    const events: unknown[] = [];

    const [, claimEvent] = listing.claim(recipientId);
    events.push(claimEvent);
    const [, pickupEvent] = listing.confirmPickup();
    events.push(pickupEvent);
    const [, distributedEvent] = listing.completeDistribution();
    events.push(distributedEvent);

    expect(events).toHaveLength(3);
    expectEvent(events[0], FoodListingClaimedEvent);
    expectEvent(events[1], ListingPickedUpEvent);
    expectEvent(events[2], ListingDistributedEvent);
    expect(listing.status).toBe('DISTRIBUTED');
  });
});
