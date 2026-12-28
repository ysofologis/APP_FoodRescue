import 'reflect-metadata';

import {
  VerifierAggregate,
  VerifierAuditEntry,
} from './verifier.aggregate';
import { VerificationCompletedEvent } from '../events/verification-completed.event';
import { VerifierCreatedEvent } from '../events/verifier-created.event';
import { VerificationStatus } from '../value-objects/verification-status.vo';
import { TrustValidationService } from '../services/trust-validation.service';
import {
  expectEvent,
  expectObjectEvent,
  expectNoEventEmitted,
} from '../../../shared/kernel/domain-event-test-utils';

/**
 * Unit tests for the Verifier aggregate (trust context) — USER-TASK
 * FR-TV-01/02, BR-03.
 *
 * Decision effects covered:
 *  - recordVerification() emits VerificationCompletedEvent with
 *    verified=true (verify) or false (blacklist), and refuses to act while
 *    deactivated (active flag gates decisions).
 *  - activate()/deactivate() flip availability; addPermission()/
 *    removePermission() keep the permission set idempotent.
 *
 * Findings (Step 4 update):
 *  - Verifier.create() returned a placeholder object event until Step 4;
 *    it now returns the real VerifierCreatedEvent class (fix below).
 *  - The aggregate never populates `auditEntries`; auditing lives in the
 *    VerificationAuditSubscriber (application layer) writing
 *    VerifierAuditEntry rows directly (FR-CC-01 partial).
 */

describe('VerifierAggregate (trust context)', () => {
  describe('create()', () => {
    it('starts active with permissions and no decisions recorded', () => {
      const [verifier, event] = VerifierAggregate.create(
        'Maria Verifier',
        'VERIFIER',
        ['verify-organization'],
      );

      expect(verifier.id).toMatch(/^[0-9a-f-]{36}$/i);
      expect(verifier.name).toBe('Maria Verifier');
      expect(verifier.role).toBe('VERIFIER');
      expect(verifier.active).toBe(true);
      expect(verifier.permissions).toEqual(['verify-organization']);
      // Step 4 fix: real event class, no longer a placeholder literal.
      const created = expectEvent(event, VerifierCreatedEvent);
      expect(created.verifierId).toBe(verifier.id);
      expect(created.name).toBe('Maria Verifier');
      expect(created.role).toBe('VERIFIER');
    });

    it('defaults permissions to an empty list', () => {
      const [verifier] = VerifierAggregate.create('V', 'ADMIN');
      expect(verifier.permissions).toEqual([]);
    });
  });

  describe('recordVerification()', () => {
    it('verify decision returns VerificationCompletedEvent(verified=true) with payload', () => {
      const [verifier] = VerifierAggregate.create('V', 'VERIFIER');

      const [returned, event] = verifier.recordVerification(
        'org-1',
        'RECIPIENT',
        true,
        'legal docs checked',
      );

      expect(returned).toBe(verifier);
      expectEvent(event, VerificationCompletedEvent);
      expect(event.verifierId).toBe(verifier.id);
      expect(event.organizationId).toBe('org-1');
      expect(event.organizationType).toBe('RECIPIENT');
      expect(event.verified).toBe(true);
      expect(event.notes).toBe('legal docs checked');
    });

    it('blacklist decision is the same event with verified=false', () => {
      const [verifier] = VerifierAggregate.create('V', 'VERIFIER');
      const [, event] = verifier.recordVerification(
        'org-2',
        'DONOR',
        false,
        'repeat hygiene violations',
      );
      expect(event.verified).toBe(false);
      expect(event.organizationType).toBe('DONOR');
      expect(event.notes).toBe('repeat hygiene violations');
    });

    it('rejects decisions from a deactivated verifier (BR-03 gating)', () => {
      const [verifier] = VerifierAggregate.create('V', 'VERIFIER');
      verifier.deactivate();

      expect(() => verifier.recordVerification('org-1', 'DONOR', true)).toThrow(
        'Verifier is not active',
      );
    });

    it('allows decisions again after reactivation', () => {
      const [verifier] = VerifierAggregate.create('V', 'VERIFIER');
      verifier.deactivate();
      verifier.activate();

      expect(() =>
        verifier.recordVerification('org-1', 'DONOR', true),
      ).not.toThrow();
    });
  });

  describe('activate()/deactivate()', () => {
    it('flips the active flag both ways', () => {
      const [verifier] = VerifierAggregate.create('V', 'VERIFIER');
      verifier.deactivate();
      expect(verifier.active).toBe(false);
      verifier.activate();
      expect(verifier.active).toBe(true);
    });

    it('emits no event on state change (Step 4 gap)', () => {
      const [verifier] = VerifierAggregate.create('V', 'VERIFIER');
      expectNoEventEmitted(verifier.deactivate());
    });
  });

  describe('permission management', () => {
    it('addPermission is idempotent', () => {
      const [verifier] = VerifierAggregate.create('V', 'VERIFIER', ['a']);
      verifier.addPermission('b');
      verifier.addPermission('b');
      expect(verifier.permissions).toEqual(['a', 'b']);
    });

    it('removePermission drops only the named entry and tolerates absence', () => {
      const [verifier] = VerifierAggregate.create('V', 'VERIFIER', [
        'a',
        'b',
        'c',
      ]);
      verifier.removePermission('b');
      verifier.removePermission('missing');
      expect(verifier.permissions).toEqual(['a', 'c']);
    });
  });
});

describe('VerifierAuditEntry (trust audit entity)', () => {
  it('is a plain record — shaped for the audit subscriber (FR-CC-01)', () => {
    const entry = new VerifierAuditEntry();
    entry.id = 'audit-1';
    entry.verifierId = 'v-1';
    entry.action = 'ORGANIZATION_VERIFIED';
    entry.entityType = 'RECIPIENT';
    entry.entityId = 'org-1';
    entry.performedAt = new Date();
    entry.notes = 'ok';
    entry.performedBy = 'v-1';

    expect(entry.action).toBe('ORGANIZATION_VERIFIED');
    expect(entry.notes).toBe('ok');
  });
});

describe('VerificationStatus (value object enum)', () => {
  it('exposes the trust vocabulary', () => {
    expect(Object.values(VerificationStatus)).toEqual([
      'PENDING',
      'VERIFIED',
      'REJECTED',
      'SUSPENDED',
    ]);
  });
});

describe('TrustValidationService.validateVerification()', () => {
  it('accepts a fully specified decision', () => {
    expect(() =>
      TrustValidationService.validateVerification('v-1', 'org-1', 'DONOR'),
    ).not.toThrow();
  });

  it.each([undefined, null, '', '   '])('rejects blank verifierId %p', (id) => {
    expect(() =>
      TrustValidationService.validateVerification(id as string, 'org-1', 'DONOR'),
    ).toThrow('Verifier ID is required');
  });

  it.each([undefined, null, '', '   '])('rejects blank organizationId %p', (id) => {
    expect(() =>
      TrustValidationService.validateVerification('v-1', id as string, 'DONOR'),
    ).toThrow('Organization ID is required');
  });

  it.each([undefined, null, '', '   '])('rejects blank organizationType %p', (t) => {
    expect(() =>
      TrustValidationService.validateVerification('v-1', 'org-1', t as string),
    ).toThrow('Organization type is required');
  });
});
