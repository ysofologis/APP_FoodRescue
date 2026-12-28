import { Entity, PrimaryColumn, PrimaryGeneratedColumn, Column, OneToMany } from 'typeorm';
import { v4 as uuid } from 'uuid';
import { VerificationCompletedEvent } from '../events/verification-completed.event';
import { VerifierCreatedEvent } from '../events/verifier-created.event';

@Entity('verifiers')
export class VerifierAggregate {
  @PrimaryColumn({ type: 'varchar', length: 36 })
  id: string;

  @Column({ type: 'varchar', length: 255 })
  name: string;

  @Column({ type: 'varchar', length: 255 })
  role: string;

  @Column({ type: 'boolean', default: false })
  active: boolean;

  @Column({ type: 'simple-json', default: [] })
  permissions: string[];

  @OneToMany(() => VerifierAuditEntry, (entry) => entry.verifierId)
  auditEntries: VerifierAuditEntry[];

  static create(
    name: string,
    role: string,
    permissions: string[] = [],
  ): [VerifierAggregate, VerifierCreatedEvent] {
    const verifier = new VerifierAggregate();
    verifier.id = uuid();
    verifier.name = name;
    verifier.role = role;
    verifier.active = true;
    verifier.permissions = permissions;

    // Step 4 fix: real event class instead of the placeholder
    // `{ type: 'verifier.created' }` object literal.
    return [
      verifier,
      new VerifierCreatedEvent(verifier.id, verifier.name, verifier.role),
    ];
  }

  deactivate(): void {
    this.active = false;
  }

  activate(): void {
    this.active = true;
  }

  addPermission(permission: string): void {
    if (!this.permissions.includes(permission)) {
      this.permissions.push(permission);
    }
  }

  removePermission(permission: string): void {
    this.permissions = this.permissions.filter((p) => p !== permission);
  }

  /**
   * Records a verification decision against an organization in another context.
   * The verifier's audit log is the source of truth for the trust context;
   * the target organization's status change is signaled by the returned
   * domain event and handled by a downstream subscriber.
   */
  recordVerification(
    organizationId: string,
    organizationType: 'DONOR' | 'RECIPIENT',
    verified: boolean,
    notes?: string,
  ): [VerifierAggregate, VerificationCompletedEvent] {
    if (!this.active) {
      throw new Error('Verifier is not active');
    }
    const event = new VerificationCompletedEvent(
      this.id,
      organizationId,
      organizationType,
      verified,
      notes,
    );
    return [this, event];
  }
}

@Entity('verifier_audit')
export class VerifierAuditEntry {
  @PrimaryColumn({ type: 'varchar', length: 36 })
  id: string;

  @Column({ type: 'varchar', length: 36 })
  verifierId: string;

  @Column({ type: 'varchar', length: 255 })
  action: string;

  @Column({ type: 'varchar', length: 500 })
  entityType: string;

  @Column({ type: 'varchar', length: 36 })
  entityId: string;

  @Column({ type: 'datetime' })
  performedAt: Date;

  @Column({ type: 'text', nullable: true })
  notes?: string;

  @Column({ type: 'varchar', length: 255, nullable: true })
  performedBy?: string;
}
