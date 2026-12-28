import { Role } from '../../domain/value-objects/role.vo';
import { AuthAccountAggregate } from '../../domain/aggregates/auth-account.aggregate';

/**
 * Auth-owned port for provisioning login accounts for domain records
 * created by other contexts (donor / recipient registration).
 *
 * Decision (Milestone 1, Step 3): provisioning happens INSIDE the
 * registration use-case (same call, effectively transactional) rather
 * than through an event handler. Rationale: an account-less donor /
 * recipient is unusable (it cannot log in to create listings or claim),
 * so duplicate-email 409s and credential validation must surface
 * synchronously on the registration endpoint. The provisioner still
 * publishes AuthAccountProvisionedEvent for auditability. See the Step 3
 * report / context map for the full decision record.
 */
export interface ProvisioningRequest {
  email: string;
  password: string;
  role: Role;
  linkedId: string;
}

export abstract class AuthAccountProvisioner {
  /**
   * Idempotent: returns the existing account when one is already linked
   * to `linkedId`; rejects with 409 ConflictException when the email is
   * taken; otherwise creates and saves a new active account.
   */
  abstract provision(req: ProvisioningRequest): Promise<AuthAccountAggregate>;
}
