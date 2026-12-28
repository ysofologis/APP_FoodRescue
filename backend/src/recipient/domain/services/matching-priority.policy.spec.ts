import 'reflect-metadata';

import {
  MatchingPriorityPolicy,
  PrioritizedCandidate,
} from './matching-priority.policy';

/**
 * Unit tests for the FR-RM-05 priority scoring policy (Step 4).
 * Pins: org-type ranking (shelter > community kitchen), reliability,
 * need level, distance factor, neutralisation when distance is unknown,
 * configurability, and deterministic tie-breaking.
 */

const cand = (
  overrides: Partial<PrioritizedCandidate> & { recipientId: string },
): PrioritizedCandidate => ({
  orgType: 'OTHER',
  reliabilityScore: 0,
  needLevel: 0,
  ...overrides,
});

describe('MatchingPriorityPolicy.score() (FR-RM-05)', () => {
  const policy = new MatchingPriorityPolicy();

  it('ranks a shelter above a community kitchen above other orgs when all else is equal', () => {
    const shelter = policy.score(cand({ recipientId: 'a', orgType: 'SHELTER' }));
    const kitchen = policy.score(
      cand({ recipientId: 'b', orgType: 'COMMUNITY_KITCHEN' }),
    );
    const other = policy.score(cand({ recipientId: 'c', orgType: 'OTHER' }));
    expect(shelter).toBeGreaterThan(kitchen);
    expect(kitchen).toBeGreaterThan(other);
  });

  it('higher reliability and higher need raise the score', () => {
    const lo = policy.score(
      cand({ recipientId: 'a', orgType: 'SHELTER', reliabilityScore: 10, needLevel: 20 }),
    );
    const hi = policy.score(
      cand({ recipientId: 'b', orgType: 'SHELTER', reliabilityScore: 90, needLevel: 80 }),
    );
    expect(hi).toBeGreaterThan(lo);
  });

  it('closer distance scores higher; beyond maxDistance all collapse to zero factor', () => {
    const near = policy.score(cand({ recipientId: 'a', distanceKm: 2 }));
    const mid = policy.score(cand({ recipientId: 'b', distanceKm: 25 }));
    const far = policy.score(cand({ recipientId: 'c', distanceKm: 45 }));
    const beyond = policy.score(cand({ recipientId: 'd', distanceKm: 500 }));
    expect(near).toBeGreaterThan(mid);
    expect(mid).toBeGreaterThan(far);
    expect(far).toBeGreaterThan(beyond);
    // distances past the max all get the same zero contribution
    expect(policy.score(cand({ recipientId: 'e', distanceKm: 51 }))).toBe(
      policy.score(cand({ recipientId: 'f', distanceKm: 1000 })),
    );
    // negative distances clamp to best-case 0 km
    expect(policy.score(cand({ recipientId: 'g', distanceKm: -5 }))).toBe(
      policy.score(cand({ recipientId: 'h', distanceKm: 0 })),
    );
  });

  it('unknown distance renormalises: org/reliability/need only, still comparable', () => {
    const unknown = policy.score(cand({ recipientId: 'a', orgType: 'SHELTER' }));
    const allZeroDistance = policy.score(
      cand({ recipientId: 'a', orgType: 'SHELTER', distanceKm: 10_000 }),
    );
    // a shelter beyond max distance must not outrank the same shelter
    // with unknown location — both drop the distance term's contribution
    expect(unknown).toBeGreaterThan(allZeroDistance);
    // and score stays bounded 0..100
    expect(unknown).toBeGreaterThanOrEqual(0);
    expect(unknown).toBeLessThanOrEqual(100);
  });

  it('respects custom weights (configurability)', () => {
    const distanceOnly = new MatchingPriorityPolicy({
      weights: { orgType: 0, reliability: 0, need: 0, distance: 100 },
    });
    const near = distanceOnly.score(cand({ recipientId: 'a', distanceKm: 1 }));
    const far = distanceOnly.score(cand({ recipientId: 'b', distanceKm: 40 }));
    expect(near).toBeGreaterThan(far);

    // org type irrelevant when weighted 0
    const s = distanceOnly.score(cand({ recipientId: 'c', orgType: 'SHELTER', distanceKm: 1 }));
    const o = distanceOnly.score(cand({ recipientId: 'd', orgType: 'OTHER', distanceKm: 1 }));
    expect(s).toBe(o);
  });

  it('rejects invalid weights and out-of-range inputs', () => {
    expect(
      () => new MatchingPriorityPolicy({ weights: { orgType: -1 } }),
    ).toThrow('Invalid priority weight orgType');
    expect(
      () =>
        new MatchingPriorityPolicy({
          weights: { orgType: 0, reliability: 0, need: 0, distance: 0 },
        }),
    ).toThrow('At least one priority weight must be positive');
    expect(() =>
      policy.score(cand({ recipientId: 'a', reliabilityScore: 101 })),
    ).toThrow('reliabilityScore must be within 0..100');
    expect(() => policy.score(cand({ recipientId: 'a', needLevel: 101 }))).toThrow(
      'needLevel must be within 0..100',
    );
  });
});

describe('MatchingPriorityPolicy.rank() — ordering + tie-breakers (FR-RM-02/BR-02)', () => {
  const policy = new MatchingPriorityPolicy();

  it('sorts by score descending', () => {
    const ranked = policy.rank([
      cand({ recipientId: 'low', orgType: 'OTHER', reliabilityScore: 0 }),
      cand({ recipientId: 'high', orgType: 'SHELTER', reliabilityScore: 100, needLevel: 100 }),
      cand({ recipientId: 'mid', orgType: 'COMMUNITY_KITCHEN', reliabilityScore: 50, needLevel: 50 }),
    ]);
    expect(ranked.map((c) => c.recipientId)).toEqual(['high', 'mid', 'low']);
  });

  it('breaks score ties by reliability, then recipientId (deterministic)', () => {
    const tied = [
      cand({ recipientId: 'r-z', orgType: 'SHELTER', reliabilityScore: 40 }),
      cand({ recipientId: 'r-a', orgType: 'SHELTER', reliabilityScore: 40 }),
      cand({ recipientId: 'r-m', orgType: 'SHELTER', reliabilityScore: 60 }),
    ];
    const ranked = policy.rank(tied);
    expect(ranked.map((c) => c.recipientId)).toEqual(['r-m', 'r-a', 'r-z']);

    // stable across input order permutations
    const permuted = policy.rank([...tied].reverse());
    expect(permuted.map((c) => c.recipientId)).toEqual(['r-m', 'r-a', 'r-z']);
  });
});
