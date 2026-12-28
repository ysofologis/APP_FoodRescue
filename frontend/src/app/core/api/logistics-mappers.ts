import { CreateRunDto } from './logistics-api.service';

/**
 * Pure client-side view logic for the logistics feature (§7.2:
 * invariants are mirrored and validated BEFORE submit; the server-side
 * use-case checks remain authoritative).
 */

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const RUN_STATUSES = [
  'SCHEDULED',
  'IN_TRANSIT',
  'DELIVERED',
  'CANCELLED',
] as const;
export type RunStatus = (typeof RUN_STATUSES)[number] | string;

export interface RunFormModel {
  name: string;
  driverId: string;
  listingIds: string[];
  scheduledPickup: string;
  routeNotes?: string;
}

/** Validates the create-run form against the backend DTO contract. */
export function validateRunForm(form: RunFormModel): string[] {
  const errors: string[] = [];
  const name = form.name?.trim() ?? '';
  if (name.length < 2 || name.length > 255) {
    errors.push('Run name must be 2–255 characters');
  }
  if (!UUID_RE.test(form.driverId ?? '')) {
    errors.push('Driver id must be a valid UUID');
  }
  const listingIds = form.listingIds ?? [];
  if (listingIds.length === 0) {
    errors.push('A run must carry at least one listing');
  }
  if (listingIds.some((id) => !UUID_RE.test(id))) {
    errors.push('Every listing id must be a valid UUID');
  }
  const when = new Date(form.scheduledPickup ?? '');
  if (Number.isNaN(when.getTime())) {
    errors.push('Scheduled pickup must be a valid date & time');
  }
  const notes = form.routeNotes ?? '';
  if (notes.length > 500) {
    errors.push('Route notes must be at most 500 characters');
  }
  return errors;
}

/** Maps the validated form model onto the wire DTO. */
export function toCreateRunDto(form: RunFormModel): CreateRunDto {
  return {
    name: form.name.trim(),
    driverId: form.driverId,
    listingIds: form.listingIds,
    scheduledPickup: new Date(form.scheduledPickup).toISOString(),
    routeNotes: form.routeNotes?.trim() ? form.routeNotes.trim() : undefined,
  };
}

/** Cancel reason rule (backend CancelRunDto: 3–500 chars). */
export function validateCancelReason(reason: string): string[] {
  const trimmed = reason?.trim() ?? '';
  if (trimmed.length < 3) return ['Reason must be at least 3 characters'];
  if (trimmed.length > 500) return ['Reason must be at most 500 characters'];
  return [];
}

export interface RunActions {
  canAssignDriver: boolean;
  canConfirmPickup: boolean;
  canConfirmDelivery: boolean;
  canCancel: boolean;
}

/**
 * Mirrors the distribution-run state machine
 * (SCHEDULED → IN_TRANSIT → DELIVERED, cancel before DELIVERED) so the
 * UI only offers transitions the aggregate will accept. Party checks
 * (assigned driver / donor / claiming recipient) stay server-side.
 */
export function runActionsFor(status: RunStatus): RunActions {
  switch (status) {
    case 'SCHEDULED':
      return {
        canAssignDriver: true,
        canConfirmPickup: true,
        canConfirmDelivery: false,
        canCancel: true,
      };
    case 'IN_TRANSIT':
      return {
        canAssignDriver: false,
        canConfirmPickup: false,
        canConfirmDelivery: true,
        canCancel: true,
      };
    default:
      return {
        canAssignDriver: false,
        canConfirmPickup: false,
        canConfirmDelivery: false,
        canCancel: false,
      };
  }
}
