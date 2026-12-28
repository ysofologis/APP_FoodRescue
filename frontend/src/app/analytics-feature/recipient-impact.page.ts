import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule, DecimalPipe } from '@angular/common';
import { RouterLink } from '@angular/router';

import { AuthService } from '../core/auth/auth.service';
import {
  DonorApiService,
  RecipientImpactSummary,
} from '../core/api/donor-api.service';
import { PublicImpactApiService, PublicImpactSummary } from '../core/api/public-impact-api.service';
import { impactShare } from '../core/api/analytics-mappers';

/**
 * FR-IA-01 recipient impact page: meals received by the signed-in
 * recipient against the network totals (same public endpoint as the
 * public impact page). Data comes from GET /api/recipients/:id/impact
 * and GET /api/impact/public.
 */
@Component({
  selector: 'app-recipient-impact-page',
  standalone: true,
  imports: [CommonModule, DecimalPipe, RouterLink],
  templateUrl: './recipient-impact.page.html',
  styleUrl: './recipient-impact.page.css',
})
export class RecipientImpactPage implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly donorApi = inject(DonorApiService);
  private readonly publicApi = inject(PublicImpactApiService);

  readonly impact = signal<RecipientImpactSummary | null>(null);
  readonly network = signal<PublicImpactSummary | null>(null);
  readonly error = signal<string | null>(null);

  readonly recipientId = this.auth.linkedId;

  ngOnInit(): void {
    const id = this.auth.linkedId();
    if (!id) {
      this.error.set('Sign in as a recipient to see your impact.');
      return;
    }
    this.donorApi.getRecipientImpact(id).subscribe({
      next: (res) => this.impact.set(res),
      error: (err) => this.error.set(this.msg(err, 'Failed to load impact')),
    });
    this.publicApi.getPublicImpact().subscribe({
      next: (res) => this.network.set(res),
      error: () => void 0,
    });
  }

  share(mine: number, total: number): string {
    return impactShare(mine, total);
  }

  private msg(err: unknown, fallback: string): string {
    const e = err as { error?: { message?: unknown }; message?: unknown };
    const m = e?.error?.message ?? e?.message ?? fallback;
    return Array.isArray(m) ? m.join(', ') : String(m);
  }
}
