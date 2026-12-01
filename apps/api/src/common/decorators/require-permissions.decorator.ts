import { SetMetadata } from '@nestjs/common';
import type { PermissionCode } from '@dgyard/shared';

export const PERMISSIONS_KEY = 'required_permissions';

export const RequirePermissions = (...permissions: PermissionCode[]) =>
  SetMetadata(PERMISSIONS_KEY, permissions);
