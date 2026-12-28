import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { TrustApiService } from './trust-api.service';

/**
 * ACL contract pins (FR-TV): the exact /api routes + payloads the
 * verifier dashboard depends on.
 */
describe('TrustApiService (ACL routes)', () => {
  let api: TrustApiService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    api = TestBed.inject(TrustApiService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('lists the org application queue via /api/recipients?verifiedOnly=false', () => {
    api.listPendingApplications().subscribe();
    const req = httpMock.expectOne('/api/recipients?verifiedOnly=false');
    expect(req.request.method).toBe('GET');
    req.flush([]);
  });

  it('posts verification to /api/verifications', () => {
    api
      .verifyOrganization({ organizationId: 'o1', organizationType: 'RECIPIENT' })
      .subscribe();
    const req = httpMock.expectOne('/api/verifications');
    expect(req.request.body).toEqual({
      organizationId: 'o1',
      organizationType: 'RECIPIENT',
    });
    req.flush({});
  });

  it('posts blacklist to /api/verifications/blacklist with a reason', () => {
    api
      .blacklistOrganization({
        organizationId: 'o1',
        organizationType: 'RECIPIENT',
        reason: 'fake docs',
      })
      .subscribe();
    const req = httpMock.expectOne('/api/verifications/blacklist');
    expect(req.request.body.reason).toBe('fake docs');
    req.flush({});
  });

  it('resolves disputes at /api/disputes/:id/resolve', () => {
    api.resolveDispute('d1', 'food quality confirmed fine').subscribe();
    const req = httpMock.expectOne('/api/disputes/d1/resolve');
    expect(req.request.body.resolution).toBe('food quality confirmed fine');
    req.flush({});
  });
});
