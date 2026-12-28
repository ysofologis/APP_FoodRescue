import 'reflect-metadata';

import { DeliveryImpactSubscriber } from './delivery-impact.subscriber';
import { DeliveryCompletedEvent } from '../../../logistics/domain/events/delivery-completed.event';
import { ImpactMetricAggregate } from '../../domain/aggregates/impact-metric.aggregate';
import { ImpactRecordedEvent } from '../../domain/events/impact-recorded.event';
import { DeliveredListingInfo } from '../ports/delivered-listing-read.port';
import { expectEvent } from '../../../shared/kernel/domain-event-test-utils';

/**
 * Unit tests for the Step 4 delivery→impact reflection (BR-05):
 * the subscriber records one kg-derived metric per delivered, claimed,
 * kg-quantified listing and publishes ImpactRecordedEvent; everything
 * else (unknown recipient, non-kg unit, zero quantity) is skipped
 * without throwing.
 */

function subscriber(infos: DeliveredListingInfo[]) {
  const saved: ImpactMetricAggregate[] = [];
  const published: unknown[] = [];
  const s = new DeliveryImpactSubscriber(
    { async save(m: ImpactMetricAggregate) { saved.push(m); } } as never,
    { async findByIds() { return infos; } } as never,
    { publish: (e: unknown) => published.push(e) } as never,
  );
  return { s, saved, published };
}

const info = (
  overrides: Partial<DeliveredListingInfo> = {},
): DeliveredListingInfo => ({
  listingId: 'listing-1',
  donorId: 'donor-1',
  recipientId: 'recipient-1',
  quantityValue: 9,
  quantityUnit: 'kg',
  ...overrides,
});

describe('DeliveryImpactSubscriber (Step 4, BR-05)', () => {
  const delivered = new DeliveryCompletedEvent(
    'run-1',
    ['listing-1'],
    new Date(),
  );

  it('records a kg-derived metric for each delivered claimed kg listing', async () => {
    const { s, saved, published } = subscriber([info()]);

    await s.handle(delivered);

    expect(saved).toHaveLength(1);
    const metric = saved[0];
    expect(metric.donorId).toBe('donor-1');
    expect(metric.recipientId).toBe('recipient-1');
    expect(metric.kgDelivered).toBe(9);
    expect(metric.mealsSaved).toBe(Math.round(9 / 0.45)); // 20
    expect(metric.co2KgAvoided).toBeCloseTo(9 * 2.5); // 22.5
    expect(metric.nutritionalSummary).toMatchObject({ derivedFromKg: true });

    const event = expectEvent(published[0], ImpactRecordedEvent);
    expect(event.metricId).toBe(metric.id);
    expect(event.mealsSaved).toBe(metric.mealsSaved);
    expect(event.kgDelivered).toBe(9);
  });

  it('skips listings without a claiming recipient', async () => {
    const { s, saved, published } = subscriber([
      info({ recipientId: undefined }),
    ]);
    await s.handle(delivered);
    expect(saved).toHaveLength(0);
    expect(published).toHaveLength(0);
  });

  it('skips non-kg units (backfill endpoint remains the manual path)', async () => {
    const { s, saved } = subscriber([info({ quantityUnit: 'units' })]);
    await s.handle(delivered);
    expect(saved).toHaveLength(0);
  });

  it('skips non-positive quantities', async () => {
    const { s, saved } = subscriber([info({ quantityValue: 0 })]);
    await s.handle(delivered);
    expect(saved).toHaveLength(0);
  });

  it('handles multi-listing runs, recording only eligible listings', async () => {
    const infos = [
      info(),
      info({ listingId: 'listing-2', quantityUnit: 'pcs' }),
      info({ listingId: 'listing-3', quantityValue: 4.5 }),
    ];
    const { s, saved } = subscriber(infos);
    await s.handle(
      new DeliveryCompletedEvent('run-1', ['listing-1', 'listing-2', 'listing-3'], new Date()),
    );
    expect(saved).toHaveLength(2);
    expect(saved.map((m) => m.kgDelivered)).toEqual([9, 4.5]);
  });
});

describe('ImpactMetricAggregate.fromDeliveredKg (Step 4, kg-derived maths)', () => {
  it('derives meals and CO2 from delivered kg with demo-standard factors', () => {
    const [metric] = ImpactMetricAggregate.fromDeliveredKg(
      'donor-1',
      'recipient-1',
      10,
    );
    expect(metric.mealsSaved).toBe(22); // round(10 / 0.45)
    expect(metric.co2KgAvoided).toBe(25); // 10 * 2.5
    expect(metric.kgDelivered).toBe(10);
    expect(metric.nutritionalSummary).toEqual({ derivedFromKg: true });
  });

  it('rejects negative or non-finite kg', () => {
    expect(() =>
      ImpactMetricAggregate.fromDeliveredKg('d', 'r', -1),
    ).toThrow('kgDelivered must be a finite number >= 0');
    expect(() =>
      ImpactMetricAggregate.fromDeliveredKg('d', 'r', NaN),
    ).toThrow('kgDelivered must be a finite number >= 0');
  });

  it('keeps create() verbatim (explicit backfill path unchanged)', () => {
    const [metric] = ImpactMetricAggregate.create('d', 'r', 120, 310.5, 10);
    expect(metric.mealsSaved).toBe(120);
    expect(metric.nutritionalSummary).toEqual({});
  });
});
