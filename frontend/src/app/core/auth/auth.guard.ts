import { CanActivateFn, Router } from '@angular/router';
import { inject } from '@angular/core';
import { AuthService, Role } from './auth.service';

/**
 * Any-authenticated guard (token present). Kept for routes that every
 * signed-in role may open; prefer `roleGuard(...)` where the route
 * belongs to one role (Step 3: role-aware routing).
 */
export const authGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  if (auth.isAuthenticated()) {
    return true;
  }
  router.navigate(['/login']);
  return false;
};

/**
 * Role-aware route guard: requires a token AND that the token's role is
 * one of `roles`. Wrong role after login → public impact page (the only
 * view every visitor may see); no token → login.
 */
export function roleGuard(...roles: Role[]): CanActivateFn {
  return () => {
    const auth = inject(AuthService);
    const router = inject(Router);
    if (!auth.isAuthenticated()) {
      router.navigate(['/login']);
      return false;
    }
    const role = auth.role();
    if (role && roles.includes(role)) {
      return true;
    }
    router.navigate(['/impact']);
    return false;
  };
}
