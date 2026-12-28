import { CommandHandler, ICommandHandler, EventBus } from '@nestjs/cqrs';
import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DistributionRunAggregate } from '../../domain/aggregates/distribution-run.aggregate';
import { DistributionRunRepository } from '../../domain/repositories/distribution-run.repository';
import { RunPartyReadPort } from '../ports/run-party-read.port';

export class ConfirmDeliveryCommand {
  constructor(
    public readonly runId: string,
    /**
     * Two-sided confirmation (FR-LT-04/BR-03): driver/recipient
     * confirms receipt. requesterId is the authenticated token's
     * linkedId; requesterIsRecipient routes the party check through
     * claimed-listings, requesterIsDriver through run.driverId.
     */
    public readonly requesterId?: string,
    public readonly requesterIsStaff?: boolean,
    public readonly requesterIsDriver?: boolean,
    public readonly requesterIsRecipient?: boolean,
  ) {}
}

@Injectable()
@CommandHandler(ConfirmDeliveryCommand)
export class ConfirmDeliveryCommandHandler
  implements ICommandHandler<ConfirmDeliveryCommand, DistributionRunAggregate>
{
  constructor(
    private readonly runs: DistributionRunRepository,
    private readonly events: EventBus,
    private readonly parties: RunPartyReadPort,
  ) {}

  async execute(command: ConfirmDeliveryCommand): Promise<DistributionRunAggregate> {
    const run = await this.runs.findById(command.runId);
    if (!run) {
      throw new NotFoundException(`Distribution run not found: ${command.runId}`);
    }

    if (command.requesterId) {
      if (command.requesterIsStaff) {
        // admin/verifier may confirm on record
      } else if (command.requesterIsDriver) {
        if (command.requesterId !== run.driverId) {
          throw new ForbiddenException(
            'Only the assigned driver may confirm delivery of this run',
          );
        }
      } else if (command.requesterIsRecipient) {
        const claimed = await this.parties.recipientClaimedAnyListing(
          run.listingIds,
          command.requesterId,
        );
        if (!claimed) {
          throw new ForbiddenException(
            'Delivery confirmation requires a recipient who claimed one of the run listings (or the assigned driver/admin)',
          );
        }
      }
    }

    const [, event] = run.confirmDelivery();
    await this.runs.save(run);
    this.events.publish(event as object);
    return run;
  }
}
