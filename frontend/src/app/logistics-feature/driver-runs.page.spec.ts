import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { AuthService, Role } from '../core/auth/auth.service';
import {
  LogisticsApiService,
  DistributionRunResponse,
} from '../core/api/logistics-api.service';
import { DriverRunsPage } from './driver-runs.page';

/**
 * Component behaviour pinned at the ACL boundary: the driver board
 * requests /api/distribution-runs (never mocked further down), the
 * create-run POST carries the mapped DTO, and validation errors block
 * submission client-side (§7.2).
 */
@Component({ selector: 'app-stub', template: '' })
class StubComponent {}

function fakeAuth(role: Role, linkedId: string) {
  return {
    isAuthenticated: () => true,
    role: () => role,
    linkedId: () => linkedId,
    getToken: () => 'tok',
  } as unknown as AuthService;
}

const RUN: DistributionRunResponse = {
  id: 'aaaa0000-0000-4000-8000-000000000001',
  name: 'Tuesday round',
  driverId: 'drv-1',
  listingIds: ['l1'],
  scheduledPickup: '2026-03-01T09:30:00.000Z',
  status: 'SCHEDULED',
};

describe('DriverRunsPage (logistics board)', () => {
  let httpMock: HttpTestingController;

  function setup() {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: 'logistics', component: StubComponent }]),
        { provide: AuthService, useValue: fakeAuth('DRIVER', '00000000-0000-4000-8000-000000000002') },
      ],
    });
    httpMock = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(DriverRunsPage);
    return fixture;
  }

  it('loads the run board over /api/distribution-runs', () => {
    const fixture = setup();
    fixture.detectChanges();

    const board = httpMock.expectOne((req) =>
      req.urlWithParams.startsWith('/api/distribution-runs'),
    );
    expect(board.request.method).toBe('GET');
    board.flush([RUN]);

    const claims = httpMock.match((req) => req.url.startsWith('/api/listings'));
    claims.forEach((c) => c.flush([]));

    expect(fixture.componentInstance.runs().length).toBe(1);
    httpMock.verify();
  });

  it('does not submit an invalid form (client-side invariant first)', () => {
    const fixture = setup();
    fixture.detectChanges();
    httpMock.expectOne((r) => r.url.startsWith('/api/distribution-runs')).flush([RUN]);
    httpMock.match((r) => r.url.startsWith('/api/listings')).forEach((c) => c.flush([]));

    const cmp = fixture.componentInstance;
    cmp.model.name = 'x'; // too short
    cmp.model.listingIds = [];
    cmp.submit();

    expect(cmp.formErrors().length).toBeGreaterThan(0);
    // No POST left the app:
    httpMock.expectNone((r) => r.method === 'POST');
  });

  it('posts the mapped DTO when the form is valid', () => {
    const fixture = setup();
    fixture.detectChanges();
    httpMock.expectOne((r) => r.url.startsWith('/api/distribution-runs')).flush([RUN]);
    httpMock.match((r) => r.url.startsWith('/api/listings')).forEach((c) => c.flush([]));

    const cmp = fixture.componentInstance;
    cmp.model = {
      name: 'Friday sweep',
      driverId: '00000000-0000-4000-8000-000000000002',
      listingIds: ['00000000-0000-4000-8000-000000000009'],
      scheduledPickup: '2026-03-02T08:00',
      routeNotes: '',
    };
    cmp.submit();

    const post = httpMock.expectOne('/api/distribution-runs');
    expect(post.request.method).toBe('POST');
    expect(post.request.body.name).toBe('Friday sweep');
    expect(post.request.body.listingIds).toEqual(['00000000-0000-4000-8000-000000000009']);
    expect(post.request.body.scheduledPickup).toBe(
      new Date('2026-03-02T08:00').toISOString(),
    );
    post.flush(RUN);

    // creating a run refreshes the board
    httpMock.expectOne((r) => r.method === 'GET' && r.url.startsWith('/api/distribution-runs')).flush([RUN]);
    httpMock.verify();
  });
});
