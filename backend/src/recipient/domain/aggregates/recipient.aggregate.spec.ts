import 'reflect-metadata';

import { RecipientAggregate } from './recipient.aggregate';
import { RecipientCreatedEvent } from '../events/recipient-created.event';
import { RecipientVerifiedEvent } from '../events/recipient-verified.event';
import { expectEvent } from '../../../shared/kernel/domain-event-test-utils';

/**
 * Unit tests for the RecipientAggregate (recipient context).
 *
 * Invariants covered (USER-TASK FR-RM-01, BR-02/BR-03):
 *  - create() starts PENDING with reliability 0 and emits
 *    RecipientCreatedEvent.
 *  - verify() transitions to VERIFIED, rejects double verification, and
 *    returns RecipientVerifiedEvent.
 *  - suspend() transitions to SUSPENDED and rejects double suspension.
 *  - updateReliability() enforces the 0..100 range.
 */

describe('RecipientAggregate (recipient context)', () => {
  describe('create()', () => {
    it('registers a recipient as PENDING with reliability 0', () => {
      const [recipient, event] = RecipientAggregate.create(
        'Hope Shelter',
        'SHELTER',
        'hello@hope.example.test',
        'LEGAL-77',
        '+30 690 000 0000',
        'Thessaloniki',
      );

      expect(recipient.id).toMatch(/^[0-9a-f-]{36}$/i);
      expect(recipient.name).toBe('Hope Shelter');
      expect(recipient.orgType).toBe('SHELTER');
      expect(recipient.contactEmail).toBe('hello@hope.example.test');
      expect(recipient.legalDocsRef).toBe('LEGAL-77');
      expect(recipient.status).toBe('PENDING');
      expect(recipient.reliabilityScore).toBe(0);
      // Step 4 (FR-RM-02): the factory now initialises the declared
      // preference collections (empty unless provided) so matching has
      // deterministic input; capacity is an empty object by default.
      expect(recipient.dietaryRestrictions).toEqual([]);
      expect(recipient.capacity).toEqual({});
      expect(recipient.preferredCategories).toEqual([]);
    });

    it('stores declared preferences when provided (FR-RM-02, Step 4)', () => {
      const [recipient] = RecipientAggregate.create(
        'Full Kitchen',
        'COMMUNITY_KITCHEN',
        'full@k.example.test',
        undefined,
        undefined,
        undefined,
        ['NO_PORK'],
        ['BAKERY', 'PRODUCE'],
        { needLevel: 80 },
      );
      expect(recipient.dietaryRestrictions).toEqual(['NO_PORK']);
      expect(recipient.preferredCategories).toEqual(['BAKERY', 'PRODUCE']);
      expect(recipient.capacity).toEqual({ needLevel: 80 });
    });

    it('returns a RecipientCreatedEvent', () => {
      const [recipient, event] = RecipientAggregate.create(
        'Kitchen K',
        'COMMUNITY_KITCHEN',
        'k@k.example.test',
      );
      expectEvent(event, RecipientCreatedEvent);
      expect(event.recipientId).toBe(recipient.id);
      expect(event.name).toBe('Kitchen K');
      expect(event.orgType).toBe('COMMUNITY_KITCHEN');
    });
  });

  describe('verify()', () => {
    it('PENDING -> VERIFIED and returns RecipientVerifiedEvent', () => {
      const [recipient] = RecipientAggregate.create(
        'S',
        'SHELTER',
        's@s.example.test',
      );

      const [returned, event] = recipient.verify();

      expect(returned).toBe(recipient);
      expect(recipient.status).toBe('VERIFIED');
      expectEvent(event, RecipientVerifiedEvent);
      expect(event.recipientId).toBe(recipient.id);
      expect(event.name).toBe('S');
    });

    it('rejects double verification', () => {
      const [recipient] = RecipientAggregate.create(
        'S',
        'SHELTER',
        's@s.example.test',
      );
      recipient.verify();
      expect(() => recipient.verify()).toThrow('Recipient is already verified');
    });
  });

  describe('suspend()', () => {
    it('transitions to SUSPENDED from PENDING or VERIFIED', () => {
      const [a] = RecipientAggregate.create('A', 'NGO', 'a@a.example.test');
      a.suspend('fraud suspicion');
      expect(a.status).toBe('SUSPENDED');

      const [b] = RecipientAggregate.create('B', 'NGO', 'b@b.example.test');
      b.verify();
      b.suspend('safety breach');
      expect(b.status).toBe('SUSPENDED');
    });

    it('rejects suspending an already suspended recipient', () => {
      const [r] = RecipientAggregate.create('R', 'NGO', 'r@r.example.test');
      r.suspend('one');
      expect(() => r.suspend('two')).toThrow('Recipient is already suspended');
    });

    it('ignores the reason argument (finding: reason is not persisted, unlike Donor)', () => {
      const [r] = RecipientAggregate.create('R', 'NGO', 'r@r.example.test');
      r.suspend('documented reason');
      // No metadata field exists on RecipientAggregate to carry it today.
      expect((r as unknown as Record<string, unknown>)['metadata']).toBeUndefined();
    });
  });

  describe('updateReliability()', () => {
    it.each([0, 55, 100])('accepts score %p', (score) => {
      const [r] = RecipientAggregate.create('R', 'NGO', 'r@r.example.test');
      r.updateReliability(score);
      expect(r.reliabilityScore).toBe(score);
    });

    it.each([-1, 101, 1000])('rejects out-of-range score %p', (score) => {
      const [r] = RecipientAggregate.create('R', 'NGO', 'r@r.example.test');
      expect(() => r.updateReliability(score)).toThrow(
        'Reliability score must be between 0 and 100',
      );
    });
  });
});
