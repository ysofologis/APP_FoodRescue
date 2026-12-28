import { CommandHandler, ICommandHandler, EventBus } from '@nestjs/cqrs';
import { Injectable, BadRequestException } from '@nestjs/common';
import { RecipientAggregate } from '../../domain/aggregates/recipient.aggregate';
import { RecipientRepository } from '../../domain/repositories/recipient.repository';
import { AuthAccountProvisioner } from '../../../auth/application/ports/auth-account-provisioner.port';
import { Role } from '../../../auth/domain/value-objects/role.vo';

export class RegisterRecipientCommand {
  constructor(
    public readonly name: string,
    public readonly orgType: string,
    public readonly contactEmail: string,
    /**
     * Plaintext password for the auth account provisioned alongside the
     * recipient record (FR-CC-02). Hashed into the AuthAccount only.
     */
    public readonly password?: string,
    public readonly legalDocsRef?: string,
    public readonly contactPhone?: string,
    public readonly address?: string,
    /** Step 4 (FR-RM-02): declared preferences feed matching (FR-RM-03). */
    public readonly dietaryRestrictions?: string[],
    public readonly preferredCategories?: string[],
  ) {}
}

@Injectable()
@CommandHandler(RegisterRecipientCommand)
export class RegisterRecipientCommandHandler
  implements ICommandHandler<RegisterRecipientCommand, RecipientAggregate>
{
  constructor(
    private readonly recipients: RecipientRepository,
    private readonly events: EventBus,
    private readonly accounts: AuthAccountProvisioner,
  ) {}

  async execute(command: RegisterRecipientCommand): Promise<RecipientAggregate> {
    if (!command.name || command.name.trim().length < 2) {
      throw new BadRequestException('Recipient name must be at least 2 characters');
    }
    if (!command.contactEmail || !command.contactEmail.includes('@')) {
      throw new BadRequestException('Valid contact email is required');
    }
    // Step 3: registration provisions the RECIPIENT auth account in the
    // same use-case (see RegisterDonorCommandHandler for the rationale).
    if (!command.password || command.password.length < 8) {
      throw new BadRequestException(
        'Password of at least 8 characters is required to register a recipient account',
      );
    }

    const [recipient, event] = RecipientAggregate.create(
      command.name,
      command.orgType,
      command.contactEmail,
      command.legalDocsRef,
      command.contactPhone,
      command.address,
      command.dietaryRestrictions,
      command.preferredCategories,
    );

    await this.accounts.provision({
      email: command.contactEmail,
      password: command.password,
      role: Role.RECIPIENT,
      linkedId: recipient.id,
    });

    await this.recipients.save(recipient);
    this.events.publish(event as object);
    return recipient;
  }
}
