/**
 * Anti-corruption port for the logistics context: two-sided run
 * confirmation (FR-LT-04, BR-03) needs to know whether the acting
 * donor / recipient is actually a party of the run's listings. The
 * listing data lives in the donor context, so logistics asks through
 * this port instead of importing donor aggregates.
 *
 * Implemented by donor/infrastructure/acl/run-party-read.adapter.ts.
 */
export abstract class RunPartyReadPort {
  /** True when every listing belongs to the given donor. */
  abstract donorOwnsAllListings(
    listingIds: string[],
    donorId: string,
  ): Promise<boolean>;

  /** True when the recipient claimed at least one listing in the run. */
  abstract recipientClaimedAnyListing(
    listingIds: string[],
    recipientId: string,
  ): Promise<boolean>;
}
