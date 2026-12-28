import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule, DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';

import { AuthService } from '../core/auth/auth.service';
import {
  DonorApiService,
  DonorImpactSummary,
  ListingResponse,
} from '../core/api/donor-api.service';
import { PublicImpactApiService, PublicImpactSummary } from '../core/api/public-impact-api.service';
import { impactShare } from '../core/api/analytics-mappers';

/**
 * FR-IA-01 donor impact page: the signed-in donor's own numbers plus
 * the network totals from the same public endpoint the public impact
 * page uses, and the share of the network each metric represents.
 * Data comes from GET /api/donors/:id/impact and GET /api/impact/public.
 */
@Component({
  selector: 'app-donor-impact-page',
  standalone: true,
  imports: [CommonModule, DecimalPipe, RouterLink],
  templateUrl: './donor-impact.page.html',
  styleUrl: './donor-impact.page.css',
})
export class DonorImpactPage implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly donorApi = inject(DonorApiService);
  private readonly publicApi = inject(PublicImpactApiService);

  readonly impact = signal<DonorImpactSummary | null>(null);
  readonly network = signal<PublicImpactSummary | null>(null);
  readonly listings = signal<ListingResponse[]>([]);
  readonly error = signal<string | null>(null);

  readonly donorId = this.auth.linkedId;

  ngOnInit(): void {
    const id = this.auth.linkedId();
    if (!id) {
      this.error.set('Sign in as a donor to see your impact.');
      return;
    }
    this.donorApi.getDonorImpact(id).subscribe({
      next: (res) => this.impact.set(res),
      error: (err) => this.error.set(this.msg(err, 'Failed to load impact')),
    });
    this.publicApi.getPublicImpact().subscribe({
      next: (res) => this.network.set(res),
      error: () => void 0,
    });
    this.donorApi.listListings({ donorId: id }).subscribe({
      next: (res) => this.listings.set(res),
      error: () => void 0,
    });
  }

  share(mine: number, total: number): string {
    return impactShare(mine, total);
  }

  deliveredCount(): number {
    return this.listings().filter((l) => l.status === 'DISTRIBUTED').length;
  }

  private msg(err: unknown, fallback: string): string {
    const e = err as { error?: { message?: unknown }; message?: unknown };
    const m = e?.error?.message ?? e?.message ?? fallback;
    return Array.isArray(m) ? m.join(', ') : String(m);
  }
}
