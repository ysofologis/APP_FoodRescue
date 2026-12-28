/**
 * Anti-corruption port (recipient context, Step 4): joining a waitlist
 * or fetching match suggestions needs the listing's availability state,
 * which is owned by the donor context. Recipient asks through this
 * read-only port instead of mutating foreign aggregates (same rule as
 * logistics' RunPartyReadPort).
 *
 * Implemented by recipient/infrastructure/acl/waitlist-target-read.adapter.ts
 * (registers the donor FoodListing entity read-only, following the
 * LogisticsModule/AnalyticsModule precedent so the module graph stays
 * acyclic).
 */
export interface WaitlistTargetListing {
  id: string;
  title: string;
  status: string;
  pickupWindowEnd: Date;
  category: string;
}

export abstract class WaitlistTargetReadPort {
  abstract findById(listingId: string): Promise<WaitlistTargetListing | null>;
  abstract findAvailable(): Promise<WaitlistTargetListing[]>;
}
