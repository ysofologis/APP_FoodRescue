import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Request } from 'express';
import { TokenIssuer } from '../application/ports/token-issuer.port';
import { JwtPayload } from '../application/ports/token-issuer.port';
import { AuthAccountRepository } from '../domain/repositories/auth-account.repository';

/**
 * Validates the Authorization: Bearer <token> header. On success, the
 * payload is attached to the request as `request.user`.
 *
 * Step 3: a cryptographically valid token is not enough — the backing
 * AuthAccount must still exist and be active, so a deactivated account
 * cannot keep using a token minted before deactivation.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly tokens: TokenIssuer,
    private readonly accounts: AuthAccountRepository,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    const header = request.headers['authorization'];
    if (!header || !header.startsWith('Bearer ')) {
      throw new UnauthorizedException('Missing bearer token');
    }
    const token = header.slice('Bearer '.length).trim();
    const payload: JwtPayload = this.tokens.verify(token);
    const account = await this.accounts.findById(payload.sub);
    if (!account || !account.active) {
      throw new UnauthorizedException('Account is missing or deactivated');
    }
    (request as Request & { user?: JwtPayload }).user = payload;
    return true;
  }
}
