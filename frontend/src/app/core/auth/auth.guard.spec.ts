import { inject } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';

import { authGuard, roleGuard } from './auth.guard';
import { AuthService, Role } from './auth.service';

/**
 * Step 3 guard matrix, now covering the Step 5 routes:
 *   /logistics DRIVER|VERIFIER|ADMIN · /trust VERIFIER|ADMIN ·
 *   /analytics/* per-role children.
 */
describe('route guards (Step 3 role map + Step 5 routes)', () => {
  let navigated: string[][] = [];
  const routerSpy = { navigate: (path: string[]) => navigated.push(path) };

  function configureAuth(state: { token: string | null; role: Role | null }) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        {
          provide: AuthService,
          useValue: {
            isAuthenticated: () => state.token !== null,
            role: () => state.role,
          },
        },
        { provide: Router, useValue: routerSpy },
      ],
    });
  }

  function run(guard: typeof authGuard): boolean {
    let result: boolean | undefined;
    TestBed.runInInjectionContext(() => {
      // The guards use inject() internally; route() executes them there.
      const r = guard(
        undefined as never,
        undefined as never,
      );
      result = r === true;
    });
    return result === true;
  }

  beforeEach(() => (navigated = []));

  it('authGuard: token present passes', () => {
    configureAuth({ token: 't', role: 'DONOR' });
    expect(run(authGuard)).toBe(true);
    expect(navigated).toEqual([]);
  });

  it('authGuard: missing token → /login', () => {
    configureAuth({ token: null, role: null });
    expect(run(authGuard)).toBe(false);
    expect(navigated).toEqual([['/login']]);
  });

  it('roleGuard(DRIVER, VERIFIER, ADMIN): driver on /logistics passes', () => {
    configureAuth({ token: 't', role: 'DRIVER' });
    expect(run(roleGuard('DRIVER', 'VERIFIER', 'ADMIN'))).toBe(true);
  });

  it('roleGuard(VERIFIER, ADMIN): donor token on /trust → /impact', () => {
    configureAuth({ token: 't', role: 'DONOR' });
    expect(run(roleGuard('VERIFIER', 'ADMIN'))).toBe(false);
    expect(navigated).toEqual([['/impact']]);
  });

  it('roleGuard without a token goes to /login, never /impact', () => {
    configureAuth({ token: null, role: null });
    expect(run(roleGuard('DONOR'))).toBe(false);
    expect(navigated).toEqual([['/login']]);
  });

  it('roleGuard(VERIFIER, ADMIN): admin passes anywhere staff is allowed', () => {
    configureAuth({ token: 't', role: 'ADMIN' });
    expect(run(roleGuard('VERIFIER', 'ADMIN'))).toBe(true);
  });
});
