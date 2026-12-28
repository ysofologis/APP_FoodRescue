/**
 * Step 4 (FR-RM-03/FR-RM-05, BR-02): configurable matching priority
 * policy — recipient context domain service.
 *
 * USER-TASK FR-RM-05 names four inputs: organization type
 * (shelter > community kitchen), historical reliability, current need
 * level, distance. This policy computes a bounded priority score
 * (0..100) as a weighted sum of normalised factors, with weights and
 * org-type ranks injectable so the demo can be tuned without touching
 * the aggregate:
 *
 *   score = w.orgType  * rankFactor(recipient.orgType)
 *         + w.reliability * (reliabilityScore / 100)
 *         + w.need        * (needLevel / 100)          [capacity.needLevel, default 50]
 *         + w.distance    * distanceFactor(distanceKm) [1 - clamp(km / maxKm)]
 *
 * Demo-scope limits (docs/STEP4-DOMAIN-GAPS-REPORT.md):
 *  - distanceKm is an INPUT. Addresses are free-text strings in both
 *    donor listings and recipients; geocoding/routing is deliberately
 *    out of scope, so callers that cannot compute a distance pass
 *    undefined, which neutralises the distance factor (weight is
 *    redistributed proportionally to the remaining factors).
 *  - needLevel is read from the existing capacity JSON blob
 *    (capacity.needLevel, 0..100, default 50) — no new persisted column.
 *
 * Ranking is deterministic: score desc → reliability desc →
 * candidateId asc, so ties never depend on iteration order.
 */

export interface PrioritizedCandidate {
  recipientId: string;
  orgType: string;
  reliabilityScore: number;
  needLevel?: number;
  /** Straight-line km from recipient to the listing, when computable. */
  distanceKm?: number;
}

export interface PriorityWeights {
  orgType: number;
  reliability: number;
  need: number;
  distance: number;
}

export interface PriorityPolicyConfig {
  weights?: Partial<PriorityWeights>;
  /** Higher rank = more urgent; org types absent default to min rank. */
  orgTypeRanks?: Record<string, number>;
  /** Distance at which the distance factor reaches 0. */
  maxDistanceKm?: number;
}

export const DEFAULT_WEIGHTS: PriorityWeights = {
  orgType: 40,
  reliability: 25,
  need: 20,
  distance: 15,
};

export const DEFAULT_ORG_TYPE_RANKS: Record<string, number> = {
  SHELTER: 3,
  COMMUNITY_KITCHEN: 2,
  FOOD_BANK: 2,
  OTHER: 1,
};

export const DEFAULT_MAX_DISTANCE_KM = 50;

export class MatchingPriorityPolicy {
  readonly weights: PriorityWeights;
  readonly orgTypeRanks: Record<string, number>;
  readonly maxDistanceKm: number;

  constructor(config: PriorityPolicyConfig = {}) {
    this.weights = { ...DEFAULT_WEIGHTS, ...(config.weights ?? {}) };
    for (const [k, v] of Object.entries(this.weights)) {
      if (!Number.isFinite(v) || v < 0) {
        throw new Error(`Invalid priority weight ${k}: ${v}`);
      }
    }
    if (this.totalWeight <= 0) {
      throw new Error('At least one priority weight must be positive');
    }
    this.orgTypeRanks = {
      ...DEFAULT_ORG_TYPE_RANKS,
      ...(config.orgTypeRanks ?? {}),
    };
    this.maxDistanceKm =
      config.maxDistanceKm && config.maxDistanceKm > 0
        ? config.maxDistanceKm
        : DEFAULT_MAX_DISTANCE_KM;
  }

  private get totalWeight(): number {
    const w = this.weights;
    return w.orgType + w.reliability + w.need + w.distance;
  }

  /**
   * Bounded 0..100 priority score. When distance is unknown the
   * distance weight is dropped and the remaining factors are
   * renormalised over their own total, so absence of a geocode never
   * silently advantages or disadvantages a candidate.
   */
  score(candidate: PrioritizedCandidate): number {
    if (
      !Number.isFinite(candidate.reliabilityScore) ||
      candidate.reliabilityScore < 0 ||
      candidate.reliabilityScore > 100
    ) {
      throw new Error(
        `reliabilityScore must be within 0..100: ${candidate.reliabilityScore}`,
      );
    }
    const need = candidate.needLevel ?? 50;
    if (!Number.isFinite(need) || need < 0 || need > 100) {
      throw new Error(`needLevel must be within 0..100: ${need}`);
    }

    const ranks = Object.values(this.orgTypeRanks);
    const minRank = Math.min(...ranks);
    const maxRank = Math.max(...ranks);
    const rank = this.orgTypeRanks[candidate.orgType] ?? minRank;
    const orgFactor =
      maxRank === minRank ? 1 : (rank - minRank) / (maxRank - minRank);

    const reliabilityFactor = candidate.reliabilityScore / 100;
    const needFactor = need / 100;

    let weighted: number;
    let weightTotal: number;
    if (candidate.distanceKm === undefined) {
      weighted =
        this.weights.orgType * orgFactor +
        this.weights.reliability * reliabilityFactor +
        this.weights.need * needFactor;
      weightTotal =
        this.weights.orgType + this.weights.reliability + this.weights.need;
    } else {
      const d = Math.max(0, candidate.distanceKm);
      const distanceFactor = Math.max(0, 1 - d / this.maxDistanceKm);
      weighted =
        this.weights.orgType * orgFactor +
        this.weights.reliability * reliabilityFactor +
        this.weights.need * needFactor +
        this.weights.distance * distanceFactor;
      weightTotal = this.totalWeight;
    }
    if (weightTotal <= 0) return 0;
    return Math.round((weighted / weightTotal) * 100 * 100) / 100;
  }

  /** Deterministic priority order (score desc → reliability desc → id asc). */
  rank(candidates: PrioritizedCandidate[]): PrioritizedCandidate[] {
    const scored = [...candidates];
    scored.sort((a, b) => {
      const diff = this.score(b) - this.score(a);
      if (diff !== 0) return diff;
      if (b.reliabilityScore !== a.reliabilityScore) {
        return b.reliabilityScore - a.reliabilityScore;
      }
      return a.recipientId < b.recipientId ? -1 : a.recipientId > b.recipientId ? 1 : 0;
    });
    return scored;
  }
}
