import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { PermissionCode, UserRoleCode } from '@dgyard/shared';

export interface AuthenticatedUser {
  profileId: string;
  memberId: string;
  businessId: string;
  branchId: string | null;
  godownId: string | null;
  roleCode: UserRoleCode;
  fullName: string;
  mobile: string;
  permissions: PermissionCode[];
}

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthenticatedUser => {
    const request = ctx.switchToHttp().getRequest<{ user: AuthenticatedUser }>();
    return request.user;
  },
);
