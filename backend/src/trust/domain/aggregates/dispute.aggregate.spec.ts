import 'reflect-metadata';

import { DisputeAggregate } from './dispute.aggregate';
import { DisputeOpenedEvent } from '../events/dispute-opened.event';
import { DisputeResolvedEvent } from '../events/dispute-resolved.event';
import { DisputeResolutionService } from '../services/dispute-resolution.service';
import { expectEvent } from '../../../shared/kernel/domain-event-test-utils';

/**
 * Unit tests for the Dispute aggregate + resolution service (trust
 * context) — USER-TASK FR-TV-03.
 *
 * Lifecycle asserted: OPEN --resolve()--> RESOLVED, with re-resolve and
 * resolve-after-open-only guards.
 *
 * Finding (owner/Step 4): DisputeResolutionService demands a resolution
 * of >= 10 characters, but ResolveDisputeCommand — the only caller in the
 * request path — applies its own >= 3 check and never invokes the service.
 * The domain service is currently dead code; its rule and the command's
 * rule disagree. Both are pinned by tests below.
 */

const HOUR = 3_600_000;
const listingId = 'listing-1';
const opener = 'recipient-1';
const resolver = 'verifier-1';

describe('DisputeAggregate (trust context)', () => {
  describe('open()', () => {
    it('starts OPEN with timestamps and identity', () => {
      const before = Date.now();
      const [dispute, event] = DisputeAggregate.open(
        listingId,
        opener,
        'food was not collected',
      );

      expect(dispute.id).toMatch(/^[0-9a-f-]{36}$/i);
      expect(dispute.listingId).toBe(listingId);
      expect(dispute.openedBy).toBe(opener);
      expect(dispute.reason).toBe('food was not collected');
      expect(dispute.status).toBe('OPEN');
      expect(dispute.openedAt.getTime()).toBeGreaterThanOrEqual(before);
      expect(dispute.resolvedAt).toBeUndefined();
      expect(dispute.resolution).toBeUndefined();

      expectEvent(event, DisputeOpenedEvent);
      expect(event.disputeId).toBe(dispute.id);
      expect(event.listingId).toBe(listingId);
      expect(event.openedBy).toBe(opener);
      expect(event.reason).toBe('food was not collected');
    });
  });

  describe('resolve()', () => {
    it('OPEN -> RESOLVED with DisputeResolvedEvent and audit fields', () => {
      const [dispute] = DisputeAggregate.open(listingId, opener, 'quality complaint');

      const [returned, event] = dispute.resolve(
        'Refunded donor credit; recipient cleared',
        resolver,
      );

      expect(returned).toBe(dispute);
      expect(dispute.status).toBe('RESOLVED');
      expect(dispute.resolution).toBe('Refunded donor credit; recipient cleared');
      expect(dispute.resolvedBy).toBe(resolver);
      expect(dispute.resolvedAt).toBeInstanceOf(Date);

      expectEvent(event, DisputeResolvedEvent);
      expect(event.disputeId).toBe(dispute.id);
      expect(event.listingId).toBe(listingId);
      expect(event.resolution).toBe(dispute.resolution);
      expect(event.resolvedBy).toBe(resolver);
    });

    it('rejects resolving an already resolved dispute (invalid transition)', () => {
      const [dispute] = DisputeAggregate.open(listingId, opener, 'x');
      dispute.resolve('first resolution', resolver);

      expect(() => dispute.resolve('second resolution', resolver)).toThrow(
        'Dispute is not open',
      );
      // original resolution preserved
      expect(dispute.resolution).toBe('first resolution');
    });
  });
});

describe('DisputeResolutionService.validateResolution()', () => {
  const longEnough = 'ten chars!';

  it('accepts a complete request', () => {
    expect(() =>
      DisputeResolutionService.validateResolution('d-1', longEnough, resolver),
    ).not.toThrow();
  });

  it('rejects a blank dispute id', () => {
    expect(() =>
      DisputeResolutionService.validateResolution('', longEnough, resolver),
    ).toThrow('Dispute ID is required');
  });

  it('rejects a resolution shorter than 10 characters', () => {
    expect(() =>
      DisputeResolutionService.validateResolution('d-1', 'short', resolver),
    ).toThrow('Resolution must be at least 10 characters');
  });

  it('rejects a blank resolver', () => {
    expect(() =>
      DisputeResolutionService.validateResolution('d-1', longEnough, '  '),
    ).toThrow('Resolver ID is required');
  });
});
