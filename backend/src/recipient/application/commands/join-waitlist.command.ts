import { CommandHandler, ICommandHandler, EventBus } from '@nestjs/cqrs';
import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';

import { RecipientRepository } from '../../domain/repositories/recipient.repository';
import { ListingWaitlistRepository } from '../../domain/repositories/listing-waitlist.repository';
import { ListingWaitlistAggregate } from '../../domain/aggregates/listing-waitlist.aggregate';
import { MatchingPriorityPolicy } from '../../domain/services/matching-priority.policy';
import { WaitlistTargetReadPort } from '../ports/waitlist-target-read.port';

export class JoinWaitlistCommand {
  constructor(
    public readonly listingId: string,
    public readonly recipientId: string,
    /** Authenticated actor (Step 3 semantics): self-only for recipients. */
    public readonly requesterId?: string,
    public readonly requesterIsStaff?: boolean,
  ) {}
}

export interface WaitlistJoinResult {
  listingId: string;
  recipientId: string;
  priorityScore: number;
  position: number;
  queueLength: number;
}

/**
 * Step 4 (FR-RM-04, BR-02): waitlist-on-claim. A VERIFIED recipient that
 * arrives after the listing was claimed (one-claim-per-listing) joins an
 * ordered priority queue instead of getting a bare rejection:
 *
 *  - same verification gate as claiming (FR-RM-01/BR-02/BR-03): an
 *    unverified or unknown recipient cannot be matched/waitlisted;
 *  - same self-only rule as claiming (a recipient joins for itself;
 *    staff may act on record);
 *  - priority position from MatchingPriorityPolicy (FR-RM-05 inputs,
 *    distance neutralised — see report);
 *  - only CLAIMED listings are waitlistable (the queue is for the
 *    claimed food; AVAILABLE listings should be claimed directly, other
 *    statuses are terminal for recipients).
 */
@Injectable()
@CommandHandler(JoinWaitlistCommand)
export class JoinWaitlistCommandHandler
  implements ICommandHandler<JoinWaitlistCommand, WaitlistJoinResult>
{
  constructor(
    private readonly recipients: RecipientRepository,
    private readonly waitlists: ListingWaitlistRepository,
    private readonly targetListings: WaitlistTargetReadPort,
    private readonly events: EventBus,
    /**
     * Configurable policy (FR-RM-05). Default instance for the demo;
     * weights/ranks come from MATCHING_* env in the module wiring.
     */
    private readonly policy: MatchingPriorityPolicy = new MatchingPriorityPolicy(),
  ) {}

  async execute(command: JoinWaitlistCommand): Promise<WaitlistJoinResult> {
    if (
      command.requesterId &&
      !command.requesterIsStaff &&
      command.requesterId !== command.recipientId
    ) {
      throw new ForbiddenException(
        'A recipient may only join a waitlist for itself',
      );
    }

    const recipient = await this.recipients.findById(command.recipientId);
    if (!recipient) {
      throw new NotFoundException(`Recipient not found: ${command.recipientId}`);
    }
    // Unverified recipients cannot be matched — identical rule to claims.
    if (recipient.status !== 'VERIFIED') {
      throw new ForbiddenException(
        `Recipient must be verified before joining a waitlist (status: ${recipient.status})`,
      );
    }

    const listing = await this.targetListings.findById(command.listingId);
    if (!listing) {
      throw new NotFoundException(`Food listing not found: ${command.listingId}`);
    }
    if (listing.status !== 'CLAIMED') {
      throw new UnprocessableEntityException(
        `Only claimed listings have a waitlist (status: ${listing.status}); claim AVAILABLE listings directly`,
      );
    }

    const needLevel = this.needLevelOf(recipient.capacity);
    const priorityScore = this.policy.score({
      recipientId: recipient.id,
      orgType: recipient.orgType,
      reliabilityScore: Number(recipient.reliabilityScore) || 0,
      needLevel,
      // distanceKm unknown: addresses are free-text in the demo; the
      // policy neutralises the distance factor (see report).
    });

    const waitlist =
      (await this.waitlists.findByListingId(command.listingId)) ??
      ListingWaitlistAggregate.create(command.listingId)[0];

    if (waitlist.positionOf(command.recipientId)) {
      throw new ConflictException(
        'Recipient is already on the waitlist for this listing',
      );
    }

    const [, event] = waitlist.join(command.recipientId, priorityScore);
    await this.waitlists.save(waitlist);
    this.events.publish(event as object);

    return {
      listingId: command.listingId,
      recipientId: command.recipientId,
      priorityScore,
      position: waitlist.positionOf(command.recipientId)!,
      queueLength: waitlist.entries.length,
    };
  }

  private needLevelOf(capacity: Record<string, unknown> | undefined): number {
    const raw = capacity?.['needLevel'];
    const n = typeof raw === 'number' ? raw : Number(raw);
    if (!Number.isFinite(n) || n < 0 || n > 100) return 50;
    return n;
  }
}
