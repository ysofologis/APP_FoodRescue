import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule, DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

import { AuthService } from '../core/auth/auth.service';
import {
  LogisticsApiService,
  DistributionRunResponse,
} from '../core/api/logistics-api.service';
import {
  DonorApiService,
  ListingResponse,
} from '../core/api/donor-api.service';
import {
  RunFormModel,
  toCreateRunDto,
  validateRunForm,
} from '../core/api/logistics-mappers';

/**
 * FR-LT-04 driver surface: schedule board for my runs + create-run
 * form over CLAIMED listings. Role-guarded at /logistics
 * (DRIVER/VERIFIER/ADMIN). The backend narrows DRIVER tokens to their
 * own runs automatically; staff see the whole board.
 */
@Component({
  selector: 'app-driver-runs-page',
  standalone: true,
  imports: [CommonModule, DatePipe, FormsModule, RouterLink],
  templateUrl: './driver-runs.page.html',
  styleUrl: './driver-runs.page.css',
})
export class DriverRunsPage implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly logistics = inject(LogisticsApiService);
  private readonly donorApi = inject(DonorApiService);

  readonly runs = signal<DistributionRunResponse[]>([]);
  readonly claimedListings = signal<ListingResponse[]>([]);
  readonly runsError = signal<string | null>(null);
  readonly formErrors = signal<string[]>([]);
  readonly submitting = signal(false);
  readonly createdRun = signal<DistributionRunResponse | null>(null);

  readonly driverId = this.auth.linkedId;
  readonly isDriver = this.auth.role() === 'DRIVER';

  model: RunFormModel = {
    name: '',
    driverId: '',
    listingIds: [],
    scheduledPickup: this.defaultPickupLocal(),
    routeNotes: '',
  };

  ngOnInit(): void {
    // A signed-in driver pre-assigns themselves (the API only lets a
    // DRIVER token assign its own linkedId; staff may type another).
    this.model.driverId = this.auth.linkedId() ?? '';
    this.refresh();
    this.donorApi.listListings({ status: 'CLAIMED' }).subscribe({
      next: (res) => this.claimedListings.set(res),
      error: () => {
        // Non-fatal: the run can still be created by listing ids;
        // the picker is a convenience. runsError stays untouched.
      },
    });
  }

  refresh(): void {
    this.logistics.listRuns().subscribe({
      next: (res) => {
        this.runs.set(res);
        this.runsError.set(null);
      },
      error: (err) =>
        this.runsError.set(this.extractMessage(err, 'Failed to load runs')),
    });
  }

  toggleListing(listingId: string): void {
    const current = this.model.listingIds;
    this.model.listingIds = current.includes(listingId)
      ? current.filter((id) => id !== listingId)
      : [...current, listingId];
  }

  isListingSelected(listingId: string): boolean {
    return this.model.listingIds.includes(listingId);
  }

  submit(): void {
    // §7.2: mirror the aggregate invariants client-side before submit;
    // the server-side use-case checks stay authoritative.
    const errors = validateRunForm(this.model);
    this.formErrors.set(errors);
    if (errors.length > 0) return;

    this.submitting.set(true);
    this.createdRun.set(null);
    this.logistics.createRun(toCreateRunDto(this.model)).subscribe({
      next: (run) => {
        this.submitting.set(false);
        this.createdRun.set(run);
        this.refresh();
      },
      error: (err) => {
        this.submitting.set(false);
        this.formErrors.set([this.extractMessage(err, 'Failed to create run')]);
      },
    });
  }

  trackRun(_i: number, run: DistributionRunResponse): string {
    return run.id;
  }

  private defaultPickupLocal(): string {
    const d = new Date(Date.now() + 2 * 60 * 60 * 1000);
    const pad = (n: number) => n.toString().padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  private extractMessage(err: unknown, fallback: string): string {
    const e = err as { error?: { message?: unknown }; message?: unknown };
    const m = e?.error?.message ?? e?.message ?? fallback;
    return Array.isArray(m) ? m.join(', ') : String(m);
  }
}
