import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { ConfigService } from '@nestjs/config';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const config = app.get(ConfigService);

  // All HTTP routes are exposed under /api (e.g. POST /api/auth/login).
  // The frontend services call /api/... and both the dev proxy
  // (frontend/proxy.conf.json) and the production nginx proxy pass the
  // prefix through unchanged, so no path rewrite happens anywhere.
  app.setGlobalPrefix('api');

  const portRaw = config.get('PORT');
  const port = typeof portRaw === 'string' ? parseInt(portRaw, 10) : (portRaw ?? 3000);

  await app.listen(port);

  console.log(`Food Rescue API running on http://localhost:${port}`);
}

bootstrap();