import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule, ConfigService as NestConfigService } from '@nestjs/config';
import { CqrsModule } from '@nestjs/cqrs';
import { TypeOrmModule } from '@nestjs/typeorm';

import { AuthAccountAggregate } from './domain/aggregates/auth-account.aggregate';
import { AuthAccountRepository } from './domain/repositories/auth-account.repository';
import { AuthAccountRepositoryImpl } from './infrastructure/repositories/auth-account.repository';
import { AuthAccountProvisioner } from './application/ports/auth-account-provisioner.port';
import { AuthAccountProvisionerImpl } from './infrastructure/provisioning/auth-account-provisioner.impl';
import { JwtTokenIssuer } from './infrastructure/token/jwt-token-issuer.adapter';
import { TokenIssuer } from './application/ports/token-issuer.port';
import { LoginCommandHandler } from './application/commands/login.command';
import { AuthController } from './presentation/auth.controller';
import { JwtAuthGuard } from './presentation/jwt-auth.guard';
import { RolesGuard } from './presentation/roles.guard';
import { AuthBootstrap } from './auth.bootstrap';

@Module({
  imports: [
    TypeOrmModule.forFeature([AuthAccountAggregate]),
    CqrsModule,
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [NestConfigService],
      useFactory: (config: NestConfigService) => {
        // Step 3: the signing secret must come from env config — never
        // a hard-coded fallback. Only NODE_ENV=test (jest/E2E, which set
        // their own random secret) may boot without JWT_SECRET.
        const secret = config.get<string>('JWT_SECRET');
        if (!secret) {
          if (config.get<string>('NODE_ENV', 'development') !== 'test') {
            throw new Error(
              'JWT_SECRET is not configured — set it in .env (see .env.example) before starting the API',
            );
          }
        }
        return {
          secret: secret ?? 'test-only-insecure-secret',
          expiresIn: config.get<string>('JWT_EXPIRES_IN', '24h'),
        };
      },
    }),
  ],
  controllers: [AuthController],
  providers: [
    { provide: AuthAccountRepository, useClass: AuthAccountRepositoryImpl },
    { provide: AuthAccountProvisioner, useClass: AuthAccountProvisionerImpl },
    AuthAccountProvisionerImpl,
    { provide: TokenIssuer, useClass: JwtTokenIssuer },
    LoginCommandHandler,
    JwtAuthGuard,
    RolesGuard,
    AuthBootstrap,
  ],
  exports: [JwtAuthGuard, RolesGuard, TokenIssuer, AuthAccountProvisioner, AuthAccountRepository],
})
export class AuthModule {}