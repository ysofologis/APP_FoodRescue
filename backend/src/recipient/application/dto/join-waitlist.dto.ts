import { IsUUID } from 'class-validator';

/**
 * Step 4 (FR-RM-04): waitlist join body. The recipient is the route
 * param (:id) and must match the authenticated token's linkedId for
 * plain RECIPIENT actors (use-case enforced, same layering as claims).
 */
export class JoinWaitlistDto {
  @IsUUID()
  listingId!: string;
}
