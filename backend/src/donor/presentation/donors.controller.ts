import {
  Body,
  Controller,
  ForbiddenException,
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
  ClaimListingDto,
  CreateListingDto,
  DonorImpactResponseDto,
  DonorResponseDto,
  DriverRunsResponseDto,
  ListingResponseDto,
  PublicImpactResponseDto,
  RecipientImpactResponseDto,
  RecipientLookupResponseDto,
  RegisterDonorDto,
  VerifierResponseDto,
} from '../application/dto';

import { RegisterDonorCommand } from '../application/commands/register-donor.command';
import { CreateListingCommand } from '../application/commands/create-listing.command';
import { ClaimListingCommand } from '../application/commands/claim-listing.command';

import { GetDonorByIdQuery } from '../application/queries/get-donor-by-id.query';
import { GetListingByIdQuery } from '../application/queries/get-listing-by-id.query';
import { ListDonorListingsQuery } from '../application/queries/list-donor-listings.query';
import { ListAllListingsQuery } from '../application/queries/list-all-listings.query';
import { GetDonorImpactQuery } from '../application/queries/get-donor-impact.query';
import { GetImpactDashboardQuery } from '../application/queries/get-impact-dashboard.query';
import { GetPublicImpactQuery } from '../application/queries/get-public-impact.query';
import { GetRecipientImpactQuery } from '../application/queries/get-recipient-impact.query';
import { GetRecipientByIdQuery } from '../application/queries/get-recipient-by-id.query';
import { GetDriverRunsQuery } from '../application/queries/get-driver-runs.query';
import { GetVerifiersQuery } from '../application/queries/get-verifiers.query';

import { DonorAggregate } from '../domain/aggregates/donor.aggregate';
import { FoodListing } from '../domain/aggregates/food-listing.aggregate';

import { JwtAuthGuard } from '../../auth/presentation/jwt-auth.guard';
import { RolesGuard } from '../../auth/presentation/roles.guard';
import { Roles } from '../../auth/presentation/roles.decorator';
import { Role } from '../../auth/domain/value-objects/role.vo';
import { JwtPayload } from '../../auth/application/ports/token-issuer.port';

/**
 * Step 3 RBAC map for this controller (guard layer = JwtAuthGuard +
 * RolesGuard; UC = ownership/party checks inside the use-case):
 *
 *   POST /donors                  public (registration, provisions account)
 *   POST /listings                DONOR   guard + UC (own donorId)
 *   POST /listings/:id/claim      RECIPIENT guard + UC (verified + self)
 *   GET  donors/:id               self or staff          (UC-equivalent check)
 *   GET  listings, listings/:id   any authenticated      (recipient browse)
 *   GET  donors/:id/dashboard     self or staff
 *   GET  donors/:id/impact        self or staff
 *   GET  recipients/:id/impact    self (RECIPIENT) or staff
 *   GET  recipients/:id           VERIFIER/ADMIN
 *   GET  drivers/:id/runs         self (DRIVER) or staff
 *   GET  verifiers                VERIFIER/ADMIN
 *   GET  impact/public            PUBLIC — deliberately unauthenticated (FR-IA-01)
 */
@UsePipes(
  new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    transformOptions: { enableImplicitConversion: false },
  }),
)
@Controller()
export class DonorsController {
  constructor(
    private readonly commands: CommandBus,
    private readonly queries: QueryBus,
  ) {}

  private user(req: Request): JwtPayload {
    return (req as Request & { user?: JwtPayload }).user!;
  }

  private isStaff(user: JwtPayload): boolean {
    return user.role === Role.ADMIN || user.role === Role.VERIFIER;
  }

  private ensureSelfOrStaff(user: JwtPayload, resourceOwnerId: string): void {
    if (!this.isStaff(user) && user.linkedId !== resourceOwnerId) {
      throw new ForbiddenException(
        'You may only access your own resources',
      );
    }
  }

  // ── Donors ────────────────────────────────────────────────────────────

  /**
   * Public by design: self-service registration. Provisions the donor
   * record and its auth account atomically (FR-CC-02).
   */
  @Post('donors')
  async register(@Body() dto: RegisterDonorDto): Promise<DonorResponseDto> {
    const donor = await this.commands.execute<RegisterDonorCommand, DonorAggregate>(
      new RegisterDonorCommand(
        dto.name,
        dto.contactEmail,
        dto.password,
        dto.businessLicense,
        dto.contactPhone,
        dto.address,
      ),
    );
    return DonorResponseDto.fromAggregate(donor);
  }

  @Get('donors/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  async getById(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: Request,
  ): Promise<DonorResponseDto> {
    const donor = await this.queries.execute(
      new GetDonorByIdQuery(id),
    );
    if (!donor) {
      throw new NotFoundException(`Donor not found: ${id}`);
    }
    this.ensureSelfOrStaff(this.user(req), id);
    return DonorResponseDto.fromAggregate(donor);
  }

  // ── Listings ──────────────────────────────────────────────────────────

  @Post('listings')
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.DONOR)
  async createListing(
    @Body() dto: CreateListingDto,
    @Req() req: Request,
  ): Promise<ListingResponseDto> {
    const user = this.user(req);
    const listing = await this.commands.execute<CreateListingCommand, FoodListing>(
      new CreateListingCommand(
        dto.title,
        dto.donorId,
        dto.category,
        dto.quantityValue,
        dto.quantityUnit,
        dto.condition,
        dto.storageRequirement,
        new Date(dto.pickupWindowStart),
        new Date(dto.pickupWindowEnd),
        dto.pickupLocation,
        dto.description,
        dto.allergens,
        dto.photoUrl,
        user.linkedId,
        this.isStaff(user),
      ),
    );
    return ListingResponseDto.fromAggregate(listing);
  }

  @Get('listings/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  async getListingById(
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<ListingResponseDto> {
    const listing = await this.queries.execute(new GetListingByIdQuery(id));
    if (!listing) {
      throw new NotFoundException(`Listing not found: ${id}`);
    }
    return ListingResponseDto.fromAggregate(listing);
  }

  @Get('listings')
  @UseGuards(JwtAuthGuard, RolesGuard)
  async listListings(
    @Query('status') status?: string,
    @Query('donorId') donorId?: string,
  ): Promise<ListingResponseDto[]> {
    if (donorId) {
      const listings = await this.queries.execute(
        new ListDonorListingsQuery(donorId),
      );
      return listings.map(ListingResponseDto.fromAggregate);
    }
    const listings = await this.queries.execute(
      new ListAllListingsQuery(status),
    );
    return listings.map(ListingResponseDto.fromAggregate);
  }

  @Post('listings/:id/claim')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.RECIPIENT)
  async claimListing(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Body() dto: ClaimListingDto,
    @Req() req: Request,
  ): Promise<ListingResponseDto> {
    const user = this.user(req);
    const listing = await this.commands.execute<ClaimListingCommand, FoodListing>(
      new ClaimListingCommand(
        id,
        dto.recipientId,
        user.linkedId,
        this.isStaff(user),
      ),
    );
    return ListingResponseDto.fromAggregate(listing);
  }

  // ── Cross-context reads via ACL ports ────────────────────────────────

  @Get('donors/:id/impact')
  @UseGuards(JwtAuthGuard, RolesGuard)
  async getDonorImpact(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: Request,
  ): Promise<DonorImpactResponseDto> {
    this.ensureSelfOrStaff(this.user(req), id);
    const summary = await this.queries.execute(new GetDonorImpactQuery(id));
    return DonorImpactResponseDto.fromSummary(summary);
  }

  @Get('donors/:id/dashboard')
  @UseGuards(JwtAuthGuard, RolesGuard)
  async getDonorDashboard(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: Request,
  ): Promise<DonorImpactResponseDto> {
    this.ensureSelfOrStaff(this.user(req), id);
    const summary = await this.queries.execute(
      new GetImpactDashboardQuery(id),
    );
    return DonorImpactResponseDto.fromSummary(summary);
  }

  @Get('recipients/:id/impact')
  @UseGuards(JwtAuthGuard, RolesGuard)
  async getRecipientImpact(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: Request,
  ): Promise<RecipientImpactResponseDto> {
    this.ensureSelfOrStaff(this.user(req), id);
    const summary = await this.queries.execute(new GetRecipientImpactQuery(id));
    return RecipientImpactResponseDto.fromSummary(summary);
  }

  /** FR-IA-01: public transparency dashboard — stays unauthenticated. */
  @Get('impact/public')
  async getPublicImpact(): Promise<PublicImpactResponseDto> {
    const summary = await this.queries.execute(new GetPublicImpactQuery());
    return PublicImpactResponseDto.fromSummary(summary);
  }

  @Get('recipients/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.VERIFIER, Role.ADMIN)
  async getRecipientById(
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<RecipientLookupResponseDto> {
    const lookup = await this.queries.execute(new GetRecipientByIdQuery(id));
    if (!lookup) {
      throw new NotFoundException(`Recipient not found: ${id}`);
    }
    return RecipientLookupResponseDto.fromLookup(lookup);
  }

  @Get('drivers/:id/runs')
  @UseGuards(JwtAuthGuard, RolesGuard)
  async getDriverRuns(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Req() req: Request,
  ): Promise<DriverRunsResponseDto> {
    const user = this.user(req);
    if (user.role !== Role.DRIVER && !this.isStaff(user)) {
      throw new ForbiddenException(
        'Only the driver themselves or staff may list runs',
      );
    }
    this.ensureSelfOrStaff(user, id);
    const summaries = await this.queries.execute(new GetDriverRunsQuery(id));
    return DriverRunsResponseDto.fromSummaries(id, summaries);
  }

  @Get('verifiers')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(Role.VERIFIER, Role.ADMIN)
  async getVerifiers(
    @Query('activeOnly') activeOnly?: string,
  ): Promise<VerifierResponseDto[]> {
    const summaries = await this.queries.execute(
      new GetVerifiersQuery(activeOnly === 'true'),
    );
    return summaries.map(VerifierResponseDto.fromSummary);
  }
}
