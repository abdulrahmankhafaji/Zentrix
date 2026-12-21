import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { hashPassword, hashToken, generateOpaqueToken } from '../src/common/utils/security.util';
import { ALL_PERMISSIONS, DEFAULT_ROLE_MATRIX } from '../src/common/permissions.constants';

const prisma = new PrismaClient();

const DEMO_PASSWORD = process.env.SEED_DEMO_PASSWORD || 'ZentrixDemo!2026';

async function main() {
  console.log('Seeding ZENTRIX CRM development database...');

  // 1. Seed global permission catalog
  const permMap = new Map<string, string>();
  for (const p of ALL_PERMISSIONS) {
    const row = await prisma.permission.upsert({
      where: { key: p.key },
      update: { module: p.module, description: p.description },
      create: p,
    });
    permMap.set(p.key, row.id);
  }

  // 2. Seed subscription plans (idempotent)
  const plansData = [
    {
      slug: 'starter',
      name: 'Starter',
      description: 'Ideal for small teams and solo operators getting organized.',
      monthlyPrice: 19,
      annualPrice: 15,
      isCustom: false,
      isPopular: false,
      maxMembers: 3,
      maxWorkspaces: 1,
      maxLeads: 1000,
      maxAiRequests: 100,
      storageGb: 5,
      trialDays: 14,
      sortOrder: 1,
      featuresJson: JSON.stringify([
        '3 Team Members',
        '1 Workspace',
        '1,000 Leads',
        'Basic Contact Management',
        'Email & Chat Support',
        '5 GB Storage',
      ]),
    },
    {
      slug: 'professional',
      name: 'Professional',
      description: 'For growing businesses needing advanced CRM & AI capabilities.',
      monthlyPrice: 49,
      annualPrice: 39,
      isCustom: false,
      isPopular: true,
      maxMembers: 15,
      maxWorkspaces: 5,
      maxLeads: 10000,
      maxAiRequests: 1000,
      storageGb: 50,
      trialDays: 14,
      sortOrder: 2,
      featuresJson: JSON.stringify([
        '15 Team Members',
        '5 Workspaces',
        '10,000 Leads',
        'AI Assistant & Insights',
        'Advanced Sales Pipelines',
        'Custom Fields & Workflows',
        'Priority Support (24/7)',
        '50 GB Storage',
      ]),
    },
    {
      slug: 'enterprise',
      name: 'Enterprise',
      description: 'For large organizations needing custom solutions & dedicated support.',
      monthlyPrice: 0,
      annualPrice: 0,
      isCustom: true,
      isPopular: false,
      maxMembers: -1,
      maxWorkspaces: -1,
      maxLeads: -1,
      maxAiRequests: -1,
      storageGb: -1,
      trialDays: 30,
      sortOrder: 3,
      featuresJson: JSON.stringify([
        'Unlimited Team Members',
        'Unlimited Workspaces',
        'Unlimited Leads',
        'Dedicated Account Manager',
        'Custom API Access & Integrations',
        'SSO & Advanced Security',
        'SLA & 99.9% Uptime Guarantee',
        'Dedicated AI Models',
      ]),
    },
  ];
  const plans: Record<string, { id: string }> = {};
  for (const pd of plansData) {
    plans[pd.slug] = await prisma.subscriptionPlan.upsert({
      where: { slug: pd.slug },
      update: pd,
      create: pd,
    });
  }

  // Helper to seed default system roles for an org
  async function ensureRolesForOrg(orgId: string) {
    const roleMap: Record<string, string> = {};
    for (const [slug, def] of Object.entries(DEFAULT_ROLE_MATRIX)) {
      let role = await prisma.role.findFirst({ where: { organizationId: orgId, slug } });
      if (!role) {
        role = await prisma.role.create({
          data: {
            organizationId: orgId,
            slug,
            name: def.name,
            description: def.description,
            isSystem: slug === 'owner' || slug === 'admin',
          },
        });
      }
      // Ensure permissions synced
      for (const permKey of def.permissions) {
        const permId = permMap.get(permKey);
        if (permId) {
          await prisma.rolePermission.upsert({
            where: { roleId_permissionId: { roleId: role.id, permissionId: permId } },
            update: {},
            create: { roleId: role.id, permissionId: permId },
          });
        }
      }
      roleMap[slug] = role.id;
    }
    return roleMap;
  }

  const pwHash = hashPassword(DEMO_PASSWORD);

  async function upsertUser(data: {
    firstName: string;
    lastName: string;
    email: string;
    jobTitle: string;
    phone?: string;
    bio?: string;
  }) {
    return prisma.user.upsert({
      where: { email: data.email },
      update: { firstName: data.firstName, lastName: data.lastName, jobTitle: data.jobTitle },
      create: {
        ...data,
        passwordHash: pwHash,
        emailVerifiedAt: new Date(),
        status: 'ACTIVE',
        lastActiveAt: new Date(Date.now() - Math.floor(Math.random() * 86400_000 * 3)),
      },
    });
  }

  // 3. Seed Primary Organization (Org A — Zentrix Demo Corp)
  const orgA = await prisma.organization.upsert({
    where: { slug: 'zentrix-demo' },
    update: {},
    create: {
      name: 'Zentrix CRM LLC',
      slug: 'zentrix-demo',
      industry: 'Technology & Software',
      website: 'https://zentrixcrm.example.com',
      companyEmail: 'info@zentrixcrm.example.com',
      phone: '+1 (555) 0199',
      companySize: '51-200 Employees',
      country: 'United States',
      timezone: 'America/New_York',
      defaultCurrency: 'USD',
      brandColor: '#059669',
      status: 'ACTIVE',
    },
  });

  const rolesA = await ensureRolesForOrg(orgA.id);

  // Primary Org Users
  const alex = await upsertUser({
    firstName: 'Alex',
    lastName: 'Morgan',
    email: 'alex@zentrix.example.com',
    jobTitle: 'Founder & Admin',
    phone: '+1 (555) 019-2834',
    bio: 'Managing enterprise relationships and driving revenue growth at Zentrix CRM.',
  });
  const sarah = await upsertUser({
    firstName: 'Sarah',
    lastName: 'Jenkins',
    email: 'sarah@zentrix.example.com',
    jobTitle: 'Sales Manager',
    phone: '+1 (555) 234-5678',
  });
  const michael = await upsertUser({
    firstName: 'Michael',
    lastName: 'Chen',
    email: 'michael@zentrix.example.com',
    jobTitle: 'Senior Account Executive',
    phone: '+1 (555) 345-6789',
  });
  const emily = await upsertUser({
    firstName: 'Emily',
    lastName: 'Davis',
    email: 'emily@zentrix.example.com',
    jobTitle: 'Marketing Manager',
    phone: '+1 (555) 456-7890',
  });
  const jessica = await upsertUser({
    firstName: 'Jessica',
    lastName: 'Taylor',
    email: 'jessica@zentrix.example.com',
    jobTitle: 'Account Executive',
    phone: '+1 (555) 567-8901',
  });
  const elena = await upsertUser({
    firstName: 'Elena',
    lastName: 'Rostova',
    email: 'elena@zentrix.example.com',
    jobTitle: 'Enterprise Sales Rep',
    phone: '+1 (555) 678-9012',
  });
  const david = await upsertUser({
    firstName: 'David',
    lastName: 'Kim',
    email: 'david@zentrix.example.com',
    jobTitle: 'Operations Lead',
    phone: '+1 (555) 789-0123',
  });
  const olivia = await upsertUser({
    firstName: 'Olivia',
    lastName: 'Martinez',
    email: 'olivia@zentrix.example.com',
    jobTitle: 'Customer Success Viewer',
    phone: '+1 (555) 890-1234',
  });

  // Platform Super Admin (separate platform-level entity!)
  const superAdminUser = await upsertUser({
    firstName: 'Alex',
    lastName: 'Carter',
    email: 'superadmin@zentrix.example.com',
    jobTitle: 'Platform Super Admin',
    phone: '+1 (555) 999-0001',
  });
  await prisma.platformAdmin.upsert({
    where: { userId: superAdminUser.id },
    update: { level: 'SUPER_ADMIN' },
    create: { userId: superAdminUser.id, level: 'SUPER_ADMIN' },
  });

  // Org A memberships
  const memberSpecs: [string, string, string][] = [
    [alex.id, rolesA.owner, 'ACTIVE'],
    [sarah.id, rolesA.sales_manager, 'ACTIVE'],
    [michael.id, rolesA.sales_rep, 'ACTIVE'],
    [emily.id, rolesA.marketing_manager, 'ACTIVE'],
    [jessica.id, rolesA.sales_rep, 'ACTIVE'],
    [elena.id, rolesA.sales_rep, 'ACTIVE'],
    [david.id, rolesA.admin, 'ACTIVE'],
    [olivia.id, rolesA.viewer, 'ACTIVE'],
  ];
  for (const [userId, roleId, status] of memberSpecs) {
    await prisma.organizationMembership.upsert({
      where: { organizationId_userId: { organizationId: orgA.id, userId } },
      update: { roleId, status },
      create: { organizationId: orgA.id, userId, roleId, status, invitedById: alex.id },
    });
  }

  // Workspaces for Org A
  const wsGlobal = await prisma.workspace.upsert({
    where: { organizationId_slug: { organizationId: orgA.id, slug: 'global-workspace' } },
    update: {},
    create: {
      organizationId: orgA.id,
      name: 'Global Workspace',
      slug: 'global-workspace',
      description: 'Central workspace for global sales, pipeline, and customer operations.',
      currency: 'USD',
      timezone: 'America/New_York',
      visibility: 'ORG_WIDE',
    },
  });
  await prisma.workspace.upsert({
    where: { organizationId_slug: { organizationId: orgA.id, slug: 'emea-sales' } },
    update: {},
    create: {
      organizationId: orgA.id,
      name: 'EMEA Sales Hub',
      slug: 'emea-sales',
      description: 'Regional workspace for Europe & Middle East enterprise accounts.',
      currency: 'USD',
      timezone: 'Africa/Cairo',
      visibility: 'ORG_WIDE',
    },
  });

  // Teams for Org A
  const existingTeamsA = await prisma.team.count({ where: { organizationId: orgA.id } });
  if (existingTeamsA === 0) {
    const tSales = await prisma.team.create({
      data: {
        organizationId: orgA.id,
        name: 'Sales Team',
        description: 'Enterprise closing and mid-market inbound revenue team.',
        category: 'Sales',
        tags: 'Revenue,Enterprise,Direct Sales',
        teamLeadId: sarah.id,
        revenueTarget: 100000,
        currentRevenue: 78500,
        priority: 'HIGH_PRIORITY',
        members: { create: [{ userId: sarah.id }, { userId: michael.id }, { userId: jessica.id }, { userId: elena.id }] },
      },
    });
    await prisma.team.create({
      data: {
        organizationId: orgA.id,
        name: 'Marketing Team',
        description: 'Demand generation, inbound campaigns, and lead qualification.',
        category: 'Marketing',
        tags: 'Campaigns,Lead Gen,Growth',
        teamLeadId: emily.id,
        revenueTarget: 25000,
        currentRevenue: 18600,
        priority: 'ACTIVE',
        members: { create: [{ userId: emily.id }, { userId: alex.id }] },
      },
    });
    await prisma.team.create({
      data: {
        organizationId: orgA.id,
        name: 'Operations Team',
        description: 'CRM hygiene, billing operations, and onboarding workflows.',
        category: 'Operations',
        tags: 'Logistics,Workflows,SOPs',
        teamLeadId: david.id,
        revenueTarget: 50000,
        currentRevenue: 41200,
        priority: 'ACTIVE',
        members: { create: [{ userId: david.id }, { userId: alex.id }] },
      },
    });
    await prisma.team.create({
      data: {
        organizationId: orgA.id,
        name: 'Customer Success',
        description: 'Account retention, expansion reviews, and NPS programs.',
        category: 'Success',
        tags: 'Retention,Onboarding,Support',
        teamLeadId: olivia.id,
        revenueTarget: 60000,
        currentRevenue: 51000,
        priority: 'ACTIVE',
        members: { create: [{ userId: olivia.id }, { userId: jessica.id }] },
      },
    });
    void tSales;
  }

  // Companies for Org A
  const existingCompaniesA = await prisma.company.count({ where: { organizationId: orgA.id } });
  let compAcme: { id: string } | null = null;
  if (existingCompaniesA === 0) {
    const companyRows = [
      { name: 'Acme Corporation', industry: 'Technology', website: 'acme.example.com', size: '500+', location: 'New York, USA', country: 'United States', email: 'hello@acme.example.com', phone: '+1 (555) 100-2000', ownerId: sarah.id, annualRevenue: 140000000, status: 'ACTIVE', description: 'Enterprise SaaS platform looking for multi-region CRM deployment.' },
      { name: 'NovaTech Solutions', industry: 'Software & IT', website: 'novatech.example.com', size: '180', location: 'San Francisco, USA', country: 'United States', email: 'ops@novatech.example.com', phone: '+1 (555) 200-3000', ownerId: david.id, annualRevenue: 38000000, status: 'ACTIVE', description: 'Fast-growing B2B developer tooling vendor.' },
      { name: 'BrightTech Media', industry: 'Digital Marketing', website: 'brighttech.example.com', size: '95', location: 'Boston, USA', country: 'United States', email: 'contact@brighttech.example.com', phone: '+1 (555) 300-4000', ownerId: elena.id, annualRevenue: 24500000, status: 'ACTIVE', description: 'Performance marketing agency expanding client portals.' },
      { name: 'Apex Global', industry: 'Financial Services', website: 'apexglobal.example.com', size: '410', location: 'Chicago, USA', country: 'United States', email: 'info@apexglobal.example.com', phone: '+1 (555) 400-5000', ownerId: michael.id, annualRevenue: 82000000, status: 'ACTIVE', description: 'Commercial advisory group standardizing deal tracking.' },
      { name: 'CloudNest Systems', industry: 'Cloud Infrastructure', website: 'cloudnest.example.com', size: '240', location: 'Austin, USA', country: 'United States', email: 'team@cloudnest.example.com', phone: '+1 (555) 500-6000', ownerId: jessica.id, annualRevenue: 61000000, status: 'ACTIVE', description: 'Cloud hosting provider migrating legacy spreadsheets.' },
      { name: 'Vertex Solutions', industry: 'Consulting', website: 'vertex.example.com', size: '135', location: 'Seattle, USA', country: 'United States', email: 'hello@vertex.example.com', phone: '+1 (555) 600-7000', ownerId: sarah.id, annualRevenue: 55000000, status: 'PENDING', description: 'Enterprise advisory partner evaluating ZENTRIX AI features.' },
    ];
    const created: { id: string }[] = [];
    for (const c of companyRows) {
      created.push(await prisma.company.create({ data: { ...c, organizationId: orgA.id, workspaceId: wsGlobal.id } }));
    }
    compAcme = created[0];
  } else {
    compAcme = await prisma.company.findFirst({ where: { organizationId: orgA.id, name: 'Acme Corporation' } });
  }

  // Contacts & Leads for Org A
  const allCompaniesA = await prisma.company.findMany({ where: { organizationId: orgA.id } });
  const cByName = new Map(allCompaniesA.map((c) => [c.name, c.id]));

  if ((await prisma.contact.count({ where: { organizationId: orgA.id } })) === 0) {
    const contactRows = [
      { firstName: 'Olivia', lastName: 'Brooks', email: 'olivia.b@acme.example.com', phone: '+1 (555) 234-5678', jobTitle: 'CEO', companyId: cByName.get('Acme Corporation'), contactType: 'CUSTOMER', ownerId: sarah.id },
      { firstName: 'James', lastName: 'Anderson', email: 'james.a@novatech.example.com', phone: '+1 (555) 876-5432', jobTitle: 'CTO', companyId: cByName.get('NovaTech Solutions'), contactType: 'LEAD', ownerId: michael.id },
      { firstName: 'Sophia', lastName: 'Wilson', email: 'sophia.w@cloudnest.example.com', phone: '+1 (555) 345-6789', jobTitle: 'Product Manager', companyId: cByName.get('CloudNest Systems'), contactType: 'CUSTOMER', ownerId: sarah.id },
      { firstName: 'Noah', lastName: 'Taylor', email: 'noah.t@vertex.example.com', phone: '+1 (555) 765-4321', jobTitle: 'VP of Sales', companyId: cByName.get('Vertex Solutions'), contactType: 'OPPORTUNITY', ownerId: emily.id },
      { firstName: 'Jane', lastName: 'Smith', email: 'jane.s@acme.example.com', phone: '+1 (555) 432-1098', jobTitle: 'Procurement Director', companyId: cByName.get('Acme Corporation'), contactType: 'CUSTOMER', ownerId: sarah.id },
      { firstName: 'Marcus', lastName: 'Vance', email: 'marcus@apexglobal.example.com', phone: '+1 (555) 654-3210', jobTitle: 'Founder', companyId: cByName.get('Apex Global'), contactType: 'PARTNER', ownerId: alex.id },
    ];
    for (const row of contactRows) {
      await prisma.contact.create({
        data: { ...row, organizationId: orgA.id, workspaceId: wsGlobal.id, lastActivityAt: new Date(Date.now() - Math.floor(Math.random() * 86400_000 * 6)) },
      });
    }
  }

  if ((await prisma.lead.count({ where: { organizationId: orgA.id } })) === 0) {
    const leadRows = [
      { firstName: 'John', lastName: 'Smith', email: 'john.smith@acme.example.com', phone: '+1 (555) 234-5678', companyName: 'Acme Corporation', companyId: cByName.get('Acme Corporation'), jobTitle: 'VP of Operations', source: 'LinkedIn', status: 'QUALIFIED', priority: 'HIGH', score: 85, ownerId: sarah.id, estimatedValue: 45000, notes: 'Interested in Professional plan for 150+ users across global operations.' },
      { firstName: 'Emily', lastName: 'Brown', email: 'emily.b@novatech.example.com', phone: '+1 (555) 876-5432', companyName: 'NovaTech Solutions', companyId: cByName.get('NovaTech Solutions'), jobTitle: 'RevOps Lead', source: 'Website', status: 'CONTACTED', priority: 'MEDIUM', score: 68, ownerId: michael.id, estimatedValue: 18500, notes: 'Requested technical comparison matrix and API rate limits.' },
      { firstName: 'David', lastName: 'Wilson', email: 'david.w@brighttech.example.com', phone: '+1 (555) 432-1098', companyName: 'BrightTech Media', companyId: cByName.get('BrightTech Media'), jobTitle: 'Head of Growth', source: 'Referral', status: 'NEW', priority: 'HIGH', score: 74, ownerId: jessica.id, estimatedValue: 24000, notes: 'Referred by existing partner; urgent Q1 rollout goal.' },
      { firstName: 'Sophia', lastName: 'Taylor', email: 'sophia.t@cloudnest.example.com', phone: '+1 (555) 987-6543', companyName: 'CloudNest Systems', companyId: cByName.get('CloudNest Systems'), jobTitle: 'Sales Director', source: 'Inbound', status: 'PROPOSAL', priority: 'MEDIUM', score: 81, ownerId: elena.id, estimatedValue: 32000, notes: 'Evaluating annual vs monthly billing discount.' },
      { firstName: 'Daniel', lastName: 'Lee', email: 'd.lee@vertex.example.com', phone: '+1 (555) 345-6789', companyName: 'Vertex Solutions', companyId: cByName.get('Vertex Solutions'), jobTitle: 'Managing Partner', source: 'Cold Outreach', status: 'NEGOTIATION', priority: 'LOW', score: 62, ownerId: michael.id, estimatedValue: 15000, notes: 'Procurement reviewing SLA and data isolation docs.' },
      { firstName: 'Amira', lastName: 'Hassan', email: 'amira.h@niletech.example.com', phone: '+20 10 5550 1234', companyName: 'NileTech Digital', jobTitle: 'Commercial Director', source: 'Webform', status: 'QUALIFIED', priority: 'HIGH', score: 91, ownerId: sarah.id, estimatedValue: 54000, notes: 'Looking for bilingual English/Arabic CRM with RTL interface.' },
      { firstName: 'Liam', lastName: 'OConnor', email: 'liam@apexglobal.example.com', phone: '+1 (555) 711-2233', companyName: 'Apex Global', companyId: cByName.get('Apex Global'), jobTitle: 'Finance VP', source: 'LinkedIn', status: 'NEW', priority: 'MEDIUM', score: 58, ownerId: emily.id, estimatedValue: 12000, notes: 'Downloaded pricing PDF.' },
      { firstName: 'Youssef', lastName: 'Mansour', email: 'y.mansour@cairocloud.example.com', phone: '+20 11 5550 9876', companyName: 'Cairo Cloud', jobTitle: 'CEO', source: 'Referral', status: 'QUALIFIED', priority: 'HIGH', score: 88, ownerId: jessica.id, estimatedValue: 38000, notes: 'Strong fit for Enterprise workspace tier.' },
    ];
    for (const row of leadRows) {
      await prisma.lead.create({
        data: {
          ...row,
          organizationId: orgA.id,
          workspaceId: wsGlobal.id,
          nextFollowUpAt: new Date(Date.now() + 86400_000 * 2),
        },
      });
    }
  }

  // Pipeline & Stages for Org A
  let pipelineA = await prisma.pipeline.findFirst({ where: { organizationId: orgA.id, isDefault: true }, include: { stages: true } });
  if (!pipelineA) {
    pipelineA = await prisma.pipeline.create({
      data: {
        organizationId: orgA.id,
        workspaceId: wsGlobal.id,
        name: 'Primary Pipeline',
        isDefault: true,
        stages: {
          create: [
            { name: 'New Lead', slug: 'new-lead', sortOrder: 1, category: 'OPEN', probability: 15, color: '#3B82F6' },
            { name: 'Contacted', slug: 'contacted', sortOrder: 2, category: 'OPEN', probability: 30, color: '#8B5CF6' },
            { name: 'Qualified', slug: 'qualified', sortOrder: 3, category: 'OPEN', probability: 50, color: '#06B6D4' },
            { name: 'Proposal', slug: 'proposal', sortOrder: 4, category: 'OPEN', probability: 70, color: '#F59E0B' },
            { name: 'Negotiation', slug: 'negotiation', sortOrder: 5, category: 'OPEN', probability: 85, color: '#F43F5E' },
            { name: 'Won', slug: 'won', sortOrder: 6, category: 'WON', probability: 100, color: '#10B981' },
            { name: 'Lost', slug: 'lost', sortOrder: 7, category: 'LOST', probability: 0, color: '#DC2626' },
          ],
        },
      },
      include: { stages: true },
    });
  }
  const stageBySlug = new Map(pipelineA.stages.map((s) => [s.slug, s]));
  const firstContactA = await prisma.contact.findFirst({ where: { organizationId: orgA.id } });

  // Deals for Org A
  if ((await prisma.deal.count({ where: { organizationId: orgA.id } })) === 0) {
    const dealSpecs = [
      { name: 'Acme Enterprise Plan', stage: 'negotiation', value: 120000, company: 'Acme Corporation', ownerId: sarah.id, priority: 'HIGH', tags: 'Enterprise,High Risk', status: 'OPEN', daysOut: 10, desc: 'Enterprise deployment for 500+ seats with custom SLA and priority support.' },
      { name: 'Horizon Logistics Rollout', stage: 'new-lead', value: 19500, company: 'BrightTech Media', ownerId: michael.id, priority: 'MEDIUM', tags: 'Inbound', status: 'OPEN', daysOut: 32 },
      { name: 'Summit Retail CRM', stage: 'new-lead', value: 14000, company: 'CloudNest Systems', ownerId: jessica.id, priority: 'LOW', tags: 'Software', status: 'OPEN', daysOut: 40 },
      { name: 'NovaTech CRM Upgrade', stage: 'contacted', value: 45000, company: 'NovaTech Solutions', ownerId: elena.id, priority: 'HIGH', tags: 'Follow-up,Expansion', status: 'OPEN', daysOut: 18 },
      { name: 'Apex Annual Advisory', stage: 'contacted', value: 22000, company: 'Apex Global', ownerId: michael.id, priority: 'MEDIUM', tags: 'B2B', status: 'OPEN', daysOut: 27 },
      { name: 'Vortex Media Suite', stage: 'qualified', value: 35000, company: 'Vertex Solutions', ownerId: jessica.id, priority: 'HIGH', tags: 'Enterprise', status: 'OPEN', daysOut: 22 },
      { name: 'Pinnacle Group Migration', stage: 'qualified', value: 28000, company: 'CloudNest Systems', ownerId: sarah.id, priority: 'MEDIUM', tags: 'Migration', status: 'OPEN', daysOut: 29 },
      { name: 'Quantum Systems Proposal', stage: 'proposal', value: 52000, company: 'NovaTech Solutions', ownerId: elena.id, priority: 'HIGH', tags: 'Proposal Sent', status: 'OPEN', daysOut: 14 },
      { name: 'BrightTech Annual Contract', stage: 'proposal', value: 78000, company: 'BrightTech Media', ownerId: sarah.id, priority: 'HIGH', tags: 'Stalled,Review', status: 'OPEN', daysOut: 12 },
      { name: 'Beacon Healthcare Sync', stage: 'negotiation', value: 38500, company: 'Apex Global', ownerId: michael.id, priority: 'MEDIUM', tags: 'Reviewing Contract', status: 'OPEN', daysOut: 8 },
      { name: 'Nexus Global Renewal', stage: 'won', value: 44000, company: 'Acme Corporation', ownerId: jessica.id, priority: 'HIGH', tags: 'Closed Won', status: 'WON', daysOut: -5 },
      { name: 'Crestwood Ltd Suite', stage: 'won', value: 24500, company: 'CloudNest Systems', ownerId: michael.id, priority: 'MEDIUM', tags: 'Closed Won', status: 'WON', daysOut: -12 },
      { name: 'Vertex Expansion Phase 1', stage: 'won', value: 16000, company: 'Vertex Solutions', ownerId: elena.id, priority: 'LOW', tags: 'Closed Won', status: 'WON', daysOut: -20 },
      { name: 'Solaris Ventures Pilot', stage: 'lost', value: 12000, company: 'BrightTech Media', ownerId: michael.id, priority: 'LOW', tags: 'Lost to Competitor', status: 'LOST', daysOut: -8, lostReason: 'Budget frozen until next fiscal year.' },
    ];
    for (let i = 0; i < dealSpecs.length; i++) {
      const ds = dealSpecs[i];
      const st = stageBySlug.get(ds.stage)!;
      const deal = await prisma.deal.create({
        data: {
          organizationId: orgA.id,
          workspaceId: wsGlobal.id,
          pipelineId: pipelineA.id,
          stageId: st.id,
          companyId: cByName.get(ds.company) || compAcme?.id || null,
          primaryContactId: firstContactA?.id || null,
          name: ds.name,
          description: ds.desc || `${ds.name} managed within Primary Pipeline.`,
          value: ds.value,
          probability: st.probability,
          expectedCloseDate: new Date(Date.now() + ds.daysOut * 86400_000),
          ownerId: ds.ownerId,
          priority: ds.priority,
          tags: ds.tags,
          status: ds.status,
          wonAt: ds.status === 'WON' ? new Date(Date.now() + ds.daysOut * 86400_000) : null,
          lostAt: ds.status === 'LOST' ? new Date(Date.now() + ds.daysOut * 86400_000) : null,
          lostReason: ds.lostReason || null,
          sortOrder: i,
          lastActivityAt: new Date(Date.now() - (i === 0 ? 14 : i % 5) * 86400_000),
        },
      });
      if (i === 0) {
        await prisma.dealNote.create({
          data: {
            organizationId: orgA.id,
            dealId: deal.id,
            authorId: sarah.id,
            authorName: 'Sarah Jenkins',
            content: 'Procurement team confirmed security questionnaire review. Awaiting final redlines from legal by Friday.',
          },
        });
      }
    }
  }

  // Tasks & Calendar Events
  const firstDealA = await prisma.deal.findFirst({ where: { organizationId: orgA.id } });
  const firstLeadA = await prisma.lead.findFirst({ where: { organizationId: orgA.id } });
  if ((await prisma.task.count({ where: { organizationId: orgA.id } })) === 0) {
    const now = Date.now();
    await prisma.task.createMany({
      data: [
        { organizationId: orgA.id, workspaceId: wsGlobal.id, title: 'Follow up with Acme Corporation', type: 'CALL', relatedLabel: 'Acme Corp', relatedDealId: firstDealA?.id, dueAt: new Date(now + 3600_000 * 4), priority: 'HIGH', status: 'PENDING', assigneeId: sarah.id, createdById: alex.id },
        { organizationId: orgA.id, workspaceId: wsGlobal.id, title: 'Send proposal to NovaTech', type: 'EMAIL', relatedLabel: 'NovaTech Solutions', dueAt: new Date(now + 86400_000), priority: 'HIGH', status: 'PENDING', assigneeId: michael.id, createdById: alex.id },
        { organizationId: orgA.id, workspaceId: wsGlobal.id, title: 'Review Q4 pipeline report', type: 'REVIEW', relatedLabel: 'Internal Analytics', dueAt: new Date(now + 86400_000 * 2), priority: 'MEDIUM', status: 'IN_PROGRESS', assigneeId: alex.id, createdById: alex.id },
        { organizationId: orgA.id, workspaceId: wsGlobal.id, title: 'Call John Smith on pricing', type: 'CALL', relatedLabel: 'John Smith', relatedLeadId: firstLeadA?.id, dueAt: new Date(now + 86400_000 * 3), priority: 'MEDIUM', status: 'NOT_STARTED', assigneeId: jessica.id, createdById: sarah.id },
        { organizationId: orgA.id, workspaceId: wsGlobal.id, title: 'Prepare contract renewal summary', type: 'FINANCE', relatedLabel: 'Summit Retail', dueAt: new Date(now - 86400_000 * 2), priority: 'HIGH', status: 'OVERDUE', assigneeId: david.id, createdById: alex.id },
        { organizationId: orgA.id, workspaceId: wsGlobal.id, title: 'Send company deck and brochure', type: 'EMAIL', relatedLabel: 'Acme Corp', dueAt: new Date(now - 86400_000), priority: 'LOW', status: 'COMPLETED', completedAt: new Date(now - 86400_000), assigneeId: sarah.id, createdById: sarah.id },
      ],
    });
  }

  if ((await prisma.calendarEvent.count({ where: { organizationId: orgA.id } })) === 0) {
    const today = new Date();
    const y = today.getFullYear();
    const m = today.getMonth();
    const d = today.getDate();
    await prisma.calendarEvent.createMany({
      data: [
        { organizationId: orgA.id, workspaceId: wsGlobal.id, title: 'NovaTech Product Demo', eventType: 'DEMO', startAt: new Date(y, m, d, 9, 30), endAt: new Date(y, m, d, 10, 30), attendees: 'Sarah Jenkins, James Anderson', color: '#059669', createdById: sarah.id },
        { organizationId: orgA.id, workspaceId: wsGlobal.id, title: 'Acme Executive Alignment', eventType: 'MEETING', startAt: new Date(y, m, d + 1, 11, 0), endAt: new Date(y, m, d + 1, 12, 0), attendees: 'Alex Morgan, Olivia Brooks', color: '#3B82F6', createdById: alex.id },
        { organizationId: orgA.id, workspaceId: wsGlobal.id, title: 'BrightTech Proposal Review', eventType: 'DEADLINE', startAt: new Date(y, m, Math.min(28, d + 3), 14, 0), endAt: new Date(y, m, Math.min(28, d + 3), 15, 0), attendees: 'David Kim, Sarah Jenkins', color: '#F43F5E', createdById: david.id },
        { organizationId: orgA.id, workspaceId: wsGlobal.id, title: 'Weekly Sales Sync', eventType: 'MEETING', startAt: new Date(y, m, Math.max(1, d - 2), 10, 0), endAt: new Date(y, m, Math.max(1, d - 2), 11, 0), attendees: 'Sales Team', color: '#8B5CF6', createdById: alex.id },
        { organizationId: orgA.id, workspaceId: wsGlobal.id, title: 'Send Contract Reminder', eventType: 'REMINDER', startAt: new Date(y, m, Math.min(28, d + 5), 16, 0), endAt: new Date(y, m, Math.min(28, d + 5), 16, 30), attendees: 'Elena Rostova', color: '#F59E0B', createdById: elena.id },
      ],
    });
  }

  // Invitations for Org A
  if ((await prisma.invitation.count({ where: { organizationId: orgA.id } })) === 0) {
    await prisma.invitation.createMany({
      data: [
        { organizationId: orgA.id, workspaceId: wsGlobal.id, teamName: 'Sales Team', email: 'john.new@example.com', roleId: rolesA.sales_rep, invitedById: sarah.id, tokenHash: hashToken(generateOpaqueToken()), expiresAt: new Date(Date.now() + 86400_000 * 5), status: 'PENDING' },
        { organizationId: orgA.id, workspaceId: wsGlobal.id, teamName: 'Customer Success', email: 'clara.t@example.com', roleId: rolesA.viewer, invitedById: alex.id, tokenHash: hashToken(generateOpaqueToken()), expiresAt: new Date(Date.now() + 86400_000 * 2), status: 'PENDING' },
        { organizationId: orgA.id, workspaceId: wsGlobal.id, teamName: 'Marketing Team', email: 'maria@example.com', roleId: rolesA.marketing_manager, invitedById: alex.id, tokenHash: hashToken(generateOpaqueToken()), expiresAt: new Date(Date.now() + 86400_000 * 7), acceptedAt: new Date(Date.now() - 86400_000 * 10), status: 'ACCEPTED' },
        { organizationId: orgA.id, workspaceId: wsGlobal.id, teamName: 'Operations', email: 'expired.user@example.com', roleId: rolesA.sales_rep, invitedById: sarah.id, tokenHash: hashToken(generateOpaqueToken()), expiresAt: new Date(Date.now() - 86400_000 * 3), status: 'EXPIRED' },
      ],
    });
  }

  // Activities & Notifications
  if ((await prisma.activityLog.count({ where: { organizationId: orgA.id } })) === 0) {
    await prisma.activityLog.createMany({
      data: [
        { organizationId: orgA.id, actorUserId: sarah.id, actorName: 'Sarah Jenkins', actorEmail: sarah.email, actorType: 'USER', action: 'STAGE_CHANGED', entityType: 'Deal', summary: 'Updated deal "Acme Enterprise Plan" to Negotiation', ipAddress: '192.168.1.45' },
        { organizationId: orgA.id, actorUserId: alex.id, actorName: 'Alex Morgan', actorEmail: alex.email, actorType: 'USER', action: 'CREATED', entityType: 'Task', summary: 'Assigned follow-up task to David Kim', ipAddress: '192.168.1.18' },
        { organizationId: orgA.id, actorName: 'System', actorType: 'SYSTEM', action: 'CREATED', entityType: 'Lead', summary: 'New inbound lead generated from Webform (Amira Hassan)', ipAddress: 'system' },
        { organizationId: orgA.id, actorUserId: jessica.id, actorName: 'Jessica Taylor', actorEmail: jessica.email, actorType: 'USER', action: 'UPDATED', entityType: 'Deal', summary: 'Closed deal "Nexus Global Renewal" ($44,000 Won)', ipAddress: '192.168.1.22' },
        { organizationId: orgA.id, actorName: 'System', actorType: 'SYSTEM', action: 'INVOICE', entityType: 'Invoice', summary: 'Generated sandbox invoice INV-2026-001 ($49.00)', ipAddress: 'system' },
        { organizationId: orgA.id, actorUserId: michael.id, actorName: 'Michael Chen', actorEmail: michael.email, actorType: 'USER', action: 'EXPORTED', entityType: 'Report', summary: 'Exported Sales Pipeline CSV report', ipAddress: '192.168.1.56' },
      ],
    });
  }

  if ((await prisma.notification.count({ where: { organizationId: orgA.id } })) === 0) {
    await prisma.notification.createMany({
      data: [
        { organizationId: orgA.id, recipientUserId: alex.id, category: 'DEALS', title: 'Sarah Jenkins assigned you a new lead', body: 'Acme Corp • John Smith (Lead Score 85)', actionLabel: 'View Leads', actionHref: '/leads' },
        { organizationId: orgA.id, recipientUserId: alex.id, category: 'DEALS', title: 'Acme Enterprise Plan moved to Negotiation', body: 'Stage updated by Sarah Jenkins • $120,000', actionLabel: 'Open Pipeline', actionHref: '/pipeline' },
        { organizationId: orgA.id, recipientUserId: alex.id, category: 'TASKS', title: 'Task due today: Follow up with Acme Corporation', body: 'Priority: High • Assigned to Sarah Jenkins', actionLabel: 'Go to Tasks', actionHref: '/tasks' },
        { organizationId: orgA.id, recipientUserId: alex.id, category: 'MENTIONS', title: 'Michael Chen mentioned you in a comment', body: '@Alex please review the updated terms on NovaTech CRM Upgrade.', actionLabel: 'View Activity', actionHref: '/activities', readAt: new Date(Date.now() - 3600_000) },
        { organizationId: orgA.id, recipientUserId: alex.id, category: 'SYSTEM', title: 'Sandbox invoice INV-2026-001 marked paid', body: 'Professional Plan renewal ($49.00 — demo billing)', actionLabel: 'View Invoices', actionHref: '/billing/invoices', readAt: new Date(Date.now() - 86400_000) },
      ],
    });
  }

  // Subscription, Invoices, Tokenized Payment Methods for Org A (NO raw card PAN/CVC ever!)
  let subA = await prisma.subscription.findFirst({ where: { organizationId: orgA.id } });
  if (!subA) {
    subA = await prisma.subscription.create({
      data: {
        organizationId: orgA.id,
        planId: plans.professional.id,
        provider: 'SANDBOX',
        billingCycle: 'MONTHLY',
        status: 'ACTIVE',
        currentPeriodStart: new Date('2026-12-19'),
        currentPeriodEnd: new Date('2027-01-19'),
      },
    });
  }

  if ((await prisma.invoice.count({ where: { organizationId: orgA.id } })) === 0) {
    await prisma.invoice.createMany({
      data: [
        { organizationId: orgA.id, subscriptionId: subA.id, invoiceNumber: 'INV-2026-001', description: 'Professional Plan — Dec 2026 (Sandbox)', amount: 49, status: 'PAID', issuedAt: new Date('2026-12-19'), dueAt: new Date('2026-12-26'), paidAt: new Date('2026-12-19') },
        { organizationId: orgA.id, subscriptionId: subA.id, invoiceNumber: 'INV-2026-002', description: 'Enterprise AI Credits Add-on (Sandbox)', amount: 299, status: 'PAID', issuedAt: new Date('2026-12-05'), dueAt: new Date('2026-12-12'), paidAt: new Date('2026-12-05') },
        { organizationId: orgA.id, subscriptionId: subA.id, invoiceNumber: 'INV-2026-003', description: 'Professional Plan — Nov 2026 (Sandbox)', amount: 49, status: 'PAID', issuedAt: new Date('2026-11-19'), dueAt: new Date('2026-11-26'), paidAt: new Date('2026-11-19') },
        { organizationId: orgA.id, subscriptionId: subA.id, invoiceNumber: 'INV-2026-004', description: 'Custom Integration Advisory (Sandbox)', amount: 850, status: 'OUTSTANDING', issuedAt: new Date('2026-11-02'), dueAt: new Date('2026-12-30') },
      ],
    });
    await prisma.paymentTransaction.createMany({
      data: [
        { organizationId: orgA.id, provider: 'SANDBOX', providerTransactionId: 'txn_sbx_001', amount: 49, status: 'SUCCEEDED' },
        { organizationId: orgA.id, provider: 'SANDBOX', providerTransactionId: 'txn_sbx_002', amount: 299, status: 'SUCCEEDED' },
      ],
    });
  }

  if ((await prisma.paymentMethod.count({ where: { organizationId: orgA.id } })) === 0) {
    await prisma.paymentMethod.createMany({
      data: [
        { organizationId: orgA.id, provider: 'SANDBOX_TOKENIZED', providerPaymentMethodId: 'pm_tok_demo_visa_4242', cardholderName: 'Alex Morgan', brand: 'Visa', last4: '4242', expiryMonth: 8, expiryYear: 2028, isDefault: true },
        { organizationId: orgA.id, provider: 'SANDBOX_TOKENIZED', providerPaymentMethodId: 'pm_tok_demo_mc_8210', cardholderName: 'Alex Morgan', brand: 'Mastercard', last4: '8210', expiryMonth: 11, expiryYear: 2027, isDefault: false },
      ],
    });
  }

  // AI Conversations & Saved Insights
  if ((await prisma.aIConversation.count({ where: { organizationId: orgA.id } })) === 0) {
    const conv = await prisma.aIConversation.create({
      data: {
        organizationId: orgA.id,
        userId: alex.id,
        title: 'Weekly Pipeline Review',
        mode: 'DEMO_LOCAL',
        messages: {
          create: [
            { role: 'user', content: 'Which deals need my attention this week?' },
            {
              role: 'assistant',
              content: '[Local Rule-Based Analysis] Based on live tenant deal activity, stage progress, and upcoming close dates, here are the top 3 deals that need attention this week:',
              metadataJson: JSON.stringify({
                atRiskDeals: [
                  { name: 'Acme Enterprise Plan', value: 120000, risk: 'HIGH', reason: 'No activity recorded in 14 days.' },
                  { name: 'BrightTech Annual Contract', value: 78000, risk: 'MEDIUM', reason: 'High value deal still in Proposal stage.' },
                  { name: 'NovaTech CRM Upgrade', value: 45000, risk: 'MEDIUM', reason: 'Follow-up task pending assignment confirmation.' },
                ],
                recommendedActions: [
                  'Email Acme main stakeholder (Urgent)',
                  'Re-engage NovaTech contact',
                  'Schedule BrightTech proposal review',
                ],
              }),
            },
          ],
        },
      },
    });
    await prisma.savedInsight.create({
      data: {
        organizationId: orgA.id,
        userId: alex.id,
        conversationId: conv.id,
        title: 'High-Value Stalled Deals',
        content: 'Acme Enterprise Plan ($120,000) and BrightTech Annual Contract ($78,000) account for 54% of open high-risk pipeline.',
        relatedEntityType: 'Pipeline',
      },
    });
    await prisma.usageRecord.create({
      data: {
        organizationId: orgA.id,
        metric: 'AI_REQUEST',
        quantity: 320,
        periodStart: new Date('2026-12-01'),
        periodEnd: new Date('2026-12-31'),
        source: 'seed',
      },
    });
  }

  // 4. Seed Organization B (Horizon Ventures) — strictly isolated tenant for IDOR/isolation verification!
  const orgB = await prisma.organization.upsert({
    where: { slug: 'horizon-ventures' },
    update: {},
    create: {
      name: 'Horizon Ventures',
      slug: 'horizon-ventures',
      industry: 'Financial Services',
      website: 'https://horizonventures.example.com',
      companyEmail: 'hello@horizonventures.example.com',
      companySize: '11-50 Employees',
      country: 'Egypt',
      timezone: 'Africa/Cairo',
      defaultCurrency: 'USD',
      status: 'TRIAL',
    },
  });
  const rolesB = await ensureRolesForOrg(orgB.id);
  const layla = await upsertUser({
    firstName: 'Layla',
    lastName: 'Mansour',
    email: 'layla@horizon.example.com',
    jobTitle: 'Managing Director',
    phone: '+20 10 1111 2222',
  });
  await prisma.organizationMembership.upsert({
    where: { organizationId_userId: { organizationId: orgB.id, userId: layla.id } },
    update: { roleId: rolesB.owner, status: 'ACTIVE' },
    create: { organizationId: orgB.id, userId: layla.id, roleId: rolesB.owner, status: 'ACTIVE' },
  });
  const wsB = await prisma.workspace.upsert({
    where: { organizationId_slug: { organizationId: orgB.id, slug: 'cairo-hq' } },
    update: {},
    create: {
      organizationId: orgB.id,
      name: 'Cairo HQ',
      slug: 'cairo-hq',
      description: 'Isolated workspace for Horizon Ventures (Tenant B).',
      timezone: 'Africa/Cairo',
    },
  });
  if ((await prisma.lead.count({ where: { organizationId: orgB.id } })) === 0) {
    await prisma.lead.create({
      data: {
        organizationId: orgB.id,
        workspaceId: wsB.id,
        firstName: 'SECRET',
        lastName: 'TenantBLead',
        email: 'confidential@horizon.example.com',
        companyName: 'RedSea Logistics (Org B Only)',
        status: 'QUALIFIED',
        priority: 'HIGH',
        score: 95,
        ownerId: layla.id,
        estimatedValue: 99999,
        notes: 'Must NEVER be visible to Organization A users.',
      },
    });
    await prisma.subscription.create({
      data: {
        organizationId: orgB.id,
        planId: plans.starter.id,
        provider: 'SANDBOX',
        billingCycle: 'MONTHLY',
        status: 'TRIALING',
        currentPeriodEnd: new Date(Date.now() + 86400_000 * 14),
      },
    });
  }
  if ((await prisma.pipeline.count({ where: { organizationId: orgB.id } })) === 0) {
    await prisma.pipeline.create({
      data: {
        organizationId: orgB.id,
        workspaceId: wsB.id,
        name: 'Horizon Sales',
        isDefault: true,
        stages: {
          create: [
            { name: 'New Lead', slug: 'new-lead', sortOrder: 1, category: 'OPEN', probability: 15, color: '#3B82F6' },
            { name: 'Qualified', slug: 'qualified', sortOrder: 2, category: 'OPEN', probability: 50, color: '#06B6D4' },
            { name: 'Won', slug: 'won', sortOrder: 3, category: 'WON', probability: 100, color: '#10B981' },
            { name: 'Lost', slug: 'lost', sortOrder: 4, category: 'LOST', probability: 0, color: '#DC2626' },
          ],
        },
      },
    });
  }

  // Tenant B supporting records so cross-tenant isolation can be exercised
  // against companies, contacts, deals and tasks — not only leads.
  const pipelineB = await prisma.pipeline.findFirst({ where: { organizationId: orgB.id, isDefault: true }, include: { stages: { orderBy: { sortOrder: 'asc' } } } });
  let companyB = await prisma.company.findFirst({ where: { organizationId: orgB.id, name: 'RedSea Logistics' } });
  if (!companyB) {
    companyB = await prisma.company.create({
      data: {
        organizationId: orgB.id,
        workspaceId: wsB.id,
        name: 'RedSea Logistics',
        industry: 'Logistics',
        website: 'https://redsea.example.com',
        ownerId: layla.id,
        annualRevenue: 4200000,
      },
    });
  }
  let contactB = await prisma.contact.findFirst({ where: { organizationId: orgB.id, email: 'procurement@redsea.example.com' } });
  if (!contactB) {
    contactB = await prisma.contact.create({
      data: {
        organizationId: orgB.id,
        workspaceId: wsB.id,
        firstName: 'Hassan',
        lastName: 'Adel',
        email: 'procurement@redsea.example.com',
        phone: '+20 10 3333 4444',
        jobTitle: 'Head of Procurement',
        companyId: companyB.id,
        ownerId: layla.id,
      },
    });
  }
  if ((await prisma.deal.count({ where: { organizationId: orgB.id } })) === 0 && pipelineB) {
    const openStage = pipelineB.stages.find((s) => s.category === 'OPEN') || pipelineB.stages[0];
    await prisma.deal.create({
      data: {
        organizationId: orgB.id,
        workspaceId: wsB.id,
        pipelineId: pipelineB.id,
        stageId: openStage.id,
        companyId: companyB.id,
        primaryContactId: contactB.id,
        name: 'SECRET TenantB Deal',
        value: 250000,
        probability: openStage.probability,
        ownerId: layla.id,
        priority: 'HIGH',
        status: 'OPEN',
      },
    });
  }
  if ((await prisma.task.count({ where: { organizationId: orgB.id } })) === 0) {
    await prisma.task.create({
      data: {
        organizationId: orgB.id,
        workspaceId: wsB.id,
        title: 'SECRET TenantB Task',
        assigneeId: layla.id,
        createdById: layla.id,
        dueAt: new Date(Date.now() + 86400_000 * 3),
        priority: 'HIGH',
      },
    });
  }

  console.log('Seed completed cleanly!');
  console.log('Accounts created (see docs/development-accounts.md):');
  console.log('  Org A Owner:       alex@zentrix.example.com');
  console.log('  Org A Sales Mgr:   sarah@zentrix.example.com');
  console.log('  Org A Viewer:      olivia@zentrix.example.com');
  console.log('  Org B Owner:       layla@horizon.example.com');
  console.log('  Platform Admin:    superadmin@zentrix.example.com');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
