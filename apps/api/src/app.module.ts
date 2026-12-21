import { Module } from '@nestjs/common';
import { APP_GUARD, APP_FILTER, APP_INTERCEPTOR } from '@nestjs/core';
import { ThrottlerModule, ThrottlerGuard } from '@nestjs/throttler';
import { RedisService } from './common/services/redis.service';
import { RedisThrottlerStorage } from './common/services/throttler-redis.storage';

// Constructed before Nest's DI container exists, because ThrottlerModule needs
// its storage at module definition time.
const redisService = RedisService.shared();
import { DatabaseModule } from './database/database.module';
import { AuditModule } from './modules/activities/audit.service';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { AuthModule } from './modules/auth/auth.module';
import { OrganizationsModule } from './modules/organizations/organizations.module';
import { WorkspacesModule } from './modules/workspaces/workspaces.module';
import { LeadsModule } from './modules/leads/leads.module';
import { ContactsModule } from './modules/contacts/contacts.module';
import { CompaniesModule } from './modules/companies/companies.module';
import { PipelinesModule } from './modules/pipelines/pipelines.module';
import { TasksModule } from './modules/tasks/tasks.module';
import { ActivitiesModule } from './modules/activities/activities.module';
import { TeamModule } from './modules/team/team.module';
import { AnalyticsModule } from './modules/analytics/analytics.module';
import { AiModule } from './modules/ai/ai.module';
import { BillingModule } from './modules/billing/billing.module';
import { DataManagementModule } from './modules/data-management/data-management.module';
import { FilesModule } from './modules/files/files.module';
import { SuperAdminModule } from './modules/super-admin/super-admin.module';
import { PlatformAuditModule } from './modules/super-admin/platform-audit.service';
import { MiscModule } from './modules/misc/misc.module';
import { AuthGuard } from './common/guards/auth.guard';
import { PermissionsGuard } from './common/guards/permissions.guard';
import { AllExceptionsFilter } from './common/filters/http-exception.filter';
import { DecimalSerializerInterceptor } from './common/interceptors/decimal-serializer.interceptor';
import { TenantRefsModule } from './common/services/tenant-refs.service';
import { throttleLimit, throttleTtl } from './common/utils/throttle.util';
import { PlanLimitsModule } from './common/services/plan-limits.service';
import { EmailModule } from './common/services/email.service';

@Module({
  imports: [
    // Global ceiling: 240 requests per minute per client. Individual sensitive
    // routes (login, register, password reset, public forms) set tighter limits
    // with @Throttle.
    ThrottlerModule.forRoot({
      throttlers: [{
        ttl: throttleTtl('THROTTLE_GLOBAL_TTL_MS', 60_000),
        limit: throttleLimit('THROTTLE_GLOBAL_LIMIT', 240),
      }],
      // Redis when REDIS_URL is set and reachable, in-process counters otherwise.
      storage: new RedisThrottlerStorage(redisService),
    }),
    DatabaseModule,
    TenantRefsModule,
    PlanLimitsModule,
    EmailModule,
    AuditModule,
    NotificationsModule,
    AuthModule,
    OrganizationsModule,
    WorkspacesModule,
    LeadsModule,
    ContactsModule,
    CompaniesModule,
    PipelinesModule,
    TasksModule,
    ActivitiesModule,
    TeamModule,
    AnalyticsModule,
    AiModule,
    BillingModule,
    DataManagementModule,
    FilesModule,
    PlatformAuditModule,
    SuperAdminModule,
    MiscModule,
  ],
  providers: [
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    // Keeps the JSON contract identical whether money is Float (SQLite) or
    // Decimal (PostgreSQL).
    { provide: APP_INTERCEPTOR, useClass: DecimalSerializerInterceptor },
  ],
})
export class AppModule {}
