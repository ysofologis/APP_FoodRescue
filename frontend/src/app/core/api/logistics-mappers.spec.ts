import {
  runActionsFor,
  toCreateRunDto,
  validateCancelReason,
  validateRunForm,
} from './logistics-mappers';

const DRIVER = '00000000-0000-4000-8000-000000000002';
const LISTING = '11111111-2222-3333-4444-555555555555';

describe('logistics mappers (FR-LT-04 client invariants)', () => {
  const base = {
    name: 'Tuesday round',
    driverId: DRIVER,
    listingIds: [LISTING],
    scheduledPickup: '2026-03-01T09:30',
  };

  it('accepts a well-formed run form', () => {
    expect(validateRunForm(base)).toEqual([]);
  });

  it('rejects short names, non-UUID ids, empty listings, bad dates', () => {
    expect(validateRunForm({ ...base, name: 'x' })).toContain(
      'Run name must be 2–255 characters',
    );
    expect(validateRunForm({ ...base, driverId: 'drv' })).toContain(
      'Driver id must be a valid UUID',
    );
    expect(validateRunForm({ ...base, listingIds: [] })).toContain(
      'A run must carry at least one listing',
    );
    expect(
      validateRunForm({ ...base, listingIds: ['not-a-uuid'] }),
    ).toContain('Every listing id must be a valid UUID');
    expect(validateRunForm({ ...base, scheduledPickup: 'soon' })).toContain(
      'Scheduled pickup must be a valid date & time',
    );
    expect(validateRunForm({ ...base, routeNotes: 'n'.repeat(501) })).toContain(
      'Route notes must be at most 500 characters',
    );
  });

  it('maps to the wire DTO: trimmed name, ISO pickup, omitted empty notes', () => {
    const dto = toCreateRunDto({ ...base, name: '  Monday sweep ', routeNotes: '  ' });
    expect(dto.name).toBe('Monday sweep');
    expect(dto.scheduledPickup).toBe(new Date('2026-03-01T09:30').toISOString());
    expect(dto.routeNotes).toBeUndefined();
    expect(dto.listingIds).toEqual([LISTING]);
  });

  it('cancel reason follows the 3–500 char DTO rule', () => {
    expect(validateCancelReason('ab')).toEqual([
      'Reason must be at least 3 characters',
    ]);
    expect(validateCancelReason('vehicle broke down')).toEqual([]);
  });

  it('mirrors the run state machine for available actions', () => {
    expect(runActionsFor('SCHEDULED')).toEqual({
      canAssignDriver: true,
      canConfirmPickup: true,
      canConfirmDelivery: false,
      canCancel: true,
    });
    expect(runActionsFor('IN_TRANSIT')).toEqual({
      canAssignDriver: false,
      canConfirmPickup: false,
      canConfirmDelivery: true,
      canCancel: true,
    });
    for (const terminal of ['DELIVERED', 'CANCELLED']) {
      expect(runActionsFor(terminal)).toEqual({
        canAssignDriver: false,
        canConfirmPickup: false,
        canConfirmDelivery: false,
        canCancel: false,
      });
    }
  });
});
