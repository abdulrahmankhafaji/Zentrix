import {
  Controller, Get, Post, Body, Module, Injectable, BadRequestException,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { IsString, IsArray, IsOptional, MaxLength, IsIn } from 'class-validator';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../activities/audit.service';
import { CurrentAuth, AuthContext, RequirePermissions } from '../../common/decorators/auth.decorators';
import { PlanLimitsService } from '../../common/services/plan-limits.service';
import { normalizeEmail } from '../../common/utils/prisma.util';

const MAX_ROWS = 500;

class RunImportDto {
  @IsOptional() @IsIn(['leads', 'contacts', 'companies']) entityType?: string;
  // The UI's legacy field name; mapped to entityType below.
  @IsOptional() @IsIn(['leads', 'contacts', 'companies']) entity?: string;
  @IsOptional() @IsString() @MaxLength(160) fileName?: string;
  @IsOptional() @IsArray() rows?: Record<string, unknown>[];
  @IsOptional() @IsString() @MaxLength(2_000_000) csvContent?: string;
}

/** Minimal RFC-4180-ish CSV parser: quoted fields, escaped quotes, CRLF. */
export function parseCsv(input: string): { headers: string[]; rows: Record<string, string>[] } {
  const text = input.replace(/^\uFEFF/, '');
  const records: string[][] = [];
  let field = '';
  let row: string[] = [];
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      records.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    records.push(row);
  }

  const nonEmpty = records.filter((r) => r.some((c) => c.trim() !== ''));
  if (nonEmpty.length === 0) return { headers: [], rows: [] };
  const headers = nonEmpty[0].map((h) => h.trim());
  const rows = nonEmpty.slice(1).map((r) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      obj[h] = (r[idx] ?? '').trim();
    });
    return obj;
  });
  return { headers, rows };
}

function str(value: unknown, max = 200): string | null {
  if (value === null || value === undefined) return null;
  const s = String(value).trim();
  if (!s) return null;
  return s.slice(0, max);
}

@Injectable()
export class DataManagementService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly planLimits: PlanLimitsService,
  ) {}

  history(auth: AuthContext) {
    return this.prisma.importJob.findMany({
      where: { organizationId: auth.organizationId },
      include: { uploadedBy: { select: { firstName: true, lastName: true } } },
      orderBy: { createdAt: 'desc' },
      take: 30,
    });
  }

  async runImport(auth: AuthContext, dto: RunImportDto) {
    const entityType = dto.entityType || dto.entity;
    if (!entityType || !['leads', 'contacts', 'companies'].includes(entityType)) {
      throw new BadRequestException('entityType must be one of leads, contacts, companies');
    }

    // Accept either parsed rows (preferred) or raw CSV text. Both paths end up
    // as a bounded array of plain string records.
    let rows: Record<string, string>[] = [];
    let fileName = dto.fileName || 'upload.csv';
    if (dto.csvContent) {
      const parsed = parseCsv(dto.csvContent);
      if (parsed.rows.length === 0) throw new BadRequestException('The CSV file contains no data rows');
      rows = parsed.rows.map((r) => {
        const clean: Record<string, string> = {};
        for (const [k, v] of Object.entries(r)) clean[k] = String(v ?? '').slice(0, 500);
        return clean;
      });
    } else if (Array.isArray(dto.rows)) {
      rows = dto.rows.slice(0, MAX_ROWS).map((r) => {
        const clean: Record<string, string> = {};
        for (const [k, v] of Object.entries(r || {})) {
          if (typeof v === 'object' && v !== null) continue;
          clean[k] = String(v ?? '').slice(0, 500);
        }
        return clean;
      });
    } else {
      throw new BadRequestException('Provide either rows[] or csvContent');
    }
    if (rows.length > MAX_ROWS) rows = rows.slice(0, MAX_ROWS);
    if (entityType === 'leads') {
      await this.planLimits.assertCanAddLeads(auth.organizationId, rows.length);
    }

    let imported = 0;
    let duplicates = 0;
    let failed = 0;
    const errors: string[] = [];

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      try {
        if (entityType === 'leads') {
          const email = normalizeEmail(r.email || '');
          if (!r.firstName && !r.name) {
            failed++;
            errors.push(`Row ${i + 1}: Missing name`);
            continue;
          }
          if (email) {
            const dup = await this.prisma.lead.findFirst({ where: { organizationId: auth.organizationId, email, deletedAt: null } });
            if (dup) { duplicates++; continue; }
          }
          const parts = (r.name || '').trim().split(/\s+/);
          await this.prisma.lead.create({
            data: {
              organizationId: auth.organizationId,
              workspaceId: auth.workspaceId,
              firstName: str(r.firstName, 80) || str(parts[0], 80) || 'Lead',
              lastName: str(r.lastName, 80) || str(parts.slice(1).join(' '), 80) || '-',
              email: email || null,
              phone: str(r.phone, 40),
              companyName: str(r.companyName || r.company, 120),
              source: 'Import',
              ownerId: auth.userId,
            },
          });
          imported++;
        } else if (entityType === 'contacts') {
          if (!r.firstName && !r.name) { failed++; errors.push(`Row ${i + 1}: Missing name`); continue; }
          const email = normalizeEmail(r.email || '');
          if (email) {
            const dup = await this.prisma.contact.findFirst({ where: { organizationId: auth.organizationId, email, deletedAt: null } });
            if (dup) { duplicates++; continue; }
          }
          const parts = (r.name || '').trim().split(/\s+/);
          await this.prisma.contact.create({
            data: {
              organizationId: auth.organizationId,
              workspaceId: auth.workspaceId,
              firstName: str(r.firstName, 80) || str(parts[0], 80) || 'Contact',
              lastName: str(r.lastName, 80) || str(parts.slice(1).join(' '), 80) || '-',
              email: email || null,
              phone: str(r.phone, 40),
              jobTitle: str(r.jobTitle, 80),
              ownerId: auth.userId,
            },
          });
          imported++;
        } else {
          const name = str(r.name || r.companyName, 160);
          if (!name) { failed++; errors.push(`Row ${i + 1}: Missing company name`); continue; }
          const dup = await this.prisma.company.findFirst({ where: { organizationId: auth.organizationId, name, deletedAt: null } });
          if (dup) { duplicates++; continue; }
          await this.prisma.company.create({
            data: {
              organizationId: auth.organizationId,
              workspaceId: auth.workspaceId,
              name,
              industry: str(r.industry, 80) || 'Technology',
              website: str(r.website, 200),
              ownerId: auth.userId,
            },
          });
          imported++;
        }
      } catch {
        failed++;
        errors.push(`Row ${i + 1}: Failed to insert`);
      }
    }

    const job = await this.prisma.importJob.create({
      data: {
        organizationId: auth.organizationId,
        uploadedById: auth.userId,
        entityType,
        fileName: fileName.slice(0, 120),
        totalRows: rows.length,
        importedRows: imported,
        duplicateRows: duplicates,
        failedRows: failed,
        status: failed > 0 && imported === 0 ? 'FAILED' : failed > 0 ? 'PARTIAL' : 'COMPLETED',
        errorLogJson: errors.length ? JSON.stringify(errors.slice(0, 50)) : null,
      },
    });
    await this.audit.log({
      organizationId: auth.organizationId, actorUserId: auth.userId, actorName: `${auth.firstName} ${auth.lastName}`,
      action: 'CREATED', entityType: 'Import', entityId: job.id,
      summary: `Imported ${imported}/${rows.length} ${entityType} (${duplicates} duplicates, ${failed} errors)`,
    });
    return job;
  }
}

@ApiTags('Data Management')
@Controller('data-management')
export class DataManagementController {
  constructor(private readonly svc: DataManagementService) {}
  @Get('imports') @RequirePermissions('data.import') history(@CurrentAuth() auth: AuthContext) { return this.svc.history(auth); }
  @Post('imports') @RequirePermissions('data.import') run(@CurrentAuth() auth: AuthContext, @Body() dto: RunImportDto) { return this.svc.runImport(auth, dto); }
}

@Module({ controllers: [DataManagementController], providers: [DataManagementService] })
export class DataManagementModule {}
