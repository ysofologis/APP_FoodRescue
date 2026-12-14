import { Injectable } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';

import { VerificationCompletedEvent } from '../../../trust/domain/events/verification-completed.event';
import { RecipientRepository } from '../../domain/repositories/recipient.repository';

/**
 * Keeps recipient verification state in sync with decisions made in the
 * trust context.
 */
@Injectable()
@EventsHandler(VerificationCompletedEvent)
export class RecipientVerificationSubscriber
  implements IEventHandler<VerificationCompletedEvent>
{
  constructor(private readonly recipients: RecipientRepository) {}

  async handle(event: VerificationCompletedEvent): Promise<void> {
    if (event.organizationType !== 'RECIPIENT') {
      return;
    }

    const recipient = await this.recipients.findById(event.organizationId);
    if (!recipient) {
      throw new Error(`Recipient not found: ${event.organizationId}`);
    }

    if (event.verified) {
      if (recipient.status !== 'VERIFIED') {
        recipient.verify();
      }
    } else if (recipient.status !== 'SUSPENDED') {
      recipient.suspend(event.notes ?? 'Organization blacklisted');
    }

    await this.recipients.save(recipient);
  }
}
