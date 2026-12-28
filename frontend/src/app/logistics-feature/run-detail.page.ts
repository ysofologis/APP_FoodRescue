import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule, DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { Observable } from 'rxjs';

import {
  LogisticsApiService,
  DistributionRunResponse,
} from '../core/api/logistics-api.service';
import {
  DonorApiService,
  ListingResponse,
} from '../core/api/donor-api.service';
import { runActionsFor, validateCancelReason } from '../core/api/logistics-mappers';

/**
 * Run detail + the FR-LT-04 action surface: assign (staff), confirm
 * pickup (donor side), confirm delivery (receipt side), cancel. The
 * backend does not expose GET /distribution-runs/:id, so the page
 * loads the list and finds the run by id (demo-scale dataset).
 */
@Component({
  selector: 'app-run-detail-page',
  standalone: true,
  imports: [CommonModule, DatePipe, FormsModule, RouterLink],
  templateUrl: './run-detail.page.html',
  styleUrl: './run-detail.page.css',
})
export class RunDetailPage implements OnInit {
  private readonly logistics = inject(LogisticsApiService);
  private readonly donorApi = inject(DonorApiService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);

  readonly runId = signal(this.route.snapshot.paramMap.get('id') ?? '');
  readonly run = signal<DistributionRunResponse | null>(null);
  readonly listings = signal<ListingResponse[]>([]);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  readonly notice = signal<string | null>(null);
  readonly busy = signal<string | null>(null);

  cancelReason = '';
  assignDriverId = '';

  readonly actions = signal(runActionsFor(''));

  ngOnInit(): void {
    this.actions.set(runActionsFor(this.run()?.status ?? ''));
    this.load();
  }

  load(): void {
    const id = this.runId();
    this.loading.set(true);
    this.error.set(null);
    this.logistics.listRuns().subscribe({
      next: (runs) => {
        const found = runs.find((r) => r.id === id) ?? null;
        this.run.set(found);
        this.actions.set(runActionsFor(found?.status ?? ''));
        this.loading.set(false);
        if (!found) {
          this.error.set(`Run not found: ${id}`);
          return;
        }
        this.loadListings(found.listingIds);
      },
      error: (err) => {
        this.loading.set(false);
        this.error.set(this.extractMessage(err, 'Failed to load run'));
      },
    });
  }

  private loadListings(ids: string[]): void {
    // The run response carries only listing ids; resolve titles through
    // the listings read API (best-effort; unresolvable ids still show).
    if (ids.length === 0) {
      this.listings.set([]);
      return;
    }
    this.donorApi.listListings().subscribe({
      next: (all) => this.listings.set(all.filter((l) => ids.includes(l.id))),
      error: () => this.listings.set([]),
    });
  }

  listingTitle(id: string): string {
    return this.listings().find((l) => l.id === id)?.title ?? '(unknown listing)';
  }

  confirmPickup(): void {
    this.act('pickup', (id) => this.logistics.confirmPickup(id), 'Pickup confirmed — run is IN_TRANSIT.');
  }

  confirmDelivery(): void {
    this.act('delivery', (id) => this.logistics.confirmDelivery(id), 'Delivery confirmed — run is DELIVERED.');
  }

  assignDriver(): void {
    const driverId = this.assignDriverId.trim();
    if (!driverId) {
      this.error.set('Enter a driver organisation id to assign.');
      return;
    }
    this.act(
      'assign',
      () => this.logistics.assignDriver(this.runId(), driverId),
      'Driver assigned to this run.',
    );
    this.assignDriverId = '';
  }

  cancel(): void {
    const errors = validateCancelReason(this.cancelReason);
    if (errors.length > 0) {
      this.error.set(errors[0]);
      return;
    }
    this.act(
      'cancel',
      () => this.logistics.cancelRun(this.runId(), this.cancelReason.trim()),
      'Run cancelled.',
    );
    this.cancelReason = '';
  }

  back(): void {
    this.router.navigate(['/logistics']);
  }

  private act(
    busyKey: string,
    call: (id: string) => Observable<DistributionRunResponse>,
    okMessage: string,
  ): void {
    const id = this.runId();
    this.busy.set(busyKey);
    this.error.set(null);
    this.notice.set(null);
    call(id).subscribe({
      next: (run) => {
        this.busy.set(null);
        this.run.set(run);
        this.actions.set(runActionsFor(run.status));
        this.notice.set(okMessage);
      },
      error: (err) => {
        this.busy.set(null);
        this.error.set(this.extractMessage(err, 'Action failed'));
      },
    });
  }

  private extractMessage(err: unknown, fallback: string): string {
    const e = err as { error?: { message?: unknown }; message?: unknown };
    const m = e?.error?.message ?? e?.message ?? fallback;
    return Array.isArray(m) ? m.join(', ') : String(m);
  }
}
