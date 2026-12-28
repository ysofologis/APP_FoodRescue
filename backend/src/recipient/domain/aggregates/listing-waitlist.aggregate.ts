import { Entity, PrimaryColumn, Column } from 'typeorm';
import { v4 as uuid } from 'uuid';
import { RecipientWaitlistedEvent } from '../events/recipient-waitlisted.event';

/**
 * Step 4 (FR-RM-04): waitlist aggregate owned by the recipient context.
 *
 * One row per listing being waitlisted on; entries are the ordered
 * queue of recipients waiting for that listing (a recipient may hold
 * at most one position per listing). Order is maintained by the domain:
 * priority score desc (MatchingPriorityPolicy, computed at join time by
 * the application layer), then join order (first-come-first-served) as
 * the tie-breaker — i.e. "priority scoring + FCFS with fairness" per
 * BR-02, frozen per join so the queue is stable without recomputation.
 *
 * Demo-scope limits (docs/STEP4-DOMAIN-GAPS-REPORT.md): promotion of the
 * head of the queue when a claim is released/cancelled is NOT wired (no
 * release path exists in the donor aggregate); the queue is an ordered,
 * durable record of intent, and next() exposes who would be served.
 */
@Entity('listing_waitlists')
export class ListingWaitlistAggregate {
  @PrimaryColumn({ type: 'varchar', length: 36 })
  id: string;

  @Column({ type: 'varchar', length: 36, unique: true })
  listingId: string;

  @Column({ type: 'simple-json', default: [] })
  entries: WaitlistEntry[];

  static create(listingId: string): [ListingWaitlistAggregate] {
    const w = new ListingWaitlistAggregate();
    w.id = uuid();
    w.listingId = listingId;
    w.entries = [];
    return [w];
  }

  /**
   * Insert a verified recipient at its priority position. Stable
   * ordering: score desc, then earlier joinedAt first (FCFS among equal
   * priority), then recipientId for full determinism.
   */
  join(
    recipientId: string,
    priorityScore: number,
    joinedAt: Date = new Date(),
  ): [ListingWaitlistAggregate, RecipientWaitlistedEvent] {
    if (!Number.isFinite(priorityScore) || priorityScore < 0) {
      throw new Error(`Invalid waitlist priority score: ${priorityScore}`);
    }
    if (this.entries.some((e) => e.recipientId === recipientId)) {
      throw new Error(
        `Recipient ${recipientId} is already on the waitlist for this listing`,
      );
    }

    const entry: WaitlistEntry = {
      recipientId,
      priorityScore,
      joinedAt: joinedAt.toISOString(),
    };
    this.entries.push(entry);
    this.entries.sort(
      (a, b) =>
        b.priorityScore - a.priorityScore ||
        a.joinedAt.localeCompare(b.joinedAt) ||
        (a.recipientId < b.recipientId ? -1 : a.recipientId > b.recipientId ? 1 : 0),
    );

    const position = this.entries.indexOf(entry) + 1;
    return [
      this,
      new RecipientWaitlistedEvent(
        this.listingId,
        recipientId,
        priorityScore,
        position,
      ),
    ];
  }

  remove(recipientId: string): void {
    const before = this.entries.length;
    this.entries = this.entries.filter((e) => e.recipientId !== recipientId);
    if (this.entries.length === before) {
      throw new Error(
        `Recipient ${recipientId} is not on the waitlist for this listing`,
      );
    }
  }

  /** Recipient currently at the head of the queue, if any. */
  next(): WaitlistEntry | undefined {
    return this.entries[0];
  }

  positionOf(recipientId: string): number | undefined {
    const idx = this.entries.findIndex((e) => e.recipientId === recipientId);
    return idx === -1 ? undefined : idx + 1;
  }
}

export interface WaitlistEntry {
  recipientId: string;
  priorityScore: number;
  /** ISO timestamp — insertion instant used as the FCFS tie-breaker. */
  joinedAt: string;
}
