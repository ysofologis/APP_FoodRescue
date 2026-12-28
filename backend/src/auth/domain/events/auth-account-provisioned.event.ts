import { Role } from '../value-objects/role.vo';

/**
 * Emitted when an auth account is provisioned for a newly registered
 * donor / recipient / driver (FR-CC-02). Published by the auth context's
 * registration subscriber after a successful provisioning.
 */
export class AuthAccountProvisionedEvent {
  constructor(
    public readonly accountId: string,
    public readonly email: string,
    public readonly role: Role,
    public readonly linkedId: string,
  ) {}
}
