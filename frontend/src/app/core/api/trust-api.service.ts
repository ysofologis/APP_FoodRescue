import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';

import { RecipientResponse } from './recipient-api.service';

/**
 * ACL service for the Trust & Verification bounded context
 * (backend TrustController + the verifier-facing reads on
 * DonorsController/RecipientsController).
 */
export interface VerifierResponse {
  id: string;
  name: string;
  role: string;
  active: boolean;
  permissions: string[];
}

export interface DisputeResponse {
  id: string;
  listingId: string;
  openedBy: string;
  reason: string;
  status: string;
  resolution?: string;
  resolvedBy?: string;
  openedAt: string;
  resolvedAt?: string;
}

export type VerifiableOrgType = 'DONOR' | 'RECIPIENT';

export interface VerifyOrganizationDto {
  organizationId: string;
  organizationType: VerifiableOrgType;
  notes?: string;
}

export interface BlacklistOrganizationDto {
  organizationId: string;
  organizationType: VerifiableOrgType;
  reason: string;
}

export interface ResolveDisputeDto {
  disputeId: string;
  resolution: string;
}

@Injectable({ providedIn: 'root' })
export class TrustApiService {
  constructor(private readonly http: HttpClient) {}

  /**
   * FR-TV-01 queue. The recipient directory is the only backend list
   * that exposes PENDING applications to VERIFIER/ADMIN; there is no
   * GET /api/donors list endpoint, so donor verification is by id.
   */
  listPendingApplications(): Observable<RecipientResponse[]> {
    return this.http.get<RecipientResponse[]>('/api/recipients', {
      params: { verifiedOnly: 'false' },
    });
  }

  verifyOrganization(dto: VerifyOrganizationDto): Observable<VerifierResponse> {
    return this.http.post<VerifierResponse>('/api/verifications', dto);
  }

  blacklistOrganization(dto: BlacklistOrganizationDto): Observable<VerifierResponse> {
    return this.http.post<VerifierResponse>('/api/verifications/blacklist', dto);
  }

  listDisputes(opts?: { openOnly?: boolean; listingId?: string }): Observable<DisputeResponse[]> {
    const params: Record<string, string> = {};
    if (opts?.openOnly !== undefined) params['openOnly'] = String(opts.openOnly);
    if (opts?.listingId) params['listingId'] = opts.listingId;
    return this.http.get<DisputeResponse[]>('/api/disputes', { params });
  }

  resolveDispute(disputeId: string, resolution: string): Observable<DisputeResponse> {
    return this.http.post<DisputeResponse>(
      `/api/disputes/${disputeId}/resolve`,
      { disputeId, resolution } satisfies ResolveDisputeDto,
    );
  }

  listVerifiers(activeOnly = false): Observable<VerifierResponse[]> {
    return this.http.get<VerifierResponse[]>('/api/verifiers', {
      params: { activeOnly: String(activeOnly) },
    });
  }
}
