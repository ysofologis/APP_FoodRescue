import { Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';

/**
 * ACL service for the Analytics bounded context. The per-user impact
 * reads (GET /api/donors/:id/impact, GET /api/recipients/:id/impact)
 * and the public dashboard already live on DonorApiService /
 * PublicImpactApiService; this service adds the staff-level report so
 * the analytics feature reuses the same endpoints as the rest of the
 * app (FR-IA-01: one source of truth for impact numbers).
 */
export interface ImpactMetricResponse {
  id: string;
  donorId: string;
  recipientId: string;
  mealsSaved: number;
  co2KgAvoided: number;
  kgDelivered: number;
  nutritionalSummary: Record<string, unknown>;
  recordedAt: string;
  status: string;
}

export interface AggregateImpactResponse {
  totalMealsSaved: number;
  totalCo2Avoided: number;
  totalKgDelivered: number;
}

export interface ImpactReportResponse {
  metrics: ImpactMetricResponse[];
  aggregate: AggregateImpactResponse;
}

@Injectable({ providedIn: 'root' })
export class AnalyticsApiService {
  constructor(private readonly http: HttpClient) {}

  /** GET /api/impact/report — VERIFIER/ADMIN only (Step 3 RBAC map). */
  getReport(opts?: {
    donorId?: string;
    recipientId?: string;
  }): Observable<ImpactReportResponse> {
    const params: Record<string, string> = {};
    if (opts?.donorId) params['donorId'] = opts.donorId;
    if (opts?.recipientId) params['recipientId'] = opts.recipientId;
    return this.http.get<ImpactReportResponse>('/api/impact/report', {
      params,
    });
  }
}
