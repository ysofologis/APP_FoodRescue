import { CommandHandler, ICommandHandler, EventBus } from '@nestjs/cqrs';
import { Injectable, BadRequestException } from '@nestjs/common';
import { DonorAggregate } from '../../domain/aggregates/donor.aggregate';
import { DonorRepository } from '../../domain/repositories/donor.repository';
import { DonorValidationService } from '../../domain/services/donor-validation.service';
import { DonorCreatedEvent } from '../../domain/events/donor-created.event';
import { AuthAccountProvisioner } from '../../../auth/application/ports/auth-account-provisioner.port';
import { Role } from '../../../auth/domain/value-objects/role.vo';

export class RegisterDonorCommand {
  constructor(
    public readonly name: string,
    public readonly contactEmail: string,
    /**
     * Plaintext password for the auth account provisioned alongside the
     * donor record (FR-CC-02). Never persisted on the donor aggregate;
     * the provisioner bcrypt-hashes it into the AuthAccount.
     */
    public readonly password?: string,
    public readonly businessLicense?: string,
    public readonly contactPhone?: string,
    public readonly address?: string,
  ) {}
}

@Injectable()
@CommandHandler(RegisterDonorCommand)
export class RegisterDonorCommandHandler
  implements ICommandHandler<RegisterDonorCommand, DonorAggregate>
{
  constructor(
    private readonly donors: DonorRepository,
    private readonly events: EventBus,
    private readonly accounts: AuthAccountProvisioner,
  ) {}

  async execute(command: RegisterDonorCommand): Promise<DonorAggregate> {
    try {
      DonorValidationService.validateOnboarding(
        command.name,
        command.contactEmail,
      );
    } catch (err) {
      throw new BadRequestException(
        err instanceof Error ? err.message : 'Invalid donor onboarding',
      );
    }

    // Step 3 provisioning decision: the auth account is created inside
    // this same use-case (effectively transactional), NOT via an event
    // handler. Rationale: an account-less donor cannot create any
    // listing, so credential validation and duplicate-email 409s must
    // surface synchronously on the registration endpoint.
    if (!command.password || command.password.length < 8) {
      throw new BadRequestException(
        'Password of at least 8 characters is required to register a donor account',
      );
    }

    const [donor, event] = DonorAggregate.create(
      command.name,
      command.contactEmail,
      command.businessLicense,
      command.contactPhone,
      command.address,
    );

    // Provision first: a duplicate email (409) or invalid account fails
    // before the donor record is written, so we never leave an
    // account-less donor behind. (SQLite + TypeORM repo-per-call means
    // there is no real multi-aggregate transaction in this demo; the
    // order keeps the failure mode clean.)
    await this.accounts.provision({
      email: command.contactEmail,
      password: command.password,
      role: Role.DONOR,
      linkedId: donor.id,
    });

    await this.donors.save(donor);
    this.events.publish(event as object);
    return donor;
  }
}
