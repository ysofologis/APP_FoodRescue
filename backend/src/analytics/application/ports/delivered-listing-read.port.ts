/**
 * Anti-corruption port (analytics context, Step 4): when logistics
 * reports a run delivered, the impact reflection needs the kg actually
 * delivered per listing plus the donor/recipient parties. Listing data
 * is owned by the donor context, so analytics asks through this port
 * instead of importing FoodListing aggregates into application code.
 *
 * Implemented by analytics/infrastructure/acl/delivered-listing-read.adapter.ts
 * (the logistics module registers foreign entity reads the same way —
 * see LogisticsRunPartyReadAdapter precedent — keeping the module graph
 * acyclic: donor → analytics imports stay untouched).
 */
export interface DeliveredListingInfo {
  listingId: string;
  donorId: string;
  /** Recipient that claimed the listing (receipt party). */
  recipientId?: string;
  /** Quantity value as recorded by the donor. */
  quantityValue: number;
  /** Quantity unit; only 'kg' contributes to kg-derived impact. */
  quantityUnit: string;
}

export abstract class DeliveredListingReadPort {
  abstract findByIds(listingIds: string[]): Promise<DeliveredListingInfo[]>;
}
