import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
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
  AggregateImpactResponseDto,
  GetImpactReportQueryDto,
  ImpactMetricResponseDto,
  RecordImpactDto,
} from '../application/dto';

import { RecordImpactCommand } from '../application/commands/record-impact.command';
import { GetImpactReportQuery } from '../application/queries/get-impact-report.query';
import { ImpactMetricAggregate } from '../domain/aggregates/impact-metric.aggregate';

import { JwtAuthGuard } from '../../auth/presentation/jwt-auth.guard';
import { RolesGuard } from '../../auth/presentation/roles.guard';
import { Roles } from '../../auth/presentation/roles.decorator';
import { Role } from '../../auth/domain/value-objects/role.vo';
import { JwtPayload } from '../../auth/application/ports/token-issuer.port';

/**
 * Step 3 RBAC map:
 *   POST /impact          VERIFIER/ADMIN — writing impact metrics is an
 *                        operator/staff action; donors/recipients see
 *                        their numbers through the read endpoints.
 *                        (Once Step 4 wires DeliveryCompleted → impact
 *                        the endpoint becomes an internal backfill tool.)
 *   GET  /impact/report   VERIFIER/ADMIN (per-donor/recipient reporting)
 *   (GET /impact/public lives on the donor-context controller and stays
 *   unauthenticated per FR-IA-01.)
 */
@UsePipes(
  new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
  }),
)
@Controller()
export class AnalyticsController {
  constructor(
    private readonly commands: CommandBus,
    private readonly queries: QueryBus,
  ) {}

  @Post('impact')
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.VERIFIER, Role.ADMIN)
  async record(@Body() dto: RecordImpactDto): Promise<ImpactMetricResponseDto> {
    const metric = await this.commands.execute<
      RecordImpactCommand,
      ImpactMetricAggregate
    >(
      new RecordImpactCommand(
        dto.donorId,
        dto.recipientId,
        dto.mealsSaved,
        dto.co2KgAvoided,
        dto.kgDelivered,
        dto.nutritionalSummary,
      ),
    );
    return ImpactMetricResponseDto.fromAggregate(metric);
  }

  @Get('impact/report')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.VERIFIER, Role.ADMIN)
  async report(
    @Query() query: GetImpactReportQueryDto,
  ): Promise<{
    metrics: ImpactMetricResponseDto[];
    aggregate: AggregateImpactResponseDto;
  }> {
    const result = await this.queries.execute(
      new GetImpactReportQuery(query.donorId, query.recipientId),
    );
    return {
      metrics: result.metrics.map(ImpactMetricResponseDto.fromAggregate),
      aggregate: AggregateImpactResponseDto.fromAggregate(result.aggregate),
    };
  }
}
