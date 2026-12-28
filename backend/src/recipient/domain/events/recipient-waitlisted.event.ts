/**
 * Step 4 (FR-RM-04): a verified recipient took a position on a
 * listing's waitlist. Position reflects the priority policy at join
 * time; later joins may insert ahead (documented, score-frozen order).
 */
export class RecipientWaitlistedEvent {
  constructor(
    public readonly listingId: string,
    public readonly recipientId: string,
    public readonly priorityScore: number,
    public readonly position: number,
  ) {}
}
