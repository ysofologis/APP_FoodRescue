import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule, DatePipe, DecimalPipe } from '@angular/common';

import {
  AnalyticsApiService,
  ImpactMetricResponse,
  AggregateImpactResponse,
} from '../core/api/analytics-api.service';
import { PublicImpactApiService, PublicImpactSummary } from '../core/api/public-impact-api.service';

/**
 * Staff analytics report (VERIFIER/ADMIN): per-metric rows + aggregate
 * from GET /api/impact/report, cross-checked against the public impact
 * endpoint so the in-app and public numbers use the same data source
 * (FR-IA-01).
 */
@Component({
  selector: 'app-impact-report-page',
  standalone: true,
  imports: [CommonModule, DatePipe, DecimalPipe],
  templateUrl: './impact-report.page.html',
  styleUrl: './impact-report.page.css',
})
export class ImpactReportPage implements OnInit {
  private readonly analytics = inject(AnalyticsApiService);
  private readonly publicApi = inject(PublicImpactApiService);

  readonly metrics = signal<ImpactMetricResponse[]>([]);
  readonly aggregate = signal<AggregateImpactResponse | null>(null);
  readonly network = signal<PublicImpactSummary | null>(null);
  readonly error = signal<string | null>(null);

  ngOnInit(): void {
    this.analytics.getReport().subscribe({
      next: (res) => {
        this.metrics.set(res.metrics);
        this.aggregate.set(res.aggregate);
      },
      error: (err) => this.error.set(this.msg(err, 'Failed to load report')),
    });
    this.publicApi.getPublicImpact().subscribe({
      next: (res) => this.network.set(res),
      error: () => void 0,
    });
  }

  private msg(err: unknown, fallback: string): string {
    const e = err as { error?: { message?: unknown }; message?: unknown };
    const m = e?.error?.message ?? e?.message ?? fallback;
    return Array.isArray(m) ? m.join(', ') : String(m);
  }
}
