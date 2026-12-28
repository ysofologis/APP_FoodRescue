import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  WaitlistTargetListing,
  WaitlistTargetReadPort,
} from '../../application/ports/waitlist-target-read.port';
// Cross-context read-only access, same containment rule as the logistics
// RunPartyReadPort adapter: the recipient context never mutates donor
// aggregates; FoodListing is registered via forFeature purely to read
// availability columns (module graph stays acyclic).
import { FoodListing } from '../../../donor/domain/aggregates/food-listing.aggregate';

@Injectable()
export class RecipientWaitlistTargetReadAdapter implements WaitlistTargetReadPort {
  constructor(
    @InjectRepository(FoodListing)
    private readonly listings: Repository<FoodListing>,
  ) {}

  async findById(listingId: string): Promise<WaitlistTargetListing | null> {
    const l = await this.listings.findOne({ where: { id: listingId } });
    return l ? this.toView(l) : null;
  }

  async findAvailable(): Promise<WaitlistTargetListing[]> {
    const rows = await this.listings.find({
      where: { status: 'AVAILABLE' },
      order: { pickupWindowEnd: 'ASC' },
    });
    return rows.map((l) => this.toView(l));
  }

  private toView(l: FoodListing): WaitlistTargetListing {
    return {
      id: l.id,
      title: l.title,
      status: l.status,
      pickupWindowEnd: l.pickupWindowEnd,
      category: String(l.category),
    };
  }
}
