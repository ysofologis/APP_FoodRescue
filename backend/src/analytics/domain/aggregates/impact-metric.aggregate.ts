import { Entity, PrimaryColumn, PrimaryGeneratedColumn, Column } from 'typeorm';
import { v4 as uuid } from 'uuid';
import { ImpactRecordedEvent } from '../events/impact-recorded.event';

@Entity('impact_metrics')
export class ImpactMetricAggregate {
  /** kg of rescued food counted as one meal (Feeding America convention). */
  static readonly KG_PER_MEAL = 0.45;
  /** kg CO₂e avoided per kg of food waste prevented (US EPA convention). */
  static readonly CO2E_PER_KG = 2.5;

  @PrimaryColumn({ type: 'varchar', length: 36 })
  id: string;

  @Column({ type: 'varchar', length: 36 })
  donorId: string;

  @Column({ type: 'varchar', length: 36 })
  recipientId: string;

  @Column({ type: 'int' })
  mealsSaved: number;

  @Column({ type: 'decimal', precision: 10, scale: 2, default: 0 })
  co2KgAvoided: number;

  @Column({ type: 'decimal', precision: 10, scale: 2, default: 0 })
  kgDelivered: number;

  @Column({ type: 'simple-json', default: {} })
  nutritionalSummary: Record<string, unknown>;

  @Column({ type: 'datetime' })
  recordedAt: Date;

  @Column({ type: 'varchar', length: 20, default: 'ACTIVE' })
  status: string;

  static create(
    donorId: string,
    recipientId: string,
    mealsSaved: number,
    co2KgAvoided: number,
    kgDelivered: number,
    nutritionalSummary?: Record<string, unknown>,
  ): [ImpactMetricAggregate, ImpactRecordedEvent] {
    const metric = new ImpactMetricAggregate();
    metric.id = uuid();
    metric.donorId = donorId;
    metric.recipientId = recipientId;
    metric.mealsSaved = mealsSaved;
    metric.co2KgAvoided = co2KgAvoided;
    metric.kgDelivered = kgDelivered;
    metric.nutritionalSummary = nutritionalSummary || {};
    metric.recordedAt = new Date();
    metric.status = 'ACTIVE';

    // Step 4 fix: real event class instead of the placeholder
    // `{ type: 'impact.recorded', metricId }` object literal. The
    // handler previously published the class itself; now the aggregate
    // is the single source of the event (handler publishes this one).
    return [
      metric,
      new ImpactRecordedEvent(
        metric.id,
        metric.donorId,
        metric.recipientId,
        metric.mealsSaved,
        Number(metric.co2KgAvoided),
        Number(metric.kgDelivered),
      ),
    ];
  }

  /**
   * Step 4 (BR-05, FR-IA-01): kg-derived impact factory. The old
   * `create()` stays a verbatim field-bag (pinned by its spec, and used
   * by the explicit admin backfill endpoint); this factory puts the
   * meals/CO₂ maths INSIDE the analytics domain — previously no backend
   * code derived anything from delivered kg.
   *
   * Demo-standard factors, single source of truth here:
   *  - 0.45 kg of rescued food ≈ 1 meal (Feeding America convention);
   *  - 2.5 kg CO₂e avoided per kg of wasted food prevented (US EPA).
   */
  static fromDeliveredKg(
    donorId: string,
    recipientId: string,
    kgDelivered: number,
    nutritionalSummary?: Record<string, unknown>,
  ): [ImpactMetricAggregate, any] {
    if (!Number.isFinite(kgDelivered) || kgDelivered < 0) {
      throw new Error('kgDelivered must be a finite number >= 0');
    }
    const mealsSaved = Math.round(kgDelivered / ImpactMetricAggregate.KG_PER_MEAL);
    const co2KgAvoided =
      Math.round(kgDelivered * ImpactMetricAggregate.CO2E_PER_KG * 100) / 100;
    return ImpactMetricAggregate.create(
      donorId,
      recipientId,
      mealsSaved,
      co2KgAvoided,
      kgDelivered,
      { ...(nutritionalSummary ?? {}), derivedFromKg: true },
    );
  }
}
