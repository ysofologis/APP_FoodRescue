import 'reflect-metadata';

import { ImpactMetricAggregate } from './impact-metric.aggregate';
import { ImpactRecordedEvent } from '../events/impact-recorded.event';
import { ImpactPeriod } from '../value-objects/impact-period.vo';
import { AnalyticsValidationService } from '../services/analytics-validation.service';
import { expectObjectEvent } from '../../../shared/kernel/domain-event-test-utils';

/**
 * Unit tests for the ImpactMetric aggregate + analytics domain pieces
 * (USER-TASK FR-IA-01..05, BR-05).
 *
 * Findings locked as-is (Step 4 / owner):
 *  - ImpactMetricAggregate.create() is a pure field bag: it stores the
 *    caller-provided mealsSaved / co2KgAvoided / kgDelivered without any
 *    derivation from delivered kg (no meals-per-kg or CO2-per-kg maths
 *    exists in the domain today — the frontend performs that conversion).
 *  - Its second return value is a placeholder `{ type: 'impact.recorded' }`,
 *    NOT the ImpactRecordedEvent class; the real event is published by
 *    RecordImpactCommandHandler (application layer).
 *  - No accumulation/merge behaviour exists on the aggregate: totals are
 *    computed by SQL SUM in the repository (which has the known
 *    totalKgDelivered alias bug — out of scope, Step 4).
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

    it('returns a placeholder impact.recorded object-event (class event published by the handler instead)', () => {
      const [metric, event] = ImpactMetricAggregate.create(
        donorId,
        recipientId,
        120,
        84,
        34,
      );
      const recorded = expectObjectEvent<{ type: string; metricId: string }>(
        event,
        'impact.recorded',
      );
      expect(recorded.metricId).toBe(metric.id);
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
