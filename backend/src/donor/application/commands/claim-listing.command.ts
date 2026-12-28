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
