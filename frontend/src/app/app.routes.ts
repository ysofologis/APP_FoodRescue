import { Routes } from '@angular/router';

import { DonorDashboardComponent } from './donor-feature/donor-dashboard.component';
import { DonorRegisterPage } from './donor-feature/donor-register.page';
import { RecipientDashboardComponent } from './recipient-feature/recipient-dashboard.component';
import { RecipientRegisterPage } from './recipient-feature/recipient-register.page';
import { LoginPage } from './core/auth/login/login.page';
import { PublicImpactPage } from './shared/public-impact/public-impact.page';
import { authGuard, roleGuard } from './core/auth/auth.guard';

/**
 * Step 3 role map (mirrors the backend guard matrix):
 *  - /register/* are PUBLIC — registration provisions the auth account,
 *    so it must be reachable before login (previously they sat behind
 *    the token-presence guard, which made first-time registration
 *    impossible without an account that only registration creates).
 *  - /donor      DONOR only (dashboard uses the token's linkedId)
 *  - /recipient  RECIPIENT only
 */
export const routes: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'impact' },
  { path: 'login', component: LoginPage },
  { path: 'impact', component: PublicImpactPage },

  // Registration is public (pre-login); declared before the guarded
  // parents so the flat paths win.
  { path: 'donor/register', component: DonorRegisterPage },
  { path: 'recipient/register', component: RecipientRegisterPage },

  {
    path: 'donor',
    canActivate: [roleGuard('DONOR')],
    children: [{ path: '', component: DonorDashboardComponent }],
  },

  {
    path: 'recipient',
    canActivate: [roleGuard('RECIPIENT')],
    children: [{ path: '', component: RecipientDashboardComponent }],
  },

  { path: '**', redirectTo: 'impact' },
];
