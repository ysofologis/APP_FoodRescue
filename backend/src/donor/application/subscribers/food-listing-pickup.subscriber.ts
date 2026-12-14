import { Injectable } from '@nestjs/common';
import { EventsHandler, IEventHandler } from '@nestjs/cqrs';

import { PickupConfirmedEvent } from '../../../logistics/domain/events/pickup-confirmed.event';
import { FoodListingRepository } from '../../domain/repositories/food-listing.repository';

/**
 * Updates food listings when the logistics context confirms that a
 * distribution run has picked them up.
 */
@Injectable()
@EventsHandler(PickupConfirmedEvent)
export class FoodListingPickupSubscriber
  implements IEventHandler<PickupConfirmedEvent>
{
  constructor(private readonly listings: FoodListingRepository) {}

  async handle(event: PickupConfirmedEvent): Promise<void> {
    for (const listingId of event.listingIds) {
      const listing = await this.listings.findById(listingId);
      if (!listing) {
        throw new Error(`Food listing not found: ${listingId}`);
      }

      if (listing.status === 'PICKED_UP') {
        continue;
      }

      listing.confirmPickup();
      await this.listings.save(listing);
    }
  }
}
