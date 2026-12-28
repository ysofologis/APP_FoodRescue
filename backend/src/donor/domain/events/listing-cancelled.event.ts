/**
 * Step 4 (FR-CC-01 handover trail): donor-side record that a listing was
 * cancelled before distribution completed.
 */
export class ListingCancelledEvent {
  constructor(
    public readonly listingId: string,
    public readonly cancelledAt: Date,
  ) {}
}
