import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';
import { Request } from 'express';

import {
  RegisterRecipientDto,
  RecipientResponseDto,
  JoinWaitlistDto,
  WaitlistResponseDto,
  ListingSuggestionResponseDto,
} from '../application/dto';

import { RegisterRecipientCommand } from '../application/commands/register-recipient.command';
import { JoinWaitlistCommand, WaitlistJoinResult } from '../application/commands/join-waitlist.command';
import { ListRecipientsQuery } from '../application/queries/list-recipients.query';
import {
  GetMatchingListingsQuery,
  ListingSuggestion,
} from '../application/queries/get-matching-listings.query';
import { RecipientAggregate } from '../domain/aggregates/recipient.aggregate';

import { JwtAuthGuard } from '../../auth/presentation/jwt-auth.guard';
import { RolesGuard } from '../../auth/presentation/roles.guard';
import { Roles } from '../../auth/presentation/roles.decorator';
import { Role } from '../../auth/domain/value-objects/role.vo';
import { JwtPayload } from '../../auth/application/ports/token-issuer.port';

/**
 * Step 3 RBAC map:
 *   POST /recipients      public (registration + auth provisioning)
 *   GET  /recipients      VERIFIER/ADMIN (org directory incl. PENDING
 *                         applications — FR-TV-01 admin dashboard)
 *   GET  /recipients/:id  VERIFIER/ADMIN (same reasoning; the public
 *                         transparency view is /api/impact/public)
 * Step 4 additions (matching context, BR-02):
 *   POST /recipients/:id/waitlist  RECIPIENT self (or staff) — verified
 *                                  only, joins the priority queue of a
 *                                  CLAIMED listing (FR-RM-04)
 *   GET  /recipients/:id/matches   RECIPIENT self (or staff) — verified
 *                                  only priority-sorted listing
 *                                  suggestions (FR-RM-03 reduced scope)
 */
@UsePipes(
  new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  }),
)
@Controller('recipients')
export class RecipientsController {
  constructor(
    private readonly commands: CommandBus,
    private readonly queries: QueryBus,
  ) {}

  private user(req: Request): JwtPayload | undefined {
    return (req as Request & { user?: JwtPayload }).user;
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async register(
    @Body() dto: RegisterRecipientDto,
  ): Promise<RecipientResponseDto> {
    const recipient = await this.commands.execute<
      RegisterRecipientCommand,
      RecipientAggregate
    >(
      new RegisterRecipientCommand(
        dto.name,
        dto.orgType,
        dto.contactEmail,
        dto.password,
        dto.legalDocsRef,
        dto.contactPhone,
        dto.address,
        dto.dietaryRestrictions,
        dto.preferredCategories,
      ),
    );
    return RecipientResponseDto.fromAggregate(recipient);
  }

  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.VERIFIER, Role.ADMIN)
  async list(
    @Query('verifiedOnly') verifiedOnly?: string,
  ): Promise<RecipientResponseDto[]> {
    const recipients = await this.queries.execute(
      new ListRecipientsQuery(verifiedOnly === 'true'),
    );
    return recipients.map(RecipientResponseDto.fromAggregate);
  }

  @Get(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.VERIFIER, Role.ADMIN)
  async getById(
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<RecipientResponseDto> {
    const recipients = await this.queries.execute(
      new ListRecipientsQuery(false),
    );
    const found = recipients.find((r) => r.id === id);
    if (!found) {
      throw new NotFoundException(`Recipient not found: ${id}`);
    }
    return RecipientResponseDto.fromAggregate(found);
  }

  /**
   * Step 4 (FR-RM-04): join the priority waitlist of a claimed listing.
   * Verified-only and self-only rules are enforced again inside the
   * use-case (same layering decision as claiming, Step 3).
   */
  @Post(':id/waitlist')
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.RECIPIENT)
  async joinWaitlist(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: JoinWaitlistDto,
    @Req() req: Request,
  ): Promise<WaitlistResponseDto> {
    const user = this.user(req)!;
    const isStaff = user.role === Role.ADMIN || user.role === Role.VERIFIER;
    const result = await this.commands.execute<JoinWaitlistCommand, WaitlistJoinResult>(
      new JoinWaitlistCommand(dto.listingId, id, user.linkedId, isStaff),
    );
    return WaitlistResponseDto.fromResult(result);
  }

  /**
   * Step 4 (FR-RM-03, reduced scope): priority-sorted listing
   * suggestions. An unverified recipient receives an empty list (the
   * use-case enforces it; verified-only for matching, BR-02).
   */
  @Get(':id/matches')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.RECIPIENT)
  async matches(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: Request,
  ): Promise<ListingSuggestionResponseDto[]> {
    const user = this.user(req)!;
    const isStaff = user.role === Role.ADMIN || user.role === Role.VERIFIER;
    if (!isStaff && user.linkedId !== id) {
      throw new NotFoundException(
        'You may only request suggestions for your own recipient record',
      );
    }
    const suggestions = await this.queries.execute<
      GetMatchingListingsQuery,
      ListingSuggestion[]
    >(new GetMatchingListingsQuery(id));
    return suggestions.map(ListingSuggestionResponseDto.fromSuggestion);
  }
}
