import { Inject, Injectable, Logger } from '@nestjs/common';
import { EventsHandler, IEventHandler, EventBus } from '@nestjs/cqrs';

import { DeliveryCompletedEvent } from '../../../logistics/domain/events/delivery-completed.event';
import { ImpactMetricAggregate } from '../../domain/aggregates/impact-metric.aggregate';
import { ImpactRecordedEvent } from '../../domain/events/impact-recorded.event';
import { ImpactMetricRepository } from '../../domain/repositories/impact-metric.repository';
import {
  DeliveredListingReadPort,
} from '../ports/delivered-listing-read.port';

/**
 * Step 4 (BR-05, FR-IA-01, closes the Step 2 "delivery→impact" gap):
 * logistics confirms receipt → analytics records the impact
 * automatically instead of relying on an explicit POST /api/impact.
 *
 * Per delivered listing: reads donor-side quantity through the ACL
 * port, derives meals/CO₂ from kg inside the analytics domain
 * (ImpactMetricAggregate.fromDeliveredKg), persists one metric per
 * listing, and publishes ImpactRecordedEvent for downstream audit/
 * analytics consumers.
 *
 * Demo-scope notes (docs/STEP4-DOMAIN-GAPS-REPORT.md): quantities are
 * recorded by donors in mixed units; only 'kg' contributes to
 * kg-derived impact (other units are skipped and logged — the explicit
 * backfill endpoint remains available for them). No cross-process
 * idempotency key exists yet (in-process EventBus); a run's delivery
 * event fires exactly once on the SCHEDULED→IN_TRANSIT→DELIVERED
 * transition, so re-delivery double counting is guarded by the
 * DistributionRun aggregate itself.
 */
@Injectable()
@EventsHandler(DeliveryCompletedEvent)
export class DeliveryImpactSubscriber
  implements IEventHandler<DeliveryCompletedEvent>
{
  private readonly logger = new Logger(DeliveryImpactSubscriber.name);

  constructor(
    @Inject(ImpactMetricRepository)
    private readonly metrics: ImpactMetricRepository,
    @Inject(DeliveredListingReadPort)
    private readonly listings: DeliveredListingReadPort,
    @Inject(EventBus)
    private readonly events: EventBus,
  ) {}

  async handle(event: DeliveryCompletedEvent): Promise<void> {
    const infos = await this.listings.findByIds(event.listingIds);

    for (const info of infos) {
      if (!info.recipientId) {
        this.logger.warn(
          `Delivered listing ${info.listingId} has no claiming recipient; impact not auto-recorded`,
        );
        continue;
      }
      if (info.quantityUnit.toLowerCase() !== 'kg') {
        this.logger.log(
          `Listing ${info.listingId} quantity unit '${info.quantityUnit}' is not kg; skipping kg-derived impact (use POST /api/impact backfill)`,
        );
        continue;
      }
      if (!(info.quantityValue > 0)) {
        this.logger.warn(
          `Listing ${info.listingId} has non-positive quantity; skipping impact`,
        );
        continue;
      }

      const [metric] = ImpactMetricAggregate.fromDeliveredKg(
        info.donorId,
        info.recipientId,
        info.quantityValue,
      );
      await this.metrics.save(metric);
      this.events.publish(
        new ImpactRecordedEvent(
          metric.id,
          metric.donorId,
          metric.recipientId,
          metric.mealsSaved,
          Number(metric.co2KgAvoided),
          Number(metric.kgDelivered),
        ) as object,
      );
    }
  }
}
