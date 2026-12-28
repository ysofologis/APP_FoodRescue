import { ConflictException, Injectable } from '@nestjs/common';
import { EventBus } from '@nestjs/cqrs';

import {
  AuthAccountProvisioner,
  ProvisioningRequest,
} from '../../application/ports/auth-account-provisioner.port';
import { AuthAccountRepository } from '../../domain/repositories/auth-account.repository';
import { AuthAccountAggregate } from '../../domain/aggregates/auth-account.aggregate';
import { AuthAccountProvisionedEvent } from '../../domain/events/auth-account-provisioned.event';

/**
 * Provisions AuthAccounts for domain records created by other contexts
 * (donor/recipient registration, admin-created verifier/driver accounts).
 *
 * Idempotent on `linkedId` (re-registering an already-linked record
 * returns the existing account without touching credentials) and hard-
 * rejects duplicate emails with 409 so registration fails atomically
 * before any domain record is persisted.
 */
@Injectable()
export class AuthAccountProvisionerImpl extends AuthAccountProvisioner {
  constructor(
    private readonly accounts: AuthAccountRepository,
    private readonly events: EventBus,
  ) {
    super();
  }

  async provision(req: ProvisioningRequest): Promise<AuthAccountAggregate> {
    const existingByLink = await this.accounts.findByLinkedId(req.linkedId);
    if (existingByLink) {
      return existingByLink;
    }

    const existingByEmail = await this.accounts.findByEmail(req.email);
    if (existingByEmail) {
      throw new ConflictException(
        'An account already exists for this email address',
      );
    }

    const account = await AuthAccountAggregate.create(
      req.email,
      req.password,
      req.role,
      req.linkedId,
    );
    await this.accounts.save(account);
    this.events.publish(
      new AuthAccountProvisionedEvent(
        account.id,
        account.email,
        account.role,
        account.linkedId,
      ) as object,
    );
    return account;
  }
}
