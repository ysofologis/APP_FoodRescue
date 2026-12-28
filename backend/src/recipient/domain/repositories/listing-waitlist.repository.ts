import { ListingWaitlistAggregate } from '../aggregates/listing-waitlist.aggregate';

export abstract class ListingWaitlistRepository {
  abstract save(waitlist: ListingWaitlistAggregate): Promise<void>;
  abstract findByListingId(listingId: string): Promise<ListingWaitlistAggregate | null>;
}
