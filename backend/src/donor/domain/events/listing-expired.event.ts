/**
 * FR-DM-03 (Step 4): terminal event emitted when the expiry job moves an
 * unclaimed listing past its pickup window to EXPIRED. The advance
 * notice counterpart is ListingExpiringEvent (fired while the window is
 * still open).
 */
export class ListingExpiredEvent {
  constructor(
    public readonly listingId: string,
    public readonly title: string,
    public readonly donorId: string,
    public readonly pickupWindowEnd: Date,
    public readonly expiredAt: Date,
  ) {}
}
