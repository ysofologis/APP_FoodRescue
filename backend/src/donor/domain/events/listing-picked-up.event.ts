/**
 * Step 4 (FR-CC-01 handover trail): donor-side record that a claimed
 * listing was physically handed over. Mirrors the logistics
 * PickupConfirmedEvent at listing granularity so audit consumers can
 * follow one listing end to end (claimed → picked-up → distributed).
 */
export class ListingPickedUpEvent {
  constructor(
    public readonly listingId: string,
    public readonly pickedUpAt: Date,
  ) {}
}
