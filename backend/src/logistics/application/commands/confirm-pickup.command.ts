import { CommandHandler, ICommandHandler, EventBus } from '@nestjs/cqrs';
import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DistributionRunAggregate } from '../../domain/aggregates/distribution-run.aggregate';
import { DistributionRunRepository } from '../../domain/repositories/distribution-run.repository';
import { RunPartyReadPort } from '../ports/run-party-read.port';

export class ConfirmPickupCommand {
  constructor(
    public readonly runId: string,
    /**
     * Two-sided confirmation (FR-LT-04/BR-03): the DONOR confirms the
     * handover. requesterId is the authenticated token's linkedId;
     * requesterIsDriver allows the assigned driver (or staff) to
     * confirm on the donor's behalf.
     */
    public readonly requesterId?: string,
    public readonly requesterIsStaff?: boolean,
    public readonly requesterIsDriver?: boolean,
  ) {}
}

@Injectable()
@CommandHandler(ConfirmPickupCommand)
export class ConfirmPickupCommandHandler
  implements ICommandHandler<ConfirmPickupCommand, DistributionRunAggregate>
{
  constructor(
    private readonly runs: DistributionRunRepository,
    private readonly events: EventBus,
    private readonly parties: RunPartyReadPort,
  ) {}

  async execute(command: ConfirmPickupCommand): Promise<DistributionRunAggregate> {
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
            'Only the assigned driver may confirm pickup on behalf of the donor',
          );
        }
      } else {
        // Intended side: the donor whose listings are in this run.
        const owns = await this.parties.donorOwnsAllListings(
          run.listingIds,
          command.requesterId,
        );
        if (!owns) {
          throw new ForbiddenException(
            'Pickup confirmation requires the donor of the run listings (or the assigned driver/admin)',
          );
        }
      }
    }

    const [, event] = run.confirmPickup();
    await this.runs.save(run);
    this.events.publish(event as object);
    return run;
  }
}
