import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, provideRouter } from '@angular/router';

import { AuthService } from '../core/auth/auth.service';
import { LogisticsApiService } from '../core/api/logistics-api.service';
import { DonorApiService } from '../core/api/donor-api.service';
import { RunDetailPage } from './run-detail.page';

const RUN = {
  id: 'aaaa0000-0000-4000-8000-000000000001',
  name: 'Tuesday round',
  driverId: '00000000-0000-4000-8000-000000000002',
  listingIds: ['bbbb0000-0000-4000-8000-000000000001'],
  scheduledPickup: '2026-03-01T09:30:00.000Z',
  status: 'SCHEDULED',
};

/**
 * FR-LT-04 UI happy path: load the run (via the list endpoint, since
 * the backend has no GET /distribution-runs/:id), confirm pickup →
 * IN_TRANSIT, confirm delivery → DELIVERED, and the state machine
 * hides pickup once in transit.
 */
describe('RunDetailPage (pickup → delivery over /api)', () => {
  let httpMock: HttpTestingController;
  let page: RunDetailPage;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: AuthService,
          useValue: {
            isAuthenticated: () => true,
            role: () => 'DRIVER',
            linkedId: () => RUN.driverId,
          },
        },
        { provide: ActivatedRoute, useValue: { snapshot: { paramMap: { get: () => RUN.id } } } },
      ],
    });
    httpMock = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(RunDetailPage);
    fixture.detectChanges();
    page = fixture.componentInstance;
  });

  function drainInitialLoads(run: Record<string, unknown> = RUN) {
    // run board (list endpoint) + listing titles lookup
    httpMock
      .expectOne((r) => r.method === 'GET' && r.url.startsWith('/api/distribution-runs'))
      .flush([run]);
    httpMock.expectOne((r) => r.url.startsWith('/api/listings')).flush([]);
  }

  it('finds the run by id and starts in SCHEDULED with pickup allowed', () => {
    drainInitialLoads();
    expect(page.run()?.id).toBe(RUN.id);
    expect(page.actions().canConfirmPickup).toBe(true);
    expect(page.actions().canConfirmDelivery).toBe(false);
  });

  it('confirm pickup posts to /api/distribution-runs/:id/confirm-pickup and moves to IN_TRANSIT', () => {
    drainInitialLoads();
    page.confirmPickup();
    const req = httpMock.expectOne(`/api/distribution-runs/${RUN.id}/confirm-pickup`);
    expect(req.request.method).toBe('POST');
    req.flush({ ...RUN, status: 'IN_TRANSIT', pickedUpAt: new Date().toISOString() });

    expect(page.run()?.status).toBe('IN_TRANSIT');
    expect(page.actions().canConfirmPickup).toBe(false);
    expect(page.actions().canConfirmDelivery).toBe(true);
    expect(page.notice()).toContain('IN_TRANSIT');
  });

  it('confirm delivery posts to /api/distribution-runs/:id/confirm-delivery and completes', () => {
    drainInitialLoads({ ...RUN, status: 'IN_TRANSIT' });    page.confirmDelivery();
    const req = httpMock.expectOne(`/api/distribution-runs/${RUN.id}/confirm-delivery`);
    req.flush({ ...RUN, status: 'DELIVERED', deliveredAt: new Date().toISOString() });

    expect(page.run()?.status).toBe('DELIVERED');
    expect(page.actions().canCancel).toBe(false);
  });

  it('rejects a too-short cancel reason client-side (§7.2)', () => {
    drainInitialLoads();
    page.cancelReason = 'no';
    page.cancel();
    expect(page.error()).toContain('at least 3 characters');
    httpMock.expectNone((r) => r.method === 'POST' && r.url.endsWith('/cancel'));
  });

  it('surfaces a server rejection on pickup without changing state', () => {
    drainInitialLoads();
    page.confirmPickup();
    const req = httpMock.expectOne(`/api/distribution-runs/${RUN.id}/confirm-pickup`);
    req.flush({ message: 'Pickup confirmation requires the donor' }, { status: 403, statusText: 'Forbidden' });

    expect(page.run()?.status).toBe('SCHEDULED');
    expect(page.error()).toContain('requires the donor');
  });
});
