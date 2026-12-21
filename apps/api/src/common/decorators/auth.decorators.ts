import { SetMetadata, createParamDecorator, ExecutionContext } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

export const PERMISSIONS_KEY = 'requiredPermissions';
export const RequirePermissions = (...permissions: string[]) => SetMetadata(PERMISSIONS_KEY, permissions);

export const SUPER_ADMIN_KEY = 'requiresSuperAdmin';
export const RequireSuperAdmin = () => SetMetadata(SUPER_ADMIN_KEY, true);

export interface AuthContext {
  sessionId: string;
  userId: string;
  email: string;
  firstName: string;
  lastName: string;
  organizationId: string;
  workspaceId: string | null;
  roleId: string;
  roleSlug: string;
  roleName: string;
  /** True only for the provisioned system Owner role (never for a custom role named "Owner"). */
  roleIsSystem: boolean;
  permissions: string[];
  isPlatformAdmin: boolean;
}

export const CurrentAuth = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthContext => {
    const req = ctx.switchToHttp().getRequest();
    return req.auth as AuthContext;
  },
);
