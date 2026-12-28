/**
 * Pure helpers for the analytics feature (§7.2: view maths lives in
 * testable functions, components receive typed domain objects).
 */

export interface ImpactTotals {
  totalMealsSaved: number;
  totalCo2Avoided: number;
  totalKgDelivered: number;
}

/** Percentage share of a network total; '—' when the total is missing/zero. */
export function impactShare(part: number, total: number): string {
  if (!Number.isFinite(part) || !Number.isFinite(total) || total <= 0) {
    return '—';
  }
  const pct = (part / total) * 100;
  return (pct > 100 ? 100 : pct).toFixed(1) + '%';
}

/** Sums metric rows (analytics report) into one totals block. */
export function sumMetrics(
  metrics: { mealsSaved: number; co2KgAvoided: number; kgDelivered: number }[],
): ImpactTotals {
  return metrics.reduce(
    (acc, m) => ({
      totalMealsSaved: acc.totalMealsSaved + m.mealsSaved,
      totalCo2Avoided: acc.totalCo2Avoided + m.co2KgAvoided,
      totalKgDelivered: acc.totalKgDelivered + m.kgDelivered,
    }),
    { totalMealsSaved: 0, totalCo2Avoided: 0, totalKgDelivered: 0 },
  );
}
