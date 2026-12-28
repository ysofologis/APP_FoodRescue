import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { LessThan, Between, Repository } from 'typeorm';
import { FoodListing } from '../../domain/aggregates/food-listing.aggregate';
import { FoodListingRepository as FoodListingRepoPort } from '../../domain/repositories/food-listing.repository';

@Injectable()
export class
FoodListingRepositoryImpl extends FoodListingRepoPort {
  constructor(
    @InjectRepository(FoodListing)
    private readonly repo: Repository<FoodListing>,
  ) {
    super();
  }

  async save(listing: FoodListing): Promise<void> {
    await this.repo.save(listing);
  }

  async findById(id: string): Promise<FoodListing | null> {
    return this.repo.findOne({ where: { id } });
  }

  async findByDonorId(donorId: string): Promise<FoodListing[]> {
    return this.repo.find({ where: { donorId } });
  }

  async findAvailable(): Promise<FoodListing[]> {
    return this.repo.find({
      where: { status: 'AVAILABLE' },
      order: { pickupWindowStart: 'ASC' },
    });
  }

  async findByStatus(status: string): Promise<FoodListing[]> {
    return this.repo.find({ where: { status } });
  }

  /** FR-DM-03: AVAILABLE listings whose pickup window fully elapsed. */
  async findExpired(now: Date): Promise<FoodListing[]> {
    return this.repo.find({
      where: { status: 'AVAILABLE', pickupWindowEnd: LessThan(now) },
    });
  }

  /** FR-DM-03: AVAILABLE listings whose window ends before `until`. */
  async findClosingWithin(now: Date, until: Date): Promise<FoodListing[]> {
    return this.repo.find({
      where: {
        status: 'AVAILABLE',
        pickupWindowEnd: Between(now, until),
      },
    });
  }
}