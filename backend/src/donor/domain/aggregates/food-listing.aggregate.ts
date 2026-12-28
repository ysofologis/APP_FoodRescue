import { Entity, PrimaryColumn, PrimaryGeneratedColumn, Column, ManyToOne, JoinColumn } from 'typeorm';
import { v4 as uuid } from 'uuid';
import { FoodCategory } from '../value-objects/food-category.vo';
import { Condition } from '../value-objects/condition.vo';
import { StorageRequirement } from '../value-objects/storage-requirement.vo';
import { Quantity } from '../value-objects/quantity.vo';
import { DonorAggregate } from './donor.aggregate';
import { FoodListingCreatedEvent } from '../events/food-listing-created.event';
import { FoodListingClaimedEvent } from '../events/food-listing-claimed.event';
import { ListingExpiredEvent } from '../events/listing-expired.event';
import { ListingPickedUpEvent } from '../events/listing-picked-up.event';
import { ListingDistributedEvent } from '../events/listing-distributed.event';
import { ListingCancelledEvent } from '../events/listing-cancelled.event';

@Entity('food_listings')
export class FoodListing {
  @PrimaryColumn({ type: 'varchar', length: 36 })
  id: string;

  @Column({ type: 'varchar', length: 255 })
  title: string;

  @Column({ type: 'text', nullable: true })
  description?: string;

  @Column({ type: 'simple-json' })
  category: FoodCategory;

  @Column({ type: 'simple-json' })
  quantity: Quantity;

  @Column({ type: 'simple-json' })
  condition: Condition;

  @Column({ type: 'simple-json' })
  storageRequirement: StorageRequirement;

  @Column({ type: 'varchar', length: 255, nullable: true })
  allergens?: string;

  @Column({ type: 'datetime' })
  expiresAt: Date;

  @Column({ type: 'datetime' })
  pickupWindowStart: Date;

  @Column({ type: 'datetime' })
  pickupWindowEnd: Date;

  @Column({ type: 'varchar', length: 500 })
  pickupLocation: string;

  @Column({ type: 'varchar', length: 500, nullable: true })
  photoUrl?: string;

  @Column({ type: 'varchar', length: 36 })
  donorId: string;

  @ManyToOne(() => DonorAggregate, (donor) => donor.listings)
  @JoinColumn({ name: 'donorId' })
  donor: DonorAggregate;

  @Column({ type: 'varchar', length: 20, default: 'AVAILABLE' })
  status: string;

  @Column({ type: 'datetime', nullable: true })
  claimedAt?: Date;

  @Column({ type: 'varchar', length: 36, nullable: true })
  claimedBy?: string;

  static create(
    title: string,
    donorId: string,
    category: FoodCategory,
    quantity: Quantity,
    condition: Condition,
    storageRequirement: StorageRequirement,
    pickupWindowStart: Date,
    pickupWindowEnd: Date,
    pickupLocation: string,
    description?: string,
    allergens?: string,
    photoUrl?: string,
  ): [FoodListing, FoodListingCreatedEvent] {
    const listing = new FoodListing();
    listing.id = uuid();
    listing.title = title;
    listing.donorId = donorId;
    listing.category = category;
    listing.quantity = quantity;
    listing.condition = condition;
    listing.storageRequirement = storageRequirement;
    listing.description = description;
    listing.allergens = allergens;
    listing.photoUrl = photoUrl;
    listing.expiresAt = pickupWindowEnd;
    listing.pickupWindowStart = pickupWindowStart;
    listing.pickupWindowEnd = pickupWindowEnd;
    listing.pickupLocation = pickupLocation;
    listing.status = 'AVAILABLE';

    const event = new FoodListingCreatedEvent(
      listing.id,
      listing.title,
      listing.donorId,
      category,
      quantity,
    );
    return [listing, event];
  }

  claim(recipientId: string): [FoodListing, FoodListingClaimedEvent] {
    if (this.status !== 'AVAILABLE') {
      throw new Error(`Cannot claim listing in status: ${this.status}`);
    }
    if (new Date() > this.pickupWindowEnd) {
      throw new Error('Pickup window has expired');
    }
    this.status = 'CLAIMED';
    this.claimedAt = new Date();
    this.claimedBy = recipientId;

    const event = new FoodListingClaimedEvent(
      this.id,
      recipientId,
      this.claimedAt,
    );
    return [this, event];
  }

  /**
   * Step 4 (event-less transition fix): CLAIMED -> PICKED_UP now emits
   * ListingPickedUpEvent so the donor-side handover trail is complete
   * (claim → picked-up → distributed), consumed by the cross-context
   * subscribers below / audit readers. The logistics PickupConfirmedEvent
   * remains the trigger; this is the donor-context per-listing record.
   */
  confirmPickup(now: Date = new Date()): [FoodListing, ListingPickedUpEvent] {
    if (this.status !== 'CLAIMED') {
      throw new Error('Listing must be claimed before pickup confirmation');
    }
    this.status = 'PICKED_UP';
    return [this, new ListingPickedUpEvent(this.id, now)];
  }

  /**
   * Step 4 (event-less transition fix): PICKED_UP -> DISTRIBUTED emits
   * ListingDistributedEvent (completion half of the handover trail).
   */
  completeDistribution(now: Date = new Date()): [FoodListing, ListingDistributedEvent] {
    if (this.status !== 'PICKED_UP') {
      throw new Error('Listing must be picked up before distribution completion');
    }
    this.status = 'DISTRIBUTED';
    return [this, new ListingDistributedEvent(this.id, now)];
  }

  /**
   * Step 4 (event-less transition fix): pre-completion cancellation
   * emits ListingCancelledEvent (the trail must also record that food
   * was pulled from circulation; DISTRIBUTED cannot be cancelled).
   */
  cancel(now: Date = new Date()): [FoodListing, ListingCancelledEvent] {
    if (this.status === 'DISTRIBUTED') {
      throw new Error('Cannot cancel a completed distribution');
    }
    this.status = 'CANCELLED';
    return [this, new ListingCancelledEvent(this.id, now)];
  }

  /**
   * FR-DM-03 (Step 4): true when the pickup window has fully elapsed as
   * of `now` while the listing is still claimable. Drives the expiry
   * job's candidate selection; kept as a pure predicate so the domain
   * rule is testable without a clock (the job injects `now`).
   */
  isPastPickupWindow(now: Date): boolean {
    return this.status === 'AVAILABLE' && now > this.pickupWindowEnd;
  }

  /**
   * FR-DM-03 (Step 4): terminal transition for listings that were never
   * claimed before their pickup window closed. Only AVAILABLE listings
   * expire — claimed/in-transit/delivered listings follow the
   * distribution lifecycle, and the EXPIRED state is terminal.
   * Emits ListingExpiredEvent (the terminal counterpart of the
   * advance-notice ListingExpiringEvent fired by the expiry job).
   */
  expire(now: Date = new Date()): [FoodListing, ListingExpiredEvent] {
    if (this.status !== 'AVAILABLE') {
      throw new Error(`Cannot expire listing in status: ${this.status}`);
    }
    if (now <= this.pickupWindowEnd) {
      throw new Error(
        'Cannot expire a listing whose pickup window has not passed',
      );
    }
    this.status = 'EXPIRED';

    const event = new ListingExpiredEvent(
      this.id,
      this.title,
      this.donorId,
      this.pickupWindowEnd,
      now,
    );
    return [this, event];
  }
}
