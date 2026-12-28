import { Controller, Get } from '@nestjs/common';

/**
 * Step 4 defect fix: docker-compose (and docker-compose.dev) healthchecks
 * targeted /health, which no controller served, so the API container was
 * permanently unhealthy. This minimal endpoint is deliberately
 * unauthenticated (a healthcheck cannot carry a JWT) and lives behind
 * the global /api prefix — the compose files now probe /api/health.
 *
 * Kept dependency-free on purpose (process-liveness style): a 200 means
 * the Nest HTTP layer is up; DB/EventBus readiness checks are Step 6
 * demo-hardening territory (docs/STEP4-DOMAIN-GAPS-REPORT.md).
 */
@Controller('health')
export class HealthController {
  @Get()
  health(): { status: 'ok'; service: string; time: string } {
    return {
      status: 'ok',
      service: 'food-rescue-api',
      time: new Date().toISOString(),
    };
  }
}
