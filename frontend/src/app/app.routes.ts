import { Routes } from '@angular/router';

import { DonorDashboardComponent } from './donor-feature/donor-dashboard.component';
import { DonorRegisterPage } from './donor-feature/donor-register.page';
import { RecipientDashboardComponent } from './recipient-feature/recipient-dashboard.component';
import { RecipientRegisterPage } from './recipient-feature/recipient-register.page';
import { LoginPage } from './core/auth/login/login.page';
import { PublicImpactPage } from './shared/public-impact/public-impact.page';
import { DriverRunsPage } from './logistics-feature/driver-runs.page';
import { RunDetailPage } from './logistics-feature/run-detail.page';
import { VerificationDashboardPage } from './trust-feature/verification-dashboard.page';
import { DonorImpactPage } from './analytics-feature/donor-impact.page';
import { RecipientImpactPage } from './analytics-feature/recipient-impact.page';
import { ImpactReportPage } from './analytics-feature/impact-report.page';
import { authGuard, roleGuard } from './core/auth/auth.guard';

/**
 * Step 3 role map (mirrors the backend guard matrix):
 *  - /register/* are PUBLIC — registration provisions the auth account,
 *    so it must be reachable before login (previously they sat behind
 *    the token-presence guard, which made first-time registration
 *    impossible without an account that only registration creates).
 *  - /donor      DONOR only (dashboard uses the token's linkedId)
 *  - /recipient  RECIPIENT only
 *  - /logistics  DRIVER (schedule board + FR-LT-04 confirmations);
 *                VERIFIER/ADMIN included as the backend staff role
 *  - /trust      VERIFIER/ADMIN only (FR-TV dashboard)
 *  - /analytics/* donor & recipient impact views + staff report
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

  {
    path: 'logistics',
    canActivate: [roleGuard('DRIVER', 'VERIFIER', 'ADMIN')],
    children: [
      { path: '', component: DriverRunsPage },
      { path: ':id', component: RunDetailPage },
    ],
  },

  {
    path: 'trust',
    canActivate: [roleGuard('VERIFIER', 'ADMIN')],
    children: [{ path: '', component: VerificationDashboardPage }],
  },

  {
    path: 'analytics',
    canActivate: [authGuard],
    children: [
      {
        path: 'donor',
        canActivate: [roleGuard('DONOR')],
        component: DonorImpactPage,
      },
      {
        path: 'recipient',
        canActivate: [roleGuard('RECIPIENT')],
        component: RecipientImpactPage,
      },
      {
        path: 'report',
        canActivate: [roleGuard('VERIFIER', 'ADMIN')],
        component: ImpactReportPage,
      },
    ],
  },

  { path: '**', redirectTo: 'impact' },
];
