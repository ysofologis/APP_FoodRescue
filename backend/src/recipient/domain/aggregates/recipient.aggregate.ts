import { Entity, PrimaryColumn, PrimaryGeneratedColumn, Column, OneToMany } from 'typeorm';
import { v4 as uuid } from 'uuid';
import { RecipientCreatedEvent } from '../events/recipient-created.event';
import { RecipientVerifiedEvent } from '../events/recipient-verified.event';

@Entity('recipients')
export class RecipientAggregate {
  @PrimaryColumn({ type: 'varchar', length: 36 })
  id: string;

  @Column({ type: 'varchar', length: 255 })
  name: string;

  @Column({ type: 'varchar', length: 255 })
  orgType: string;

  @Column({ type: 'varchar', length: 500, nullable: true })
  legalDocsRef?: string;

  @Column({ type: 'varchar', length: 255 })
  contactEmail: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  contactPhone?: string;

  @Column({ type: 'varchar', length: 500, nullable: true })
  address?: string;

  @Column({ type: 'simple-json', default: [] })
  dietaryRestrictions: string[];

  @Column({ type: 'simple-json', default: [] })
  preferredCategories: string[];

  @Column({ type: 'simple-json', default: {} })
  capacity: Record<string, unknown>;

  @Column({ type: 'varchar', length: 20, default: 'PENDING' })
  status: string;

  @Column({ type: 'int', default: 0 })
  reliabilityScore: number;

  static create(
    name: string,
    orgType: string,
    contactEmail: string,
    legalDocsRef?: string,
    contactPhone?: string,
    address?: string,
    /**
     * Step 4 (FR-RM-02): declared preferences feed the matching policy
     * (category affinity) and capacity JSON can carry needLevel
     * (FR-RM-05). Optional trailing args keep existing callers/tests
     * unchanged.
     */
    dietaryRestrictions?: string[],
    preferredCategories?: string[],
    capacity?: Record<string, unknown>,
  ): [RecipientAggregate, RecipientCreatedEvent] {
    const recipient = new RecipientAggregate();
    recipient.id = uuid();
    recipient.name = name;
    recipient.orgType = orgType;
    recipient.contactEmail = contactEmail;
    recipient.legalDocsRef = legalDocsRef;
    recipient.contactPhone = contactPhone;
    recipient.address = address;
    recipient.status = 'PENDING';
    recipient.reliabilityScore = 0;
    recipient.dietaryRestrictions = dietaryRestrictions ?? [];
    recipient.preferredCategories = preferredCategories ?? [];
    recipient.capacity = capacity ?? {};

    const event = new RecipientCreatedEvent(recipient.id, recipient.name, recipient.orgType);
    return [recipient, event];
  }

  verify(): [RecipientAggregate, RecipientVerifiedEvent] {
    if (this.status === 'VERIFIED') {
      throw new Error('Recipient is already verified');
    }
    this.status = 'VERIFIED';
    const event = new RecipientVerifiedEvent(this.id, this.name);
    return [this, event];
  }

  suspend(reason: string): void {
    if (this.status === 'SUSPENDED') {
      throw new Error('Recipient is already suspended');
    }
    this.status = 'SUSPENDED';
  }

  updateReliability(score: number): void {
    if (score < 0 || score > 100) {
      throw new Error('Reliability score must be between 0 and 100');
    }
    this.reliabilityScore = score;
  }
}
