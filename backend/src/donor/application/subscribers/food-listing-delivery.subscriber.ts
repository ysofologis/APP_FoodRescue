import { Injectable } from '@nestjs/common';
import { EventsHandler, IEventHandler, EventBus } from '@nestjs/cqrs';

import { DeliveryCompletedEvent } from '../../../logistics/domain/events/delivery-completed.event';
import { FoodListingRepository } from '../../domain/repositories/food-listing.repository';

/**
 * Completes food listings when the logistics context confirms delivery.
 *
 * Step 4: publishes the donor-side ListingDistributedEvent emitted by
 * the domain transition (event-less-transition fix).
 */
@Injectable()
@EventsHandler(DeliveryCompletedEvent)
export class FoodListingDeliverySubscriber
  implements IEventHandler<DeliveryCompletedEvent>
{
  constructor(
    private readonly listings: FoodListingRepository,
    private readonly events: EventBus,
  ) {}

  async handle(event: DeliveryCompletedEvent): Promise<void> {
    for (const listingId of event.listingIds) {
      const listing = await this.listings.findById(listingId);
      if (!listing) {
        throw new Error(`Food listing not found: ${listingId}`);
      }

      if (listing.status === 'DISTRIBUTED') {
        continue;
      }

      const [, distributed] = listing.completeDistribution(event.deliveredAt);
      await this.listings.save(listing);
      this.events.publish(distributed as object);
    }
  }
}
