import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import { hasAnyPermission, PERMISSIONS } from '@dgyard/shared';
import { CurrentUser, type AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { RequireModule } from '../common/decorators/require-module.decorator';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { VisitsService } from './visits.service';

const startVisitSchema = z.object({
  dealerId: z.string().uuid(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  note: z.string().max(400).optional(),
});

const endVisitSchema = z.object({
  note: z.string().max(400).optional(),
  nextFollowUpAt: z.string().optional(),
});

@Controller('visits')
@RequireModule('field-visits')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class VisitsController {
  constructor(private readonly visitsService: VisitsService) {}

  @Post('start')
  @RequirePermissions(PERMISSIONS.VISITS_SELF)
  startVisit(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(startVisitSchema)) body: z.infer<typeof startVisitSchema>,
  ) {
    return this.visitsService.startVisit(user, body);
  }

  @Post(':id/end')
  @RequirePermissions(PERMISSIONS.VISITS_SELF)
  endVisit(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(endVisitSchema)) body: z.infer<typeof endVisitSchema>,
  ) {
    return this.visitsService.endVisit(user, id, body);
  }

  @Get()
  listVisits(
    @CurrentUser() user: AuthenticatedUser,
    @Query('date') date?: string,
    @Query('memberId') memberId?: string,
    @Query('dealerId') dealerId?: string,
  ) {
    if (
      !hasAnyPermission(user.permissions, [
        PERMISSIONS.VISITS_VIEW_ALL,
        PERMISSIONS.VISITS_SELF,
      ])
    ) {
      throw new ForbiddenException('Insufficient permissions to view visits');
    }
    return this.visitsService.listVisits(user, { date, memberId, dealerId });
  }
}
