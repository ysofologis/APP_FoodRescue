import { CommandHandler, ICommandHandler, EventBus } from '@nestjs/cqrs';
import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { DisputeAggregate } from '../../domain/aggregates/dispute.aggregate';
import { DisputeRepository } from '../../domain/repositories/dispute.repository';
import { DisputeResolutionService } from '../../domain/services/dispute-resolution.service';

export class ResolveDisputeCommand {
  constructor(
    public readonly disputeId: string,
    public readonly resolvedBy: string,
    public readonly resolution: string,
  ) {}
}

@Injectable()
@CommandHandler(ResolveDisputeCommand)
export class ResolveDisputeCommandHandler
  implements ICommandHandler<ResolveDisputeCommand, DisputeAggregate>
{
  constructor(
    private readonly disputes: DisputeRepository,
    private readonly events: EventBus,
  ) {}

  async execute(command: ResolveDisputeCommand): Promise<DisputeAggregate> {
    // Step 4 defect fix (documented rule mismatch): the domain service
    // required a >= 10-character resolution but was never called, while
    // this handler applied its own weaker >= 3 check. The service is now
    // the single source of the resolution-content rule; violations
    // surface as 400 (transport mapping) instead of bypassing the domain.
    try {
      DisputeResolutionService.validateResolution(
        command.disputeId,
        command.resolution,
        command.resolvedBy,
      );
    } catch (err) {
      throw new BadRequestException(
        err instanceof Error ? err.message : 'Invalid resolution',
      );
    }

    const dispute = await this.disputes.findById(command.disputeId);
    if (!dispute) {
      throw new NotFoundException(`Dispute not found: ${command.disputeId}`);
    }

    const [, event] = dispute.resolve(command.resolution, command.resolvedBy);
    await this.disputes.save(dispute);
    this.events.publish(event as object);
    return dispute;
  }
}