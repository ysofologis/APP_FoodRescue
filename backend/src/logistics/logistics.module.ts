import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CqrsModule } from '@nestjs/cqrs';

import { DistributionRunAggregate } from './domain/aggregates/distribution-run.aggregate';
// Registered here so the two-sided confirmation ACL can read listing
// ownership columns without importing the whole donor module (which
// would create a module cycle: donor already imports logistics).
import { FoodListing } from '../donor/domain/aggregates/food-listing.aggregate';
import { RunPartyReadPort } from './application/ports/run-party-read.port';
import { LogisticsRunPartyReadAdapter } from './infrastructure/acl/run-party-read.adapter';
import { AuthModule } from '../auth/auth.module';
import { DistributionRunRepository } from './domain/repositories/distribution-run.repository';
import { DistributionRunRepositoryImpl } from './infrastructure/repositories/distribution-run.repository';
import { LogisticsDriverRunsReadAdapter } from './infrastructure/acl/driver-runs-read.adapter';
import { AssignDriverCommandHandler } from './application/commands/assign-driver.command';
import { ConfirmPickupCommandHandler } from './application/commands/confirm-pickup.command';
import { ConfirmDeliveryCommandHandler } from './application/commands/confirm-delivery.command';
import { CancelRunCommandHandler } from './application/commands/cancel-run.command';
import { CreateRunCommandHandler } from './application/commands/create-run.command';
import { ListDistributionRunsQueryHandler } from './application/queries/list-distribution-runs.query';
import { DistributionRunsController } from './presentation/distribution-runs.controller';

@Module({
  imports: [
    TypeOrmModule.forFeature([DistributionRunAggregate, FoodListing]),
    CqrsModule,
    AuthModule,
  ],
  providers: [
    {
      provide: DistributionRunRepository,
      useClass: DistributionRunRepositoryImpl,
    },
    { provide: RunPartyReadPort, useClass: LogisticsRunPartyReadAdapter },
    LogisticsDriverRunsReadAdapter,
    AssignDriverCommandHandler,
    ConfirmPickupCommandHandler,
    ConfirmDeliveryCommandHandler,
    CancelRunCommandHandler,
    CreateRunCommandHandler,
    ListDistributionRunsQueryHandler,
  ],
  controllers: [DistributionRunsController],
  exports: [
    DistributionRunRepository,
    LogisticsDriverRunsReadAdapter,
  ],
})
export class LogisticsModule {}