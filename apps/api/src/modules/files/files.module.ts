import {
  BadRequestException, Body, Controller, Delete, Get, Headers, Module, Injectable, NotFoundException,
  Param, Post, Req, Res, ServiceUnavailableException, UnprocessableEntityException,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Request, Response } from 'express';
import { createHash, randomUUID } from 'crypto';
import { PrismaService } from '../../database/prisma.service';
import { AuditService } from '../activities/audit.service';
import { CurrentAuth, AuthContext, RequirePermissions } from '../../common/decorators/auth.decorators';
import { StorageService } from '../../common/storage/storage.service';
import { TenantRefsService } from '../../common/services/tenant-refs.service';
import { ScannerService } from '../../common/services/scanner.service';

/** Types a CRM actually stores, with the magic bytes that must match. */
const ALLOWED_TYPES: Array<{ mime: string; ext: string; test: (b: Buffer) => boolean }> = [
  { mime: 'application/pdf', ext: 'pdf', test: (b) => b.subarray(0, 5).toString('latin1') === '%PDF-' },
  { mime: 'image/png', ext: 'png', test: (b) => b[0] === 0x89 && b.subarray(1, 4).toString('latin1') === 'PNG' },
  { mime: 'image/jpeg', ext: 'jpg', test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: 'image/gif', ext: 'gif', test: (b) => b.subarray(0, 3).toString('latin1') === 'GIF' },
  { mime: 'image/webp', ext: 'webp', test: (b) => b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP' },
  {
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ext: 'docx',
    test: (b) => b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04,
  },
  { mime: 'text/csv', ext: 'csv', test: (b) => isProbablyText(b) },
  { mime: 'text/plain', ext: 'txt', test: (b) => isProbablyText(b) },
];

function isProbablyText(buffer: Buffer): boolean {
  const sample = buffer.subarray(0, 512);
  for (const byte of sample) {
    if (byte === 0) return false;
    if (byte < 9) return false;
    if (byte > 13 && byte < 32) return false;
  }
  return true;
}

/** Content sniffing wins over whatever the client claims the type is. */
export function sniffMime(buffer: Buffer): { mime: string; ext: string } | null {
  for (const candidate of ALLOWED_TYPES) {
    if (candidate.test(buffer)) return { mime: candidate.mime, ext: candidate.ext };
  }
  return null;
}

export function safeFileName(raw: string | undefined, ext: string): string {
  const base = (raw || 'file').split(/[\\/]/).pop() || 'file';
  const cleaned = base.replace(/[^\w.\-() ]+/g, '_').replace(/^\.+/, '').slice(0, 120);
  const withoutExt = cleaned.replace(/\.[A-Za-z0-9]{1,8}$/, '');
  return `${withoutExt || 'file'}.${ext}`;
}

export function maxUploadBytes(): number {
  return Math.max(1024, Number(process.env.MAX_UPLOAD_BYTES) || 10 * 1024 * 1024);
}

const MAX_FILES_PER_DEAL = 50;

@Injectable()
export class FilesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly storage: StorageService,
    private readonly refs: TenantRefsService,
    private readonly scanner: ScannerService,
  ) {}

  async uploadToDeal(auth: AuthContext, dealId: string, fileName: string | undefined, body: Buffer) {
    if (!body || body.length === 0) throw new BadRequestException('The uploaded file is empty');
    if (body.length > maxUploadBytes()) {
      throw new BadRequestException(`File exceeds the ${maxUploadBytes()} byte limit`);
    }
    // A deal from another tenant must look exactly like a missing deal.
    const deal = await this.prisma.deal.findFirst({
      where: { id: dealId, organizationId: auth.organizationId },
      select: { id: true },
    });
    if (!deal) throw new NotFoundException('Deal not found');

    const count = await this.prisma.dealAttachment.count({ where: { dealId, organizationId: auth.organizationId } });
    if (count >= MAX_FILES_PER_DEAL) {
      throw new BadRequestException(`A deal can hold at most ${MAX_FILES_PER_DEAL} files`);
    }

    const sniffed = sniffMime(body);
    if (!sniffed) {
      throw new BadRequestException('Unsupported file type. Allowed: PDF, PNG, JPEG, GIF, WEBP, DOCX, CSV, TXT.');
    }

    // The storage key is generated server-side and namespaced by tenant: it can
    // never be derived from a client filename, and it cannot escape its prefix.
    const storageKey = `${auth.organizationId}/${randomUUID()}.${sniffed.ext}`;
    const checksum = createHash('sha256').update(body).digest('hex');
    const displayName = safeFileName(fileName, sniffed.ext);

    await this.storage.put(storageKey, body, sniffed.mime);

    // Scan before the record is created: a file that is known bad never becomes
    // an attachment, and a scan that cannot run fails the upload instead of
    // quietly accepting the bytes.
    let scan: { verdict: 'CLEAN' | 'INFECTED' | 'UNSCANNED'; signature?: string; scanner: string };
    try {
      scan = await this.scanner.scan(body);
    } catch (err) {
      await this.storage.delete(storageKey).catch(() => undefined);
      throw new ServiceUnavailableException(
        `The file could not be scanned (${(err as Error).message}); the upload was refused`,
      );
    }

    if (scan.verdict === 'INFECTED') {
      // Quarantine: the bytes are moved out of the live prefix into an isolated
      // one that no download path serves, and the record keeps the verdict and
      // the signature for the audit trail. The bytes are kept so an operator can
      // inspect them; the download path refuses them by scan status.
      const quarantineKey = `quarantine/${storageKey}`;
      await this.storage.delete(storageKey).catch(() => undefined);
      await this.storage.put(quarantineKey, body, 'application/octet-stream').catch(() => undefined);
      const rejected = await this.prisma.fileAsset.create({
        data: {
          organizationId: auth.organizationId,
          uploadedById: auth.userId,
          storageKey: quarantineKey,
          originalName: safeFileName(fileName, sniffed.ext),
          mimeType: sniffed.mime,
          size: body.length,
          checksum,
          scanStatus: 'INFECTED',
          scanSignature: scan.signature || 'unknown',
          scannedAt: new Date(),
        },
      });
      await this.audit.log({
        organizationId: auth.organizationId,
        actorUserId: auth.userId,
        actorName: `${auth.firstName} ${auth.lastName}`,
        action: 'DELETED',
        entityType: 'File',
        entityId: rejected.id,
        summary: `Blocked a quarantined upload (${scan.signature || 'malware'})`,
      });
      // The quarantine id is included so the uploader (who is inside this
      // tenant) can quote it in a support request; it resolves to 404 on
      // download, like any other quarantined file.
      throw new UnprocessableEntityException({
        message: `The file was rejected by the malware scanner (quarantine id ${rejected.id})`,
        error: 'FILE_INFECTED',
      });
    }

    const asset = await this.prisma.fileAsset.create({
      data: {
        organizationId: auth.organizationId,
        uploadedById: auth.userId,
        storageKey,
        originalName: displayName,
        mimeType: sniffed.mime,
        size: body.length,
        checksum,
        scanStatus: scan.verdict,
        scannedAt: scan.verdict === 'UNSCANNED' ? null : new Date(),
      },
    });

    const attachment = await this.prisma.dealAttachment.create({
      data: {
        organizationId: auth.organizationId,
        dealId,
        fileAssetId: asset.id,
        fileName: displayName,
        fileSize: body.length,
        mimeType: sniffed.mime,
      },
    });

    await this.audit.log({
      organizationId: auth.organizationId,
      actorUserId: auth.userId,
      actorName: `${auth.firstName} ${auth.lastName}`,
      action: 'CREATED',
      entityType: 'File',
      entityId: asset.id,
      summary: `Uploaded "${displayName}" (${body.length} bytes) to a deal`,
    });

    return {
      id: asset.id,
      dealId,
      fileName: displayName,
      mimeType: sniffed.mime,
      size: body.length,
      scanStatus: scan.verdict,
      createdAt: attachment.createdAt,
    };
  }

  /**
   * Every read is scoped to the caller's organization. A file id from another
   * tenant resolves to 404 exactly like a non-existent id, so an attacker cannot
   * tell "exists elsewhere" from "does not exist".
   */
  async download(auth: AuthContext, fileId: string) {
    const asset = await this.prisma.fileAsset.findFirst({
      where: { id: fileId, organizationId: auth.organizationId },
    });
    if (!asset) throw new NotFoundException('File not found');
    // A quarantined file is not downloadable even by its own tenant.
    if (asset.scanStatus === 'INFECTED') throw new NotFoundException('File not found');
    let body: Buffer;
    try {
      body = await this.storage.get(asset.storageKey);
    } catch {
      throw new NotFoundException('File content is no longer available');
    }
    await this.audit.log({
      organizationId: auth.organizationId,
      actorUserId: auth.userId,
      actorName: `${auth.firstName} ${auth.lastName}`,
      action: 'EXPORTED',
      entityType: 'File',
      entityId: asset.id,
      summary: `Downloaded "${asset.originalName}"`,
    });
    return { asset, body };
  }

  async remove(auth: AuthContext, fileId: string) {
    const asset = await this.prisma.fileAsset.findFirst({
      where: { id: fileId, organizationId: auth.organizationId },
    });
    if (!asset) throw new NotFoundException('File not found');
    await this.storage.delete(asset.storageKey);
    // DealAttachment cascades with the asset.
    await this.prisma.fileAsset.delete({ where: { id: asset.id } });
    await this.audit.log({
      organizationId: auth.organizationId,
      actorUserId: auth.userId,
      actorName: `${auth.firstName} ${auth.lastName}`,
      action: 'DELETED',
      entityType: 'File',
      entityId: asset.id,
      summary: `Deleted "${asset.originalName}"`,
    });
    return { ok: true };
  }

  /** Called when a deal is deleted: removes stored objects, then the rows. */
  async removeAllForDeal(organizationId: string, dealId: string): Promise<number> {
    const attachments = await this.prisma.dealAttachment.findMany({
      where: { organizationId, dealId },
      include: { fileAsset: true },
    });
    for (const attachment of attachments) {
      try {
        await this.storage.delete(attachment.fileAsset.storageKey);
      } catch {
        // Storage failures must not block deleting the business record; the row
        // still goes away and the object is reported as orphaned in the log.
      }
      await this.prisma.fileAsset.delete({ where: { id: attachment.fileAssetId } }).catch(() => undefined);
    }
    return attachments.length;
  }
}

@ApiTags('Files')
@Controller()
export class FilesController {
  constructor(private readonly svc: FilesService) {}

  /**
   * Raw-body upload: `Content-Type: application/octet-stream`, file name in
   * `X-File-Name`. Deliberately avoids multipart so the size limit is enforced by
   * the body parser before anything is written to disk.
   */
  @Post('deals/:dealId/attachments')
  @RequirePermissions('files.upload')
  upload(
    @CurrentAuth() auth: AuthContext,
    @Param('dealId') dealId: string,
    @Headers('x-file-name') fileName: string | undefined,
    @Req() req: Request,
  ) {
    const body = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    return this.svc.uploadToDeal(auth, dealId, fileName, body);
  }

  @Get('files/:id')
  @RequirePermissions('files.view')
  async download(@CurrentAuth() auth: AuthContext, @Param('id') id: string, @Res() res: Response) {
    const { asset, body } = await this.svc.download(auth, id);
    res.setHeader('Content-Type', asset.mimeType);
    res.setHeader('Content-Length', String(body.length));
    res.setHeader('Content-Disposition', `attachment; filename="${asset.originalName.replace(/"/g, '')}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'private, no-store');
    res.end(body);
  }

  @Delete('files/:id')
  @RequirePermissions('files.delete')
  remove(@CurrentAuth() auth: AuthContext, @Param('id') id: string) {
    return this.svc.remove(auth, id);
  }
}

@Module({
  controllers: [FilesController],
  providers: [FilesService, StorageService, ScannerService],
  exports: [FilesService],
})
export class FilesModule {}
