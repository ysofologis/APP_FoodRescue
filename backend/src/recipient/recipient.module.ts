import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CqrsModule } from '@nestjs/cqrs';

import { RecipientAggregate } from './domain/aggregates/recipient.aggregate';
import { ListingWaitlistAggregate } from './domain/aggregates/listing-waitlist.aggregate';
// Read-only foreign entity registration for the waitlist/matching ACL
// (precedent: LogisticsModule, AnalyticsModule delivery→impact ACL).
import { FoodListing } from '../donor/domain/aggregates/food-listing.aggregate';
import { RecipientRepository } from './domain/repositories/recipient.repository';
import { ListingWaitlistRepository } from './domain/repositories/listing-waitlist.repository';
import { RecipientRepositoryImpl } from './infrastructure/repositories/recipient.repository';
import { ListingWaitlistRepositoryImpl } from './infrastructure/repositories/listing-waitlist.repository';
import { RecipientContextLookupAdapter } from './infrastructure/acl/recipient-lookup.adapter';
import { RecipientWaitlistTargetReadAdapter } from './infrastructure/acl/waitlist-target-read.adapter';
import { WaitlistTargetReadPort } from './application/ports/waitlist-target-read.port';
import { RegisterRecipientCommandHandler } from './application/commands/register-recipient.command';
import { JoinWaitlistCommandHandler } from './application/commands/join-waitlist.command';
import { ListRecipientsQueryHandler } from './application/queries/list-recipients.query';
import { GetMatchingListingsQueryHandler } from './application/queries/get-matching-listings.query';
import { MatchingPriorityPolicy } from './domain/services/matching-priority.policy';
import { RecipientsController } from './presentation/recipients.controller';
import { RecipientVerificationSubscriber } from './application/subscribers/recipient-verification.subscriber';
import { AuthModule } from '../auth/auth.module';

/**
 * FR-RM-05 priority weights/ranks are configurable for the demo via
 * env (comma-separated numbers, e.g. MATCHING_WEIGHTS=35,25,25,15).
 */
function buildPriorityPolicy(): MatchingPriorityPolicy {
  const raw = process.env.MATCHING_WEIGHTS;
  if (!raw) return new MatchingPriorityPolicy();
  const parts = raw.split(',').map((n) => Number(n.trim()));
  if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n) || n < 0)) {
    return new MatchingPriorityPolicy();
  }
  return new MatchingPriorityPolicy({
    weights: {
      orgType: parts[0],
      reliability: parts[1],
      need: parts[2],
      distance: parts[3],
    },
  });
}

@Module({
  imports: [
    TypeOrmModule.forFeature([RecipientAggregate, ListingWaitlistAggregate, FoodListing]),
    CqrsModule,
    AuthModule,
  ],
  providers: [
    { provide: RecipientRepository, useClass: RecipientRepositoryImpl },
    { provide: ListingWaitlistRepository, useClass: ListingWaitlistRepositoryImpl },
    RecipientContextLookupAdapter,
    { provide: WaitlistTargetReadPort, useClass: RecipientWaitlistTargetReadAdapter },
    { provide: MatchingPriorityPolicy, useFactory: buildPriorityPolicy },
    RegisterRecipientCommandHandler,
    JoinWaitlistCommandHandler,
    ListRecipientsQueryHandler,
    GetMatchingListingsQueryHandler,
    RecipientVerificationSubscriber,
  ],
  controllers: [RecipientsController],
  exports: [RecipientRepository, RecipientContextLookupAdapter],
})
export class RecipientModule {}