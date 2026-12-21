import { Injectable, CanActivate, ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PERMISSIONS_KEY, SUPER_ADMIN_KEY, AuthContext } from '../decorators/auth.decorators';

@Injectable()
export class PermissionsGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiresSuperAdmin = this.reflector.getAllAndOverride<boolean>(SUPER_ADMIN_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    const requiredPermissions = this.reflector.getAllAndOverride<string[]>(PERMISSIONS_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!requiresSuperAdmin && (!requiredPermissions || requiredPermissions.length === 0)) {
      return true;
    }

    const req = context.switchToHttp().getRequest();
    const auth = req.auth as AuthContext | undefined;
    if (!auth) {
      throw new ForbiddenException('Missing authorization context');
    }

    if (requiresSuperAdmin) {
      if (!auth.isPlatformAdmin) {
        throw new ForbiddenException('Platform Super Admin access required');
      }
      return true;
    }

    // The provisioned system Owner role holds every permission, so it passes
    // without consulting the list. The check requires isSystem so a custom role
    // that happens to be named "Owner" cannot inherit this bypass.
    if (auth.roleIsSystem && auth.roleSlug === 'owner') return true;

    const missing = requiredPermissions.filter((perm) => !auth.permissions.includes(perm));
    if (missing.length > 0) {
      throw new ForbiddenException(`Missing required permission(s): ${missing.join(', ')}`);
    }
    return true;
  }
}
