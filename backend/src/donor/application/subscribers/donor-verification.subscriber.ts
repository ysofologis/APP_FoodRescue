import { Injectable } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';

import { VerificationCompletedEvent } from '../../../trust/domain/events/verification-completed.event';
import { DonorRepository } from '../../domain/repositories/donor.repository';

/**
 * Keeps donor verification state in sync with decisions made in the
 * trust context.
 */
@Injectable()
@EventsHandler(VerificationCompletedEvent)
export class DonorVerificationSubscriber
  implements IEventHandler<VerificationCompletedEvent>
{
  constructor(private readonly donors: DonorRepository) {}

  async handle(event: VerificationCompletedEvent): Promise<void> {
    if (event.organizationType !== 'DONOR') {
      return;
    }

    const donor = await this.donors.findById(event.organizationId);
    if (!donor) {
      throw new Error(`Donor not found: ${event.organizationId}`);
    }

    if (event.verified) {
      if (donor.status !== 'VERIFIED') {
        donor.verify();
      }
    } else if (donor.status !== 'SUSPENDED') {
      donor.suspend(event.notes ?? 'Organization blacklisted');
    }

    await this.donors.save(donor);
  }
}
