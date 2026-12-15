import 'reflect-metadata';

import { DonorAggregate } from './donor.aggregate';
import { DonorCreatedEvent } from '../events/donor-created.event';
import { expectEvent, expectNoEventEmitted } from '../../../shared/kernel/domain-event-test-utils';

/**
 * Unit tests for the DonorAggregate (donor context).
 *
 * Invariants covered (USER-TASK FR-DM-01, BR-03):
 *  - create() initialises PENDING status, empty metadata, uuid id and
 *    returns DonorCreatedEvent.
 *  - verify() moves to VERIFIED and rejects double verification.
 *  - suspend() moves to SUSPENDED, records the reason in metadata, and
 *    rejects double suspension.
 *
 * Step 4 note: spec asks for state changes to be event-driven; verify()
 * and suspend() currently return void and emit no event — asserted here
 * as-is (gap documented, not weakened away).
 */

describe('DonorAggregate (donor context)', () => {
  describe('create()', () => {
    it('registers a donor as PENDING with all provided fields', () => {
      const [donor, event] = DonorAggregate.create(
        'Alpha Supermarket',
        'ops@alpha.example.test',
        'BL-123456',
        '+30 210 000 0000',
        'Athens',
      );

      expect(donor.id).toMatch(/^[0-9a-f-]{36}$/i);
      expect(donor.name).toBe('Alpha Supermarket');
      expect(donor.contactEmail).toBe('ops@alpha.example.test');
      expect(donor.businessLicense).toBe('BL-123456');
      expect(donor.contactPhone).toBe('+30 210 000 0000');
      expect(donor.address).toBe('Athens');
      expect(donor.status).toBe('PENDING');
      expect(donor.metadata).toEqual({});
      expect(donor.listings).toBeUndefined();
    });

    it('accepts optional fields as undefined', () => {
      const [donor] = DonorAggregate.create('Bistro B', 'b@b.example.test');
      expect(donor.businessLicense).toBeUndefined();
      expect(donor.contactPhone).toBeUndefined();
      expect(donor.address).toBeUndefined();
    });

    it('returns a DonorCreatedEvent with identity payload', () => {
      const [donor, event] = DonorAggregate.create(
        'Farm F',
        'farm@f.example.test',
      );

      expectEvent(event, DonorCreatedEvent);
      expect(event.donorId).toBe(donor.id);
      expect(event.name).toBe('Farm F');
      expect(event.contactEmail).toBe('farm@f.example.test');
    });
  });

  describe('verify()', () => {
    it('moves PENDING -> VERIFIED', () => {
      const [donor] = DonorAggregate.create('D', 'd@d.example.test');
      donor.verify();
      expect(donor.status).toBe('VERIFIED');
    });

    it('rejects verifying an already verified donor', () => {
      const [donor] = DonorAggregate.create('D', 'd@d.example.test');
      donor.verify();
      expect(() => donor.verify()).toThrow('Donor is already verified');
    });

    it('emits no domain event (Step 4 gap: verification outcome is silent today)', () => {
      const [donor] = DonorAggregate.create('D', 'd@d.example.test');
      expectNoEventEmitted(donor.verify());
    });
  });

  describe('suspend()', () => {
    it('moves to SUSPENDED and records the reason in metadata', () => {
      const [donor] = DonorAggregate.create('D', 'd@d.example.test');
      donor.verify();

      donor.suspend('hygiene violation');

      expect(donor.status).toBe('SUSPENDED');
      expect(donor.metadata.suspensionReason).toBe('hygiene violation');
    });

    it('rejects suspending an already suspended donor', () => {
      const [donor] = DonorAggregate.create('D', 'd@d.example.test');
      donor.suspend('first');
      expect(() => donor.suspend('second')).toThrow(
        'Donor is already suspended',
      );
    });

    it('emits no domain event on suspension (void method today)', () => {
      const [donor] = DonorAggregate.create('D', 'd@d.example.test');
      expectNoEventEmitted(donor.suspend('r'));
    });
  });
});
