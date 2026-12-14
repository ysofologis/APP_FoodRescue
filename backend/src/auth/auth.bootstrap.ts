import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { AuthAccountAggregate } from './domain/aggregates/auth-account.aggregate';
import { AuthAccountRepository } from './domain/repositories/auth-account.repository';
import { Role } from './domain/value-objects/role.vo';
import { SYSTEM_VERIFIER_ID } from '../shared/config/system-ids';

/**
 * Seed a default administrator account on first boot so smoke tests can
 * log in. The account is linked to the stable platform verifier ID; the
 * trust context creates the matching verifier record during its own
 * bootstrap.
 *
 * Default credentials (override via env if desired):
 *   admin@foodrescue.local / admin-pass-123
 */
@Injectable()
export class AuthBootstrap implements OnApplicationBootstrap {
  private readonly logger = new Logger(AuthBootstrap.name);

  constructor(private readonly accounts: AuthAccountRepository) {}

  async onApplicationBootstrap(): Promise<void> {
    const adminEmail = process.env.ADMIN_EMAIL ?? 'admin@foodrescue.local';
    const adminPass = process.env.ADMIN_PASSWORD ?? 'admin-pass-123';

    const existing = await this.accounts.findByEmail(adminEmail);
    if (existing) {
      if (existing.linkedId !== SYSTEM_VERIFIER_ID) {
        existing.linkedId = SYSTEM_VERIFIER_ID;
        await this.accounts.save(existing);
      }
      return;
    }

    const admin = await AuthAccountAggregate.seed(
      adminEmail,
      adminPass,
      Role.ADMIN,
      SYSTEM_VERIFIER_ID,
    );
    await this.accounts.save(admin);
    this.logger.log(
      `Seeded default admin account: ${adminEmail} (set ADMIN_PASSWORD before first startup in non-development environments)`,
    );
  }
}
