import { Subject } from 'rxjs';

import { AuthService, LoginResponse, Role } from './auth.service';

/**
 * AuthService is the client-side auth state machine: login response →
 * signals + localStorage; logout → cleared. Step 5 guards and the
 * driver/verifier pages read these signals, so the state transitions
 * are pinned here. A real Subject flows through the service's
 * tap/catchError operators (no HTTP involved).
 */
describe('AuthService (client auth state)', () => {
  class HttpErrorish extends Error {}

  let auth: AuthService;
  let response: Subject<LoginResponse>;

  beforeEach(() => {
    localStorage.clear();
    response = new Subject<LoginResponse>();
    const fakeHttp = { post: () => response } as never;
    auth = new AuthService(fakeHttp);
  });

  it('starts unauthenticated with empty storage', () => {
    expect(auth.isAuthenticated()).toBe(false);
    expect(auth.role()).toBeNull();
    expect(auth.linkedId()).toBeNull();
    expect(auth.getToken()).toBeNull();
  });

  it('adopts token/role/linkedId on login and persists them', () => {
    let result: LoginResponse | null | undefined;
    auth.login('a@b.c', 'pw').subscribe((res) => (result = res));

    response.next({ accessToken: 'tok', role: 'DRIVER', linkedId: 'drv-1' });

    expect(result?.accessToken).toBe('tok');
    expect(auth.isAuthenticated()).toBe(true);
    expect(auth.role()).toBe('DRIVER' as Role);
    expect(auth.linkedId()).toBe('drv-1');
    expect(auth.getToken()).toBe('tok');
    expect(localStorage.getItem('foodrescue.auth')).toContain('tok');
  });

  it('maps a failed login to null and keeps the state unauthenticated', () => {
    let result: LoginResponse | null | undefined;
    auth.login('a@b.c', 'pw').subscribe((res) => (result = res));

    response.error(new HttpErrorish());

    expect(result).toBeNull();
    expect(auth.isAuthenticated()).toBe(false);
  });

  it('clears signals and storage on logout', () => {
    auth.login('a@b.c', 'pw').subscribe();
    response.next({ accessToken: 'tok', role: 'ADMIN', linkedId: 'v-1' });

    auth.logout();

    expect(auth.isAuthenticated()).toBe(false);
    expect(localStorage.getItem('foodrescue.auth')).toBeNull();
  });
});
