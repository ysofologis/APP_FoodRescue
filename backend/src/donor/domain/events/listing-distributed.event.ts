/**
 * Step 4 (FR-CC-01 handover trail): donor-side record that a picked-up
 * listing completed distribution (delivery receipt confirmed by the
 * logistics context).
 */
export class ListingDistributedEvent {
  constructor(
    public readonly listingId: string,
    public readonly distributedAt: Date,
  ) {}
}
