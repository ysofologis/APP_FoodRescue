import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ListingWaitlistAggregate } from '../../domain/aggregates/listing-waitlist.aggregate';
import { ListingWaitlistRepository as ListingWaitlistRepoPort } from '../../domain/repositories/listing-waitlist.repository';

@Injectable()
export class ListingWaitlistRepositoryImpl extends ListingWaitlistRepoPort {
  constructor(
    @InjectRepository(ListingWaitlistAggregate)
    private readonly repo: Repository<ListingWaitlistAggregate>,
  ) {
    super();
  }

  async save(waitlist: ListingWaitlistAggregate): Promise<void> {
    await this.repo.save(waitlist);
  }

  async findByListingId(
    listingId: string,
  ): Promise<ListingWaitlistAggregate | null> {
    return this.repo.findOne({ where: { listingId } });
  }
}
