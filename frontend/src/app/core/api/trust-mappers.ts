import { VerifiableOrgType } from './trust-api.service';

/**
 * Pure client-side validation for the trust feature (§7.2). The
 * backend DTOs + trust domain services remain authoritative; these
 * rules mirror them so the UI blocks obviously invalid submissions.
 */

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const ORG_TYPES: readonly VerifiableOrgType[] = ['DONOR', 'RECIPIENT'];

export function isOrgType(value: string): value is VerifiableOrgType {
  return (ORG_TYPES as readonly string[]).includes(value);
}

/** VerifyOrganizationDto: UUID org id, DONOR|RECIPIENT, notes ≤ 1000. */
export function validateVerifyForm(form: {
  organizationId: string;
  organizationType: string;
  notes?: string;
}): string[] {
  const errors: string[] = [];
  if (!UUID_RE.test(form.organizationId?.trim() ?? '')) {
    errors.push('Organization id must be a valid UUID');
  }
  if (!isOrgType(form.organizationType)) {
    errors.push('Organization type must be DONOR or RECIPIENT');
  }
  const notes = form.notes ?? '';
  if (notes.length > 1000) {
    errors.push('Notes must be at most 1000 characters');
  }
  return errors;
}

/** BlacklistOrganizationDto: reason is 3–500 chars. */
export function validateBlacklistReason(reason: string): string[] {
  const trimmed = reason?.trim() ?? '';
  if (trimmed.length < 3) return ['Reason must be at least 3 characters'];
  if (trimmed.length > 500) return ['Reason must be at most 500 characters'];
  return [];
}

/**
 * DisputeResolutionService rule (Step 4 fix #13: the command defers to
 * the ≥10-char domain rule, not just the 3-char DTO rule).
 */
export function validateResolution(resolution: string): string[] {
  const trimmed = resolution?.trim() ?? '';
  if (trimmed.length < 10) return ['Resolution must be at least 10 characters'];
  if (trimmed.length > 1000) return ['Resolution must be at most 1000 characters'];
  return [];
}

/** Only OPEN disputes may be resolved (dispute aggregate invariant). */
export function canResolveDispute(status: string): boolean {
  return status === 'OPEN';
}
