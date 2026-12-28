import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { RunPartyReadPort } from '../../application/ports/run-party-read.port';
// Cross-context read: the listing aggregate lives in the donor context.
// This adapter is the only place logistics touches donor entities, and
// it reads ownership columns only (never mutates the foreign aggregate),
// so the donor model stays owned by donor.
import { FoodListing } from '../../../donor/domain/aggregates/food-listing.aggregate';

/**
 * ACL adapter for two-sided run confirmation (FR-LT-04, BR-03):
 *  - pickup   = the DONOR confirms handover of their own listings;
 *  - delivery = the RECIPIENT (or the assigned driver) confirms receipt.
 */
@Injectable()
export class LogisticsRunPartyReadAdapter implements RunPartyReadPort {
  constructor(
    @InjectRepository(FoodListing)
    private readonly listings: Repository<FoodListing>,
  ) {}

  async donorOwnsAllListings(
    listingIds: string[],
    donorId: string,
  ): Promise<boolean> {
    if (listingIds.length === 0) return false;
    for (const id of listingIds) {
      const listing = await this.listings.findOne({ where: { id } });
      if (!listing || listing.donorId !== donorId) return false;
    }
    return true;
  }

  async recipientClaimedAnyListing(
    listingIds: string[],
    recipientId: string,
  ): Promise<boolean> {
    for (const id of listingIds) {
      const listing = await this.listings.findOne({ where: { id } });
      if (listing && listing.claimedBy === recipientId) return true;
    }
    return false;
  }
}
