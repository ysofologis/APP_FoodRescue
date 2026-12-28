import { Role } from '../../domain/value-objects/role.vo';

/**
 * Auth-owned port for provisioning login accounts for domain records
 * created by other contexts (donor / recipient / driver registration).
 *
 * Decision (Milestone 1, Step 3): provisioning is event-driven — the
 * donor/recipient/logistics registration handlers publish their
 * Created events and the auth context's RegistrationProvisioningSubscriber
 * creates the AuthAccount via this port. See the auth module README
 * section and the Step 3 report for the rationale and the
 * at-most-once trade-off.
 */
import { AuthAccountAggregate } from '../aggregates/auth-account.aggregate';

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

export const AUTH_ACCOUNT_PROVISIONER = AuthAccountProvisioner;
