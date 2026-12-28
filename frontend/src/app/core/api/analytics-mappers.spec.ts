import { impactShare, sumMetrics } from './analytics-mappers';

describe('analytics mappers (FR-IA-01 view maths)', () => {
  it('computes network share percentages and guards bad totals', () => {
    expect(impactShare(5, 20)).toBe('25.0%');
    expect(impactShare(25, 20)).toBe('100.0%'); // capped at 100%
    expect(impactShare(5, 0)).toBe('—');
    expect(impactShare(NaN, 10)).toBe('—');
  });

  it('sums metric rows into aggregate totals', () => {
    expect(
      sumMetrics([
        { mealsSaved: 10, co2KgAvoided: 2.5, kgDelivered: 1 },
        { mealsSaved: 3, co2KgAvoided: 0.5, kgDelivered: 0.25 },
      ]),
    ).toEqual({
      totalMealsSaved: 13,
      totalCo2Avoided: 3,
      totalKgDelivered: 1.25,
    });
    expect(sumMetrics([])).toEqual({
      totalMealsSaved: 0,
      totalCo2Avoided: 0,
      totalKgDelivered: 0,
    });
  });
});
