import { Component, OnInit, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';

import { RecipientResponse } from '../core/api/recipient-api.service';
import {
  DisputeResponse,
  TrustApiService,
  VerifiableOrgType,
  VerifierResponse,
} from '../core/api/trust-api.service';
import {
  canResolveDispute,
  validateBlacklistReason,
  validateResolution,
  validateVerifyForm,
} from '../core/api/trust-mappers';

/**
 * FR-TV-01/02/03 verifier dashboard: pending applications (the
 * recipient directory is the backend's staff queue), verify/blacklist
 * actions with reason logging, and the dispute queue with resolution.
 * Route /trust is VERIFIER/ADMIN only (Step 3 roleGuard).
 */
@Component({
  selector: 'app-verification-dashboard',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './verification-dashboard.page.html',
  styleUrl: './verification-dashboard.page.css',
})
export class VerificationDashboardPage implements OnInit {
  private readonly trust = inject(TrustApiService);

  readonly applicants = signal<RecipientResponse[]>([]);
  readonly disputes = signal<DisputeResponse[]>([]);
  readonly verifiers = signal<VerifierResponse[]>([]);
  readonly loadError = signal<string | null>(null);
  readonly notice = signal<string | null>(null);
  readonly busy = signal<string | null>(null);

  // verify / blacklist form
  orgId = '';
  orgType: VerifiableOrgType = 'DONOR';
  notes = '';
  blacklistReason = '';
  formErrors = signal<string[]>([]);

  // dispute resolution
  resolution = '';
  resolvingId = signal<string | null>(null);
  resolveErrors = signal<string[]>([]);

  ngOnInit(): void {
    this.refresh();
  }

  refresh(): void {
    this.trust.listPendingApplications().subscribe({
      next: (res) => this.applicants.set(res),
      error: (err) => this.loadError.set(this.msg(err, 'Failed to load applications')),
    });
    this.trust.listDisputes({ openOnly: true }).subscribe({
      next: (res) => this.disputes.set(res),
      error: () => {
        // openOnly=false returns [] server-side; an error here only
        // means the dispute panel is unavailable — record it visibly.
        this.loadError.set('Dispute queue unavailable for this account');
      },
    });
    this.trust.listVerifiers(true).subscribe({
      next: (res) => this.verifiers.set(res),
      error: () => void 0,
    });
  }

  verify(organizationId?: string, organizationType: VerifiableOrgType = 'RECIPIENT'): void {
    this.orgId = organizationId ?? this.orgId;
    this.orgType = organizationId ? organizationType : this.orgType;
    const errors = validateVerifyForm({
      organizationId: this.orgId,
      organizationType: this.orgType,
      notes: this.notes,
    });
    this.formErrors.set(errors);
    if (errors.length > 0) return;

    this.busy.set('verify:' + this.orgId);
    this.notice.set(null);
    this.trust
      .verifyOrganization({
        organizationId: this.orgId,
        organizationType: this.orgType,
        notes: this.notes.trim() || undefined,
      })
      .subscribe({
        next: () => {
          this.busy.set(null);
          this.notice.set(`Verified ${this.orgType} ${this.orgId}.`);
          this.orgId = '';
          this.notes = '';
          this.refresh();
        },
        error: (err) => {
          this.busy.set(null);
          this.formErrors.set([this.msg(err, 'Verification failed')]);
        },
      });
  }

  blacklist(): void {
    const idErrors = validateVerifyForm({
      organizationId: this.orgId,
      organizationType: this.orgType,
      notes: '',
    });
    const reasonErrors = validateBlacklistReason(this.blacklistReason);
    const errors = [...idErrors, ...reasonErrors];
    this.formErrors.set(errors);
    if (errors.length > 0) return;

    this.busy.set('blacklist:' + this.orgId);
    this.trust
      .blacklistOrganization({
        organizationId: this.orgId,
        organizationType: this.orgType,
        reason: this.blacklistReason.trim(),
      })
      .subscribe({
        next: () => {
          this.busy.set(null);
          this.notice.set(`Blacklisted ${this.orgType} ${this.orgId}.`);
          this.orgId = '';
          this.blacklistReason = '';
          this.refresh();
        },
        error: (err) => {
          this.busy.set(null);
          this.formErrors.set([this.msg(err, 'Blacklist failed')]);
        },
      });
  }

  openResolve(dispute: DisputeResponse): void {
    this.resolvingId.set(dispute.id);
    this.resolution = '';
    this.resolveErrors.set([]);
  }

  cancelResolve(): void {
    this.resolvingId.set(null);
    this.resolveErrors.set([]);
  }

  resolve(disputeId: string): void {
    const errors = validateResolution(this.resolution);
    this.resolveErrors.set(errors);
    if (errors.length > 0) return;

    this.busy.set('resolve:' + disputeId);
    this.trust.resolveDispute(disputeId, this.resolution.trim()).subscribe({
      next: () => {
        this.busy.set(null);
        this.resolvingId.set(null);
        this.notice.set('Dispute resolved.');
        this.refresh();
      },
      error: (err) => {
        this.busy.set(null);
        this.resolveErrors.set([this.msg(err, 'Resolve failed')]);
      },
    });
  }

  canResolve = (d: DisputeResponse): boolean => canResolveDispute(d.status);

  private msg(err: unknown, fallback: string): string {
    const e = err as { error?: { message?: unknown }; message?: unknown };
    const m = e?.error?.message ?? e?.message ?? fallback;
    return Array.isArray(m) ? m.join(', ') : String(m);
  }
}
