import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpStatus,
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
  AssignDriverDto,
  CancelRunDto,
  ConfirmDeliveryDto,
  ConfirmPickupDto,
  CreateRunDto,
  DistributionRunResponseDto,
} from '../application/dto';

import { AssignDriverCommand } from '../application/commands/assign-driver.command';
import { ConfirmPickupCommand } from '../application/commands/confirm-pickup.command';
import { ConfirmDeliveryCommand } from '../application/commands/confirm-delivery.command';
import { CancelRunCommand } from '../application/commands/cancel-run.command';
import { ListDistributionRunsQuery } from '../application/queries/list-distribution-runs.query';
import { CreateRunCommand } from '../application/commands/create-run.command';
import { DistributionRunAggregate } from '../domain/aggregates/distribution-run.aggregate';

import { JwtAuthGuard } from '../../auth/presentation/jwt-auth.guard';
import { RolesGuard } from '../../auth/presentation/roles.guard';
import { Roles } from '../../auth/presentation/roles.decorator';
import { Role } from '../../auth/domain/value-objects/role.vo';
import { JwtPayload } from '../../auth/application/ports/token-issuer.port';

/**
 * Step 3 RBAC map (FR-LT-04 two-sided confirmation, BR-03):
 *   POST /distribution-runs              DRIVER/ADMIN
 *   POST :id/assign-driver               DRIVER/ADMIN (driver may assign
 *                                        only themselves; UC-level check)
 *   POST :id/confirm-pickup              DONOR/DRIVER/VERIFIER/ADMIN —
 *        UC enforces the DONOR side: requester must own all run listings
 *        or be the assigned driver/staff
 *   POST :id/confirm-delivery            RECIPIENT/DRIVER/VERIFIER/ADMIN —
 *        UC enforces the RECIPIENT side: requester must have claimed a
 *        run listing or be the assigned driver/staff
 *   POST :id/cancel                      DRIVER/ADMIN
 *   GET  / (list)                        authenticated; driver sees only
 *                                        own runs (UC-level check)
 */
@UsePipes(
  new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  }),
)
@Controller('distribution-runs')
@UseGuards(JwtAuthGuard, RolesGuard)
export class DistributionRunsController {
  constructor(
    private readonly commands: CommandBus,
    private readonly queries: QueryBus,
  ) {}

  private user(req: Request): JwtPayload {
    return (req as Request & { user?: JwtPayload }).user!;
  }

  private staff(user: JwtPayload): boolean {
    return user.role === Role.ADMIN || user.role === Role.VERIFIER;
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @Roles(Role.DRIVER, Role.ADMIN)
  async create(
    @Body() dto: CreateRunDto,
  ): Promise<DistributionRunResponseDto> {
    const run = await this.commands.execute<
      CreateRunCommand,
      DistributionRunAggregate
    >(
      new CreateRunCommand(
        dto.name,
        dto.driverId,
        dto.listingIds,
        new Date(dto.scheduledPickup),
        dto.routeNotes,
      ),
    );
    return DistributionRunResponseDto.fromAggregate(run);
  }

  @Post(':id/assign-driver')
  @HttpCode(HttpStatus.OK)
  @Roles(Role.DRIVER, Role.ADMIN)
  async assignDriver(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: AssignDriverDto,
    @Req() req: Request,
  ): Promise<DistributionRunResponseDto> {
    const user = this.user(req);
    // A driver may only claim a run for themselves; staff may assign anyone.
    if (user.role === Role.DRIVER && !this.staff(user) && dto.driverId !== user.linkedId) {
      throw new ForbiddenException(
        'A driver may only assign themselves to a run',
      );
    }
    const run = await this.commands.execute<
      AssignDriverCommand,
      DistributionRunAggregate
    >(new AssignDriverCommand(id, dto.driverId));
    return DistributionRunResponseDto.fromAggregate(run);
  }

  @Post(':id/confirm-pickup')
  @HttpCode(HttpStatus.OK)
  @Roles(Role.DONOR, Role.DRIVER, Role.VERIFIER, Role.ADMIN)
  async confirmPickup(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() _dto: ConfirmPickupDto,
    @Req() req: Request,
  ): Promise<DistributionRunResponseDto> {
    const user = this.user(req);
    const run = await this.commands.execute<
      ConfirmPickupCommand,
      DistributionRunAggregate
    >(
      new ConfirmPickupCommand(
        id,
        user.linkedId,
        this.staff(user),
        user.role === Role.DRIVER,
      ),
    );
    return DistributionRunResponseDto.fromAggregate(run);
  }

  @Post(':id/confirm-delivery')
  @HttpCode(HttpStatus.OK)
  @Roles(Role.RECIPIENT, Role.DRIVER, Role.VERIFIER, Role.ADMIN)
  async confirmDelivery(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() _dto: ConfirmDeliveryDto,
    @Req() req: Request,
  ): Promise<DistributionRunResponseDto> {
    const user = this.user(req);
    const run = await this.commands.execute<
      ConfirmDeliveryCommand,
      DistributionRunAggregate
    >(
      new ConfirmDeliveryCommand(
        id,
        user.linkedId,
        this.staff(user),
        user.role === Role.DRIVER,
        user.role === Role.RECIPIENT,
      ),
    );
    return DistributionRunResponseDto.fromAggregate(run);
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @Roles(Role.DRIVER, Role.ADMIN)
  async cancel(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: CancelRunDto,
  ): Promise<DistributionRunResponseDto> {
    const run = await this.commands.execute<
      CancelRunCommand,
      DistributionRunAggregate
    >(new CancelRunCommand(id, dto.reason));
    return DistributionRunResponseDto.fromAggregate(run);
  }

  @Get()
  async list(
    @Req() req: Request,
    @Query('driverId') driverId?: string,
    @Query('status') status?: string,
  ): Promise<DistributionRunResponseDto[]> {
    const user = this.user(req);
    // Drivers see only their own runs; staff may filter freely.
    // Any other authenticated role may browse the schedule board.
    if (user.role === Role.DRIVER && !this.staff(user)) {
      if (driverId && driverId !== user.linkedId) {
        throw new ForbiddenException('Drivers may only list their own runs');
      }
      driverId = user.linkedId;
    }
    const runs = await this.queries.execute(
      new ListDistributionRunsQuery(driverId, status),
    );
    return runs.map(DistributionRunResponseDto.fromAggregate);
  }
}
