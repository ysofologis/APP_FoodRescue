import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';

/**
 * ACL service for the Logistics bounded context
 * (backend DistributionRunsController). Shapes mirror
 * DistributionRunResponseDto / the request DTOs.
 */
export interface DistributionRunResponse {
  id: string;
  name: string;
  driverId: string;
  listingIds: string[];
  scheduledPickup: string;
  routeNotes?: string;
  status: string;
  pickedUpAt?: string;
  deliveredAt?: string;
}

export interface CreateRunDto {
  name: string;
  driverId: string;
  listingIds: string[];
  /** ISO-8601 date-time (validated server-side with @IsDateString). */
  scheduledPickup: string;
  routeNotes?: string;
}

export interface CancelRunDto {
  runId: string;
  reason: string;
}

export interface AssignDriverDto {
  runId: string;
  driverId: string;
}

@Injectable({ providedIn: 'root' })
export class LogisticsApiService {
  constructor(private readonly http: HttpClient) {}

  /**
   * GET /api/distribution-runs — authenticated; the server narrows a
   * DRIVER token to its own runs automatically (Step 3 RBAC map).
   */
  listRuns(opts?: {
    driverId?: string;
    status?: string;
  }): Observable<DistributionRunResponse[]> {
    const params: Record<string, string> = {};
    if (opts?.driverId) params['driverId'] = opts.driverId;
    if (opts?.status) params['status'] = opts.status;
    return this.http.get<DistributionRunResponse[]>('/api/distribution-runs', {
      params,
    });
  }

  createRun(dto: CreateRunDto): Observable<DistributionRunResponse> {
    return this.http.post<DistributionRunResponse>('/api/distribution-runs', dto);
  }

  assignDriver(runId: string, driverId: string): Observable<DistributionRunResponse> {
    return this.http.post<DistributionRunResponse>(
      `/api/distribution-runs/${runId}/assign-driver`,
      { runId, driverId } satisfies AssignDriverDto,
    );
  }

  /** FR-LT-04 donor-side confirmation (server enforces party checks). */
  confirmPickup(runId: string): Observable<DistributionRunResponse> {
    return this.http.post<DistributionRunResponse>(
      `/api/distribution-runs/${runId}/confirm-pickup`,
      {},
    );
  }

  /** FR-LT-04 receipt-side confirmation (server enforces party checks). */
  confirmDelivery(runId: string): Observable<DistributionRunResponse> {
    return this.http.post<DistributionRunResponse>(
      `/api/distribution-runs/${runId}/confirm-delivery`,
      {},
    );
  }

  cancelRun(runId: string, reason: string): Observable<DistributionRunResponse> {
    return this.http.post<DistributionRunResponse>(
      `/api/distribution-runs/${runId}/cancel`,
      { runId, reason } satisfies CancelRunDto,
    );
  }
}
