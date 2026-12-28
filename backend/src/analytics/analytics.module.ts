import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CqrsModule } from '@nestjs/cqrs';

import { ImpactMetricAggregate } from './domain/aggregates/impact-metric.aggregate';
// Registered for the delivery→impact ACL read (kg per delivered listing).
// Same containment precedent as logistics importing FoodListing for its
// two-sided confirmation port: read-only columns, donor owns the model.
import { FoodListing } from '../donor/domain/aggregates/food-listing.aggregate';
import { ImpactMetricRepository } from './domain/repositories/impact-metric.repository';
import { ImpactMetricRepositoryImpl } from './infrastructure/repositories/impact-metric.repository';
import { AnalyticsImpactReadAdapter } from './infrastructure/acl/donor-impact-read.adapter';
import { AnalyticsPublicImpactReadAdapter } from './infrastructure/acl/public-impact-read.adapter';
import { AnalyticsRecipientImpactReadAdapter } from './infrastructure/acl/recipient-impact-read.adapter';
import { AnalyticsDeliveredListingReadAdapter } from './infrastructure/acl/delivered-listing-read.adapter';
import { DeliveredListingReadPort } from './application/ports/delivered-listing-read.port';
import { RecordImpactCommandHandler } from './application/commands/record-impact.command';
import { GetImpactReportQueryHandler } from './application/queries/get-impact-report.query';
import { DeliveryImpactSubscriber } from './application/subscribers/delivery-impact.subscriber';
import { AnalyticsController } from './presentation/analytics.controller';
import { AuthModule } from '../auth/auth.module';

@Module({
  imports: [TypeOrmModule.forFeature([ImpactMetricAggregate, FoodListing]), CqrsModule, AuthModule],
  providers: [
    { provide: ImpactMetricRepository, useClass: ImpactMetricRepositoryImpl },
    RecordImpactCommandHandler,
    GetImpactReportQueryHandler,
    // ACL adapters — implement donor's read ports
    AnalyticsImpactReadAdapter,
    AnalyticsPublicImpactReadAdapter,
    AnalyticsRecipientImpactReadAdapter,
    // Step 4: delivery→impact reflection (BR-05)
    { provide: DeliveredListingReadPort, useClass: AnalyticsDeliveredListingReadAdapter },
    DeliveryImpactSubscriber,
  ],
  controllers: [AnalyticsController],
  exports: [
    ImpactMetricRepository,
    AnalyticsImpactReadAdapter,
    AnalyticsPublicImpactReadAdapter,
    AnalyticsRecipientImpactReadAdapter,
  ],
})
export class AnalyticsModule {}