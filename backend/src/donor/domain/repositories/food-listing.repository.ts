import { FoodListing } from '../aggregates/food-listing.aggregate';

/**
 * Domain port (donor context): persistence for food listings.
 *
 * Step 4 (FR-DM-03) adds the expiry-job reads: `findExpired` returns
 * AVAILABLE listings whose pickup window has fully closed, and
 * `findClosingWithin` returns AVAILABLE listings whose window ends
 * before `until` (advance notice candidates for ListingExpiring).
 */
export abstract class FoodListingRepository {
  abstract save(listing: FoodListing): Promise<void>;
  abstract findById(id: string): Promise<FoodListing | null>;
  abstract findByDonorId(donorId: string): Promise<FoodListing[]>;
  abstract findAvailable(): Promise<FoodListing[]>;
  abstract findByStatus(status: string): Promise<FoodListing[]>;
  abstract findExpired(now: Date): Promise<FoodListing[]>;
  abstract findClosingWithin(
    now: Date,
    until: Date,
  ): Promise<FoodListing[]>;
}
