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
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import { CommandBus, QueryBus } from '@nestjs/cqrs';

import {
  RegisterRecipientDto,
  RecipientResponseDto,
} from '../application/dto';

import { RegisterRecipientCommand } from '../application/commands/register-recipient.command';
import { ListRecipientsQuery } from '../application/queries/list-recipients.query';
import { RecipientAggregate } from '../domain/aggregates/recipient.aggregate';

import { JwtAuthGuard } from '../../auth/presentation/jwt-auth.guard';
import { RolesGuard } from '../../auth/presentation/roles.guard';
import { Roles } from '../../auth/presentation/roles.decorator';
import { Role } from '../../auth/domain/value-objects/role.vo';

/**
 * Step 3 RBAC map:
 *   POST /recipients      public (registration + auth provisioning)
 *   GET  /recipients      VERIFIER/ADMIN (org directory incl. PENDING
 *                         applications — FR-TV-01 admin dashboard)
 *   GET  /recipients/:id  VERIFIER/ADMIN (same reasoning; the public
 *                         transparency view is /api/impact/public)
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
}
