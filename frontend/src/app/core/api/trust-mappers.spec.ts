import {
  canResolveDispute,
  isOrgType,
  validateBlacklistReason,
  validateResolution,
  validateVerifyForm,
} from './trust-mappers';

const ORG = '73ae203a-d24e-498a-8703-d99e9aaf1008';

describe('trust mappers (FR-TV client invariants)', () => {
  it('recognises only DONOR/RECIPIENT org types', () => {
    expect(isOrgType('DONOR')).toBe(true);
    expect(isOrgType('RECIPIENT')).toBe(true);
    expect(isOrgType('ADMIN')).toBe(false);
  });

  it('verify form mirrors VerifyOrganizationDto validation', () => {
    expect(
      validateVerifyForm({ organizationId: ORG, organizationType: 'DONOR' }),
    ).toEqual([]);
    expect(
      validateVerifyForm({ organizationId: 'nope', organizationType: 'DONOR' }),
    ).toContain('Organization id must be a valid UUID');
    expect(
      validateVerifyForm({ organizationId: ORG, organizationType: 'ADMIN' }),
    ).toContain('Organization type must be DONOR or RECIPIENT');
    expect(
      validateVerifyForm({
        organizationId: ORG,
        organizationType: 'DONOR',
        notes: 'n'.repeat(1001),
      }),
    ).toContain('Notes must be at most 1000 characters');
  });

  it('blacklist reason follows the 3–500 char DTO rule', () => {
    expect(validateBlacklistReason('ab')).toEqual([
      'Reason must be at least 3 characters',
    ]);
    expect(validateBlacklistReason('repeated health-code violations')).toEqual([]);
  });

  it('resolution follows the ≥10 char domain service rule (Step 4 fix)', () => {
    expect(validateResolution('short')).toEqual([
      'Resolution must be at least 10 characters',
    ]);
    expect(validateResolution('Refunded the donor; listing reopened')).toEqual([]);
  });

  it('only OPEN disputes are resolvable in the UI', () => {
    expect(canResolveDispute('OPEN')).toBe(true);
    expect(canResolveDispute('RESOLVED')).toBe(false);
    expect(canResolveDispute('DISMISSED')).toBe(false);
  });
});
