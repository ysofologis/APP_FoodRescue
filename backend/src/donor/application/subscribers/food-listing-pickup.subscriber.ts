import { Injectable } from '@nestjs/common';
import { EventsHandler, IEventHandler, EventBus } from '@nestjs/cqrs';

import { PickupConfirmedEvent } from '../../../logistics/domain/events/pickup-confirmed.event';
import { FoodListingRepository } from '../../domain/repositories/food-listing.repository';

/**
 * Updates food listings when the logistics context confirms that a
 * distribution run has picked them up.
 *
 * Step 4: the donor-side ListingPickedUpEvent returned by the domain
 * transition is now published too (event-less-transition fix), so the
 * per-listing handover trail reaches audit/analytics consumers.
 */
@Injectable()
@EventsHandler(PickupConfirmedEvent)
export class FoodListingPickupSubscriber
  implements IEventHandler<PickupConfirmedEvent>
{
  constructor(
    private readonly listings: FoodListingRepository,
    private readonly events: EventBus,
  ) {}

  async handle(event: PickupConfirmedEvent): Promise<void> {
    for (const listingId of event.listingIds) {
      const listing = await this.listings.findById(listingId);
      if (!listing) {
        throw new Error(`Food listing not found: ${listingId}`);
      }

      if (listing.status === 'PICKED_UP') {
        continue;
      }

      const [, pickedUp] = listing.confirmPickup(event.pickedUpAt);
      await this.listings.save(listing);
      this.events.publish(pickedUp as object);
    }
  }
}
