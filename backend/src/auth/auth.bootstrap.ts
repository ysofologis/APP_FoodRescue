import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { AuthAccountAggregate } from './domain/aggregates/auth-account.aggregate';
import { AuthAccountRepository } from './domain/repositories/auth-account.repository';
import { Role } from './domain/value-objects/role.vo';
import {
  SYSTEM_VERIFIER_ID,
  SYSTEM_DEMO_DRIVER_ID,
} from '../shared/config/system-ids';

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
    } else {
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

    // Step 3: driver accounts have no public self-registration in the
    // demo scope (FR-LT-01 is deferred), so one DRIVER account is seeded
    // for the two-sided logistics flow. Opt out with SEED_DEMO_DRIVER=false.
    if ((process.env.SEED_DEMO_DRIVER ?? 'true') !== 'false') {
      const driverEmail =
        process.env.DRIVER_EMAIL ?? 'driver@foodrescue.local';
      const driverPass =
        process.env.DRIVER_PASSWORD ?? 'driver-pass-123';
      const driver = await this.accounts.findByEmail(driverEmail);
      if (!driver) {
        const seeded = await AuthAccountAggregate.seed(
          driverEmail,
          driverPass,
          Role.DRIVER,
          SYSTEM_DEMO_DRIVER_ID,
        );
        await this.accounts.save(seeded);
        this.logger.log(`Seeded demo driver account: ${driverEmail}`);
      }
    }
  }
}
