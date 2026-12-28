import { QueryHandler, IQueryHandler } from '@nestjs/cqrs';
import { Injectable, NotFoundException } from '@nestjs/common';

import { RecipientRepository } from '../../domain/repositories/recipient.repository';
import { MatchingPriorityPolicy } from '../../domain/services/matching-priority.policy';
import { WaitlistTargetReadPort } from '../ports/waitlist-target-read.port';

export class GetMatchingListingsQuery {
  constructor(public readonly recipientId: string) {}
}

export interface ListingSuggestion {
  listingId: string;
  title: string;
  category: string;
  pickupWindowEnd: string;
  /** Priority score of the asking recipient for this listing. */
  score: number;
  /** True when the recipient's declared categories include the listing's. */
  categoryMatch: boolean;
}

/**
 * Step 4 (FR-RM-03, reduced/documented scope): priority-sorted listing
 * suggestions for a verified recipient — the milestone's explicitly
 * allowed subset ("priority-sorted suggestions only").
 *
 * Factors actually available in the demo: organization type,
 * reliability and need level feed MatchingPriorityPolicy (FR-RM-05);
 * declared preferredCategories add a category-affinity bonus; distance
 * is neutralised (free-text addresses, no geocoder — see report).
 *
 * An UNVERIFIED recipient gets no suggestions: the same trust rule that
 * blocks claiming (FR-RM-01/BR-02/BR-03) gates matching, enforced here
 * in the use-case, not only at the guard.
 */
@Injectable()
@QueryHandler(GetMatchingListingsQuery)
export class GetMatchingListingsQueryHandler
  implements IQueryHandler<GetMatchingListingsQuery, ListingSuggestion[]>
{
  constructor(
    private readonly recipients: RecipientRepository,
    private readonly targetListings: WaitlistTargetReadPort,
    private readonly policy: MatchingPriorityPolicy,
  ) {}

  async execute(query: GetMatchingListingsQuery): Promise<ListingSuggestion[]> {
    const recipient = await this.recipients.findById(query.recipientId);
    if (!recipient) {
      throw new NotFoundException(`Recipient not found: ${query.recipientId}`);
    }
    if (recipient.status !== 'VERIFIED') {
      // Matching is a privilege of verified organizations (BR-02/BR-03).
      return [];
    }

    const listings = await this.targetListings.findAvailable();
    const preferred = new Set(recipient.preferredCategories ?? []);
    const baseScore = this.policy.score({
      recipientId: recipient.id,
      orgType: recipient.orgType,
      reliabilityScore: Number(recipient.reliabilityScore) || 0,
      needLevel: this.needLevelOf(recipient.capacity),
    });

    return listings
      .map((l) => {
        const categoryMatch = preferred.size === 0 || preferred.has(l.category);
        return {
          listingId: l.id,
          title: l.title,
          category: l.category,
          pickupWindowEnd: l.pickupWindowEnd.toISOString(),
          // Category affinity is a bounded bonus on top of the org-level
          // priority: +10 when the recipient asked for this category.
          score: Math.round((baseScore + (categoryMatch ? 10 : 0)) * 100) / 100,
          categoryMatch,
        };
      })
      .sort(
        (a, b) =>
          b.score - a.score ||
          a.pickupWindowEnd.localeCompare(b.pickupWindowEnd) ||
          (a.listingId < b.listingId ? -1 : 1),
      );
  }

  private needLevelOf(capacity: Record<string, unknown> | undefined): number {
    const raw = capacity?.['needLevel'];
    const n = typeof raw === 'number' ? raw : Number(raw);
    if (!Number.isFinite(n) || n < 0 || n > 100) return 50;
    return n;
  }
}
