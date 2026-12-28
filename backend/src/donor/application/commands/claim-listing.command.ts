import { CommandHandler, ICommandHandler, EventBus } from '@nestjs/cqrs';
import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { FoodListing } from '../../domain/aggregates/food-listing.aggregate';
import { FoodListingRepository } from '../../domain/repositories/food-listing.repository';
import { RecipientLookupPort } from '../ports/recipient-lookup.port';

export class ClaimListingCommand {
  constructor(
    public readonly listingId: string,
    public readonly recipientId: string,
    /**
     * Authenticated actor's linked recipient id (or the admin/verifier
     * acting on record). When provided (Step 3), the handler enforces
     * that a plain recipient may only claim for itself.
     */
    public readonly requesterId?: string,
    public readonly requesterIsStaff?: boolean,
  ) {}
}

/**
 * Claim aggregate DECISION (Milestone 1 Step 4): claim-on-listing is
 * KEPT deliberately. USER-TASK §6 names Claim as a core aggregate and
 * §7 fidelity would prefer a recipient-owned Claim with an ACL, but in
 * this codebase the claim is the donor aggregate's own state machine
 * transition (AVAILABLE -> CLAIMED) whose invariant — one claim per
 * listing, window still open — only FoodListing can enforce atomically
 * under its consistency boundary; a separate Claim aggregate would
 * still need a listing-side guard, so it would add a cross-context
 * write path (two-phase intent) without removing any invariant.
 * Recipient-side intent is instead modelled by the Step 4 waitlist
 * aggregate (recipient-owned, ACL over listing status). Rationale and
 * boundary impact: docs/STEP4-DOMAIN-GAPS-REPORT.md §3; Step 6 folds
 * this into the context map.
 */
@Injectable()
@CommandHandler(ClaimListingCommand)
export class ClaimListingCommandHandler
  implements ICommandHandler<ClaimListingCommand, FoodListing>
{
  constructor(
    private readonly listings: FoodListingRepository,
    private readonly events: EventBus,
    private readonly recipientLookup: RecipientLookupPort,
  ) {}

  async execute(command: ClaimListingCommand): Promise<FoodListing> {
    // FR-RM-01 / BR-02 / BR-03: only a VERIFIED recipient may claim.
    // This is enforced here in the use-case (and below again at the
    // domain boundary via FoodListing.claim), NOT only by the HTTP
    // guard, so a claim can never bypass verification even if routed
    // around the transport layer.
    const recipient = await this.recipientLookup.findById(command.recipientId);
    if (!recipient) {
      throw new NotFoundException(
        `Recipient not found: ${command.recipientId}`,
      );
    }
    if (recipient.status !== 'VERIFIED') {
      throw new ForbiddenException(
        `Recipient must be verified before claiming (status: ${recipient.status})`,
      );
    }

    // A recipient may only claim for itself; admins/verifiers may act
    // on record (dispute resolution flows).
    if (
      command.requesterId &&
      !command.requesterIsStaff &&
      command.requesterId !== command.recipientId
    ) {
      throw new ForbiddenException(
        'A recipient may only claim listings for itself',
      );
    }

    const listing = await this.listings.findById(command.listingId);
    if (!listing) {
      throw new NotFoundException(
        `Food listing not found: ${command.listingId}`,
      );
    }

    // claim() throws on invariant violation (wrong status, expired window).
    // Domain rule, not a transport-layer concern — let it propagate.
    const [, event] = listing.claim(command.recipientId);
    await this.listings.save(listing);
    this.events.publish(event as object);
    return listing;
  }
}
