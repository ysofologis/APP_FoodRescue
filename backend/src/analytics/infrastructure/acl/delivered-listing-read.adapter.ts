import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import {
  DeliveredListingInfo,
  DeliveredListingReadPort,
} from '../../application/ports/delivered-listing-read.port';
// Cross-context read: the listing aggregate lives in the donor context.
// This adapter reads ownership/quantity columns only (never mutates the
// foreign aggregate) — same containment rule as the logistics
// RunPartyRead adapter — so the donor model stays owned by donor.
import { FoodListing } from '../../../donor/domain/aggregates/food-listing.aggregate';

@Injectable()
export class AnalyticsDeliveredListingReadAdapter
  implements DeliveredListingReadPort
{
  constructor(
    @InjectRepository(FoodListing)
    private readonly listings: Repository<FoodListing>,
  ) {}

  async findByIds(listingIds: string[]): Promise<DeliveredListingInfo[]> {
    if (listingIds.length === 0) return [];
    const rows = await this.listings.find({
      where: { id: In(listingIds) },
    });
    return rows.map((l) => ({
      listingId: l.id,
      donorId: l.donorId,
      recipientId: l.claimedBy,
      quantityValue: Number((l.quantity as { value?: number })?.value ?? 0),
      quantityUnit: String((l.quantity as { unit?: string })?.unit ?? ''),
    }));
  }
}
