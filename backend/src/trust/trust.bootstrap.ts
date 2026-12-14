import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';

import { VerifierAggregate } from './domain/aggregates/verifier.aggregate';
import { VerifierRepository } from './domain/repositories/verifier.repository';
import { SYSTEM_VERIFIER_ID } from '../shared/config/system-ids';

/**
 * Ensures the platform verifier referenced by the seeded administrator
 * account exists. The auth context owns the account; this context owns
 * the verifier record.
 */
@Injectable()
export class TrustBootstrap implements OnApplicationBootstrap {
  private readonly logger = new Logger(TrustBootstrap.name);

  constructor(private readonly verifiers: VerifierRepository) {}

  async onApplicationBootstrap(): Promise<void> {
    const existing = await this.verifiers.findById(SYSTEM_VERIFIER_ID);
    if (existing) {
      return;
    }

    const [verifier] = VerifierAggregate.create(
      'Platform Administrator',
      'ADMIN',
      ['verify-organization', 'blacklist-organization'],
    );
    verifier.id = SYSTEM_VERIFIER_ID;
    await this.verifiers.save(verifier);

    this.logger.log('Seeded platform verifier for the administrator account');
  }
}
