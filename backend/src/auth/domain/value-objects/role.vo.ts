export enum Role {
  DONOR = 'DONOR',
  RECIPIENT = 'RECIPIENT',
  /**
   * Logistics operator. Provisioned via admin bootstrap only (there is
   * no public driver self-registration in the demo scope; FR-LT-01 is
   * deferred to a later milestone step).
   */
  DRIVER = 'DRIVER',
  VERIFIER = 'VERIFIER',
  ADMIN = 'ADMIN',
}

export const ROLE_VALUES = Object.values(Role) as string[];