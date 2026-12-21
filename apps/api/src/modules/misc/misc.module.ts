import {
  Controller, Get, Post, Query, Body, Module, Injectable, ForbiddenException,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { throttleLimit, throttleTtl } from '../../common/utils/throttle.util';
import { IsString, IsEmail, IsOptional, MaxLength } from 'class-validator';
import { PrismaService } from '../../database/prisma.service';
import { Public, CurrentAuth, AuthContext } from '../../common/decorators/auth.decorators';
import { ciContains } from '../../common/utils/prisma.util';
import { RedisService } from '../../common/services/redis.service';
import { ScannerService } from '../../common/services/scanner.service';

class ContactReqDto {
  @IsString() @MaxLength(120) fullName: string;
  @IsEmail() @MaxLength(160) workEmail: string;
  @IsString() @MaxLength(160) companyName: string;
  @IsOptional() @IsString() @MaxLength(80) jobTitle?: string;
  @IsOptional() @IsString() @MaxLength(40) companySize?: string;
  @IsOptional() @IsString() @MaxLength(40) phone?: string;
  @IsString() @MaxLength(200) subject: string;
  @IsString() @MaxLength(4000) message: string;
}

/** Any of these entitlements makes CRM search results meaningful. */
const CONTACT_LIMIT = throttleLimit('THROTTLE_CONTACT_LIMIT', 5);
const CONTACT_TTL = throttleTtl('THROTTLE_AUTH_TTL_MS', 60_000);

const SEARCH_PERMISSIONS = ['leads.view', 'contacts.view', 'companies.view', 'deals.view', 'tasks.view'];

@Injectable()
export class MiscService {
  constructor(private readonly prisma: PrismaService) {}

  async globalSearch(auth: AuthContext, q: string) {
    const s = (q || '').trim().slice(0, 120);
    const allowed = auth.roleIsSystem && auth.roleSlug === 'owner'
      ? true
      : SEARCH_PERMISSIONS.some((p) => auth.permissions.includes(p));
    if (!allowed) {
      throw new ForbiddenException('Search requires access to at least one CRM module');
    }
    if (!s) return { leads: [], contacts: [], companies: [], deals: [], tasks: [] };
    const orgId = auth.organizationId;
    const [leads, contacts, companies, deals, tasks] = await Promise.all([
      this.prisma.lead.findMany({ where: { organizationId: orgId, deletedAt: null, OR: [{ firstName: ciContains(s) }, { lastName: ciContains(s) }, { companyName: ciContains(s) }] }, take: 5, select: { id: true, firstName: true, lastName: true, companyName: true, status: true } }),
      this.prisma.contact.findMany({ where: { organizationId: orgId, deletedAt: null, OR: [{ firstName: ciContains(s) }, { lastName: ciContains(s) }, { email: ciContains(s) }] }, take: 5, select: { id: true, firstName: true, lastName: true, email: true } }),
      this.prisma.company.findMany({ where: { organizationId: orgId, deletedAt: null, name: ciContains(s) }, take: 5, select: { id: true, name: true, industry: true } }),
      this.prisma.deal.findMany({ where: { organizationId: orgId, name: ciContains(s) }, take: 5, select: { id: true, name: true, value: true, status: true } }),
      this.prisma.task.findMany({ where: { organizationId: orgId, title: ciContains(s) }, take: 5, select: { id: true, title: true, status: true } }),
    ]);
    return { leads, contacts, companies, deals, tasks };
  }

  submitContact(dto: ContactReqDto) {
    return this.prisma.contactRequest.create({
      data: {
        ...dto,
        fullName: dto.fullName.trim(),
        workEmail: dto.workEmail.trim().toLowerCase(),
        companyName: dto.companyName.trim(),
        subject: dto.subject.trim(),
        message: dto.message.trim(),
      },
    });
  }
}

@ApiTags('Health, Search & Contact')
@Controller()
export class MiscController {
  constructor(
    private readonly svc: MiscService,
    private readonly prisma: PrismaService,
  ) {}

  @Public()
  @Get('health')
  async health() {
    await this.prisma.$queryRawUnsafe('SELECT 1');
    // Redis is optional: report what it actually is, never fail health over it.
    const redis = await RedisService.shared().ping();
    const scanner = new ScannerService().status();
    return {
      status: 'ok',
      service: 'zentrix-api',
      database: 'connected',
      redis,
      malwareScanner: scanner,
      timestamp: new Date().toISOString(),
    };
  }

  @Public() @Get('health/live') live() { return { status: 'ok' }; }

  @Public() @Get('health/ready') async ready() {
    await this.prisma.$queryRawUnsafe('SELECT 1');
    return { status: 'ready' };
  }

  @Public()
  @Throttle({ default: { limit: CONTACT_LIMIT, ttl: CONTACT_TTL } })
  @Post('contact-requests')
  submitContact(@Body() dto: ContactReqDto) {
    return this.svc.submitContact(dto);
  }

  @Get('search')
  search(@CurrentAuth() auth: AuthContext, @Query('q') q: string) {
    return this.svc.globalSearch(auth, q);
  }
}

@Module({ controllers: [MiscController], providers: [MiscService] })
export class MiscModule {}
