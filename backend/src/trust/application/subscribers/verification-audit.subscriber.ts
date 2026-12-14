import { Injectable } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { v4 as uuid } from 'uuid';

import { VerificationCompletedEvent } from '../../domain/events/verification-completed.event';
import { VerifierAuditEntry } from '../../domain/aggregates/verifier.aggregate';

/**
 * Persists the trust context's audit trail for verification and
 * blacklist decisions.
 */
@Injectable()
@EventsHandler(VerificationCompletedEvent)
export class VerificationAuditSubscriber
  implements IEventHandler<VerificationCompletedEvent>
{
  constructor(
    @InjectRepository(VerifierAuditEntry)
    private readonly auditEntries: Repository<VerifierAuditEntry>,
  ) {}

  async handle(event: VerificationCompletedEvent): Promise<void> {
    const entry = new VerifierAuditEntry();
    entry.id = uuid();
    entry.verifierId = event.verifierId;
    entry.action = event.verified
      ? 'ORGANIZATION_VERIFIED'
      : 'ORGANIZATION_BLACKLISTED';
    entry.entityType = event.organizationType;
    entry.entityId = event.organizationId;
    entry.performedAt = new Date();
    entry.notes = event.notes;
    entry.performedBy = event.verifierId;

    await this.auditEntries.save(entry);
  }
}
