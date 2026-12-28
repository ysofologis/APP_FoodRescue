import 'reflect-metadata';

import { ImpactMetricAggregate } from './impact-metric.aggregate';
import { ImpactRecordedEvent } from '../events/impact-recorded.event';
import { ImpactPeriod } from '../value-objects/impact-period.vo';
import { AnalyticsValidationService } from '../services/analytics-validation.service';
import { expectObjectEvent, expectEvent } from '../../../shared/kernel/domain-event-test-utils';

/**
 * Unit tests for the ImpactMetric aggregate + analytics domain pieces
 * (USER-TASK FR-IA-01..05, BR-05).
 *
 * Findings (Step 4 update):
 *  - create() remains a pure field bag (explicit admin backfill path);
 *    Step 4 ADDED fromDeliveredKg(), which derives meals (÷0.45 kg/meal)
 *    and CO₂e (×2.5 kg/kg) inside the domain and tags the metric with
 *    derivedFromKg (pinned in delivery-impact.subscriber.spec.ts).
 *  - Its second return value was a placeholder `{ type: 'impact.recorded' }`
 *    until Step 4; create() now returns the real ImpactRecordedEvent class
 *    and the handler publishes the aggregate's event.
 *  - No accumulation/merge behaviour exists on the aggregate: totals are
 *    computed by SQL SUM in the repository (the totalKgDelivered alias
 *    bug there was FIXED in Step 4).
 *  - ImpactPeriod is declared but never used anywhere (no period filter
 *    in queries) and there is no water metric despite BR-05 mentions.
 */

const donorId = '44444444-4444-4444-8444-444444444444';
const recipientId = '55555555-5555-5555-8555-555555555555';

describe('ImpactMetricAggregate (analytics context)', () => {
  describe('create()', () => {
    it('stores the provided impact numbers verbatim (no kg-derived maths in domain)', () => {
      const [metric] = ImpactMetricAggregate.create(
        donorId,
        recipientId,
        250,
        175.5,
        70.25,
        { calories: 400000 },
      );

      expect(metric.id).toMatch(/^[0-9a-f-]{36}$/i);
      expect(metric.donorId).toBe(donorId);
      expect(metric.recipientId).toBe(recipientId);
      expect(metric.mealsSaved).toBe(250);
      expect(metric.co2KgAvoided).toBe(175.5);
      expect(metric.kgDelivered).toBe(70.25);
      expect(metric.nutritionalSummary).toEqual({ calories: 400000 });
      expect(metric.status).toBe('ACTIVE');
      expect(metric.recordedAt).toBeInstanceOf(Date);
    });

    it('defaults nutritionalSummary to an empty object', () => {
      const [metric] = ImpactMetricAggregate.create(
        donorId,
        recipientId,
        10,
        1,
        2,
      );
      expect(metric.nutritionalSummary).toEqual({});
    });

    it('does not validate inputs itself — AnalyticsValidationService owns the rules', () => {
      // negative values are accepted at aggregate level today (finding)
      const [metric] = ImpactMetricAggregate.create(donorId, recipientId, -5, -1, -2);
      expect(metric.mealsSaved).toBe(-5);
      expect(() =>
        AnalyticsValidationService.validateImpactRecord(
          donorId,
          recipientId,
          metric.mealsSaved,
          metric.co2KgAvoided,
          metric.kgDelivered,
        ),
      ).toThrow('Meals saved cannot be negative');
    });

    it('returns the real ImpactRecordedEvent class (Step 4 placeholder-event fix)', () => {
      const [metric, event] = ImpactMetricAggregate.create(
        donorId,
        recipientId,
        120,
        84,
        34,
      );
      const recorded = expectEvent(event, ImpactRecordedEvent);
      expect(recorded.metricId).toBe(metric.id);
      expect(recorded.donorId).toBe(donorId);
      expect(recorded.recipientId).toBe(recipientId);
      expect(recorded.mealsSaved).toBe(120);
      expect(recorded.co2KgAvoided).toBe(84);
      expect(recorded.kgDelivered).toBe(34);
    });
  });
});

describe('ImpactRecordedEvent (domain event)', () => {
  it('carries the full impact payload for downstream subscribers', () => {
    const event = new ImpactRecordedEvent('m-1', donorId, recipientId, 120, 84, 34);
    expect(event.metricId).toBe('m-1');
    expect(event.donorId).toBe(donorId);
    expect(event.recipientId).toBe(recipientId);
    expect(event.mealsSaved).toBe(120);
    expect(event.co2KgAvoided).toBe(84);
    expect(event.kgDelivered).toBe(34);
  });
});

describe('ImpactPeriod (value object enum)', () => {
  it('exposes the reporting periods (FR-IA-04)', () => {
    expect(Object.values(ImpactPeriod)).toEqual([
      'DAILY',
      'WEEKLY',
      'MONTHLY',
      'QUARTERLY',
    ]);
  });
});

describe('AnalyticsValidationService.validateImpactRecord()', () => {
  it('accepts a valid non-negative record', () => {
    expect(() =>
      AnalyticsValidationService.validateImpactRecord(
        donorId,
        recipientId,
        0,
        0,
        0,
      ),
    ).not.toThrow();
  });

  it('rejects missing party ids', () => {
    expect(() =>
      AnalyticsValidationService.validateImpactRecord('', recipientId, 1, 1, 1),
    ).toThrow('Donor and recipient IDs are required');
    expect(() =>
      AnalyticsValidationService.validateImpactRecord(donorId, undefined as never, 1, 1, 1),
    ).toThrow('Donor and recipient IDs are required');
  });

  it('rejects negative meals', () => {
    expect(() =>
      AnalyticsValidationService.validateImpactRecord(donorId, recipientId, -1, 1, 1),
    ).toThrow('Meals saved cannot be negative');
  });

  it('rejects negative CO2', () => {
    expect(() =>
      AnalyticsValidationService.validateImpactRecord(donorId, recipientId, 1, -1, 1),
    ).toThrow('CO2 avoided cannot be negative');
  });

  it('rejects negative kg', () => {
    expect(() =>
      AnalyticsValidationService.validateImpactRecord(donorId, recipientId, 1, 1, -1),
    ).toThrow('KG delivered cannot be negative');
  });
});
