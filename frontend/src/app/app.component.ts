import { Component, DestroyRef, inject, OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { Title } from '@angular/platform-browser';
import {
  NavigationEnd,
  Router,
  RouterLink,
  RouterOutlet,
} from '@angular/router';
import { filter } from 'rxjs';
import { AuthService } from './core/auth/auth.service';

const TITLES: Record<string, string> = {
  '': 'Public Impact',
  impact: 'Public Impact',
  login: 'Sign in',
  donor: 'Donor Dashboard',
  recipient: 'Recipient Dashboard',
  'donor-register': 'Register as a Donor',
  'recipient-register': 'Register as a Recipient',
  logistics: 'Distribution Runs',
  trust: 'Trust & Verification',
  analytics: 'Impact Analytics',
};

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [CommonModule, RouterOutlet, RouterLink],
  templateUrl: './app.component.html',
  styleUrl: './app.component.css',
})
export class AppComponent implements OnInit {
  readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly title = inject(Title);
  private readonly destroyRef = inject(DestroyRef);

  ngOnInit(): void {
    this.router.events
      .pipe(
        filter((e): e is NavigationEnd => e instanceof NavigationEnd),
        takeUntilDestroyed(this.destroyRef),
      )
      .forEach((e) => {
        const segs = e.url.split('?')[0].split('/').filter(Boolean);
        const key = segs[1] === 'register' ? `${segs[0]}-register` : (segs[0] ?? '');
        this.title.setTitle(`${TITLES[key] ?? 'Food Rescue'} — Food Rescue`);
      });
  }

  logout(): void {
    this.auth.logout();
    this.router.navigate(['/login']);
  }
}