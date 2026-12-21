import { BadRequestException, Global, Injectable, Module } from '@nestjs/common';
import { PrismaService } from '../../database/prisma.service';

export type TenantRefKind =
  | 'user'
  | 'company'
  | 'contact'
  | 'lead'
  | 'deal'
  | 'pipeline'
  | 'stage'
  | 'task'
  | 'team'
  | 'workspace'
  | 'role'
  | 'invitation';

const LABELS: Record<TenantRefKind, string> = {
  user: 'member',
  company: 'company',
  contact: 'contact',
  lead: 'lead',
  deal: 'deal',
  pipeline: 'pipeline',
  stage: 'pipeline stage',
  task: 'task',
  team: 'team',
  workspace: 'workspace',
  role: 'role',
  invitation: 'invitation',
};

/**
 * Server-side validation of every client-supplied cross-record reference.
 *
 * The client may name a user, company, contact, deal, stage, role, etc. by id.
 * Those ids are untrusted input: this service proves each one belongs to the
 * caller's organization before it is written into a row. Without it a request
 * from Organization A could attach Organization B's records to its own data
 * (cross-tenant reference injection), which is the highest-risk class of bug in
 * a multi-tenant CRM.
 */
@Injectable()
export class TenantRefsService {
  constructor(private readonly prisma: PrismaService) {}

  async assertUserIsMember(organizationId: string, userId: string): Promise<void> {
    if (!organizationId) throw new BadRequestException('No active organization');
    const membership = await this.prisma.organizationMembership.findFirst({
      where: { organizationId, userId, status: 'ACTIVE' },
      select: { id: true },
    });
    if (!membership) {
      throw new BadRequestException('The selected member does not belong to this organization');
    }
  }

  async assertCompany(organizationId: string, id: string): Promise<void> {
    const row = await this.prisma.company.findFirst({
      where: { id, organizationId, deletedAt: null },
      select: { id: true },
    });
    if (!row) throw new BadRequestException('The selected company does not belong to this organization');
  }

  async assertContact(organizationId: string, id: string): Promise<void> {
    const row = await this.prisma.contact.findFirst({
      where: { id, organizationId, deletedAt: null },
      select: { id: true },
    });
    if (!row) throw new BadRequestException('The selected contact does not belong to this organization');
  }

  async assertLead(organizationId: string, id: string): Promise<void> {
    const row = await this.prisma.lead.findFirst({
      where: { id, organizationId, deletedAt: null },
      select: { id: true },
    });
    if (!row) throw new BadRequestException('The selected lead does not belong to this organization');
  }

  async assertDeal(organizationId: string, id: string): Promise<void> {
    const row = await this.prisma.deal.findFirst({
      where: { id, organizationId },
      select: { id: true },
    });
    if (!row) throw new BadRequestException('The selected deal does not belong to this organization');
  }

  async assertPipeline(organizationId: string, id: string): Promise<void> {
    const row = await this.prisma.pipeline.findFirst({
      where: { id, organizationId },
      select: { id: true },
    });
    if (!row) throw new BadRequestException('The selected pipeline does not belong to this organization');
  }

  async assertStage(pipelineId: string, stageId: string): Promise<void> {
    const row = await this.prisma.pipelineStage.findFirst({
      where: { id: stageId, pipelineId },
      select: { id: true },
    });
    if (!row) throw new BadRequestException('The selected stage does not belong to this pipeline');
  }

  async assertTask(organizationId: string, id: string): Promise<void> {
    const row = await this.prisma.task.findFirst({
      where: { id, organizationId },
      select: { id: true },
    });
    if (!row) throw new BadRequestException('The selected task does not belong to this organization');
  }

  async assertTeam(organizationId: string, id: string): Promise<void> {
    const row = await this.prisma.team.findFirst({
      where: { id, organizationId },
      select: { id: true },
    });
    if (!row) throw new BadRequestException('The selected team does not belong to this organization');
  }

  async assertWorkspace(organizationId: string, id: string): Promise<void> {
    const row = await this.prisma.workspace.findFirst({
      where: { id, organizationId },
      select: { id: true },
    });
    if (!row) throw new BadRequestException('The selected workspace does not belong to this organization');
  }

  async assertRole(organizationId: string, id: string): Promise<void> {
    const row = await this.prisma.role.findFirst({
      where: { id, organizationId },
      select: { id: true },
    });
    if (!row) throw new BadRequestException('The selected role does not belong to this organization');
  }

  /**
   * Validate a set of optional references in one call. Null/undefined/empty
   * values are ignored so DTOs can pass their optional fields directly.
   */
  async assertRefs(
    organizationId: string,
    refs: Array<{ kind: TenantRefKind; id?: string | null }>,
  ): Promise<void> {
    for (const ref of refs) {
      if (!ref.id) continue;
      switch (ref.kind) {
        case 'user':
          await this.assertUserIsMember(organizationId, ref.id);
          break;
        case 'company':
          await this.assertCompany(organizationId, ref.id);
          break;
        case 'contact':
          await this.assertContact(organizationId, ref.id);
          break;
        case 'lead':
          await this.assertLead(organizationId, ref.id);
          break;
        case 'deal':
          await this.assertDeal(organizationId, ref.id);
          break;
        case 'pipeline':
          await this.assertPipeline(organizationId, ref.id);
          break;
        case 'task':
          await this.assertTask(organizationId, ref.id);
          break;
        case 'team':
          await this.assertTeam(organizationId, ref.id);
          break;
        case 'workspace':
          await this.assertWorkspace(organizationId, ref.id);
          break;
        case 'role':
          await this.assertRole(organizationId, ref.id);
          break;
        default:
          throw new BadRequestException(`Unsupported reference type: ${LABELS[ref.kind] || String(ref.kind)}`);
      }
    }
  }
}

@Global()
@Module({
  providers: [TenantRefsService],
  exports: [TenantRefsService],
})
export class TenantRefsModule {}
