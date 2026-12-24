import {
  Body,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { z } from 'zod';
import {
  ATTENDANCE_STATUSES,
  HOLIDAY_TYPES,
  hasAnyPermission,
  PERMISSIONS,
} from '@dgyard/shared';
import { CurrentUser, type AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { AttendanceService } from './attendance.service';

const checkInSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  accuracy: z.number().nonnegative().optional(),
  deviceInfo: z.string().max(200).optional(),
  photoBase64: z.string().optional(),
});

const checkOutSchema = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
  accuracy: z.number().nonnegative().optional(),
  photoBase64: z.string().optional(),
});

const correctSchema = z.object({
  status: z.enum(ATTENDANCE_STATUSES),
  correctionReason: z.string().min(3).max(300),
});

const reopenSchema = z.object({
  reason: z.string().min(3).max(300),
});

const requestReopenSchema = z.object({
  reason: z.string().max(300).optional(),
});

const holdSchema = z.object({
  holdForAudit: z.boolean(),
});

const markMemberSchema = z.object({
  memberId: z.string().uuid(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD'),
  status: z.enum(ATTENDANCE_STATUSES),
  reason: z.string().min(2).max(300).optional(),
});

const createHolidaySchema = z.object({
  holidayDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD'),
  name: z.string().min(2).max(120),
  holidayType: z.enum(HOLIDAY_TYPES).optional(),
  isPaid: z.boolean().optional(),
});

@Controller('attendance')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class AttendanceController {
  constructor(private readonly attendanceService: AttendanceService) {}

  @Post('check-in')
  @RequirePermissions(PERMISSIONS.ATTENDANCE_SELF)
  checkIn(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(checkInSchema)) body: z.infer<typeof checkInSchema>,
  ) {
    return this.attendanceService.checkIn(user, body);
  }

  @Post('check-out')
  @RequirePermissions(PERMISSIONS.ATTENDANCE_SELF)
  checkOut(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(checkOutSchema)) body: z.infer<typeof checkOutSchema>,
  ) {
    return this.attendanceService.checkOut(user, body);
  }

  @Get('dashboard')
  getDashboard(
    @CurrentUser() user: AuthenticatedUser,
    @Query('date') date?: string,
  ) {
    if (
      !hasAnyPermission(user.permissions, [
        PERMISSIONS.ATTENDANCE_VIEW_ALL,
        PERMISSIONS.ATTENDANCE_SELF,
      ])
    ) {
      throw new ForbiddenException('Insufficient permissions to view attendance');
    }
    return this.attendanceService.getDashboard(user, date);
  }

  @Patch(':id/correct')
  @RequirePermissions(PERMISSIONS.ATTENDANCE_CORRECT)
  correct(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(correctSchema)) body: z.infer<typeof correctSchema>,
  ) {
    return this.attendanceService.correctAttendance(user, id, body);
  }

  @Post(':id/reopen')
  @RequirePermissions(PERMISSIONS.ATTENDANCE_CORRECT)
  reopenCheckOut(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(reopenSchema)) body: z.infer<typeof reopenSchema>,
  ) {
    return this.attendanceService.reopenCheckOut(user, id, body.reason);
  }

  @Post('request-reopen')
  @RequirePermissions(PERMISSIONS.ATTENDANCE_SELF)
  requestReopen(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(requestReopenSchema))
    body: z.infer<typeof requestReopenSchema>,
  ) {
    return this.attendanceService.requestCheckOutReopen(user, body.reason);
  }

  @Post('mark')
  @RequirePermissions(PERMISSIONS.ATTENDANCE_CORRECT)
  markStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(markMemberSchema)) body: z.infer<typeof markMemberSchema>,
  ) {
    return this.attendanceService.markMemberAttendance(user, body);
  }

  @Get('holidays')
  listHolidays(
    @CurrentUser() user: AuthenticatedUser,
    @Query('year') year?: string,
  ) {
    return this.attendanceService.listHolidays(
      user.businessId,
      year ? Number(year) : undefined,
    );
  }

  @Post('holidays')
  @RequirePermissions(PERMISSIONS.SETTINGS_MANAGE)
  createHoliday(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createHolidaySchema)) body: z.infer<typeof createHolidaySchema>,
  ) {
    return this.attendanceService.createHoliday(user, body);
  }

  @Delete('holidays/:id')
  @RequirePermissions(PERMISSIONS.SETTINGS_MANAGE)
  deleteHoliday(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
  ) {
    return this.attendanceService.deleteHoliday(user, id);
  }

  @Patch('photos/:photoId/hold')
  @RequirePermissions(PERMISSIONS.ATTENDANCE_CORRECT)
  setHold(
    @CurrentUser() user: AuthenticatedUser,
    @Param('photoId') photoId: string,
    @Body(new ZodValidationPipe(holdSchema)) body: z.infer<typeof holdSchema>,
  ) {
    return this.attendanceService.setPhotoAuditHold(user, photoId, body.holdForAudit);
  }

  @Get('photos/:photoId/file')
  async getPhotoFile(
    @CurrentUser() user: AuthenticatedUser,
    @Param('photoId') photoId: string,
    @Res() res: Response,
  ) {
    const file = await this.attendanceService.getPhotoFile(user, photoId);
    res.setHeader('Content-Type', file.mimeType);
    res.send(file.bytes);
  }

  @Post('photos/purge-expired')
  @RequirePermissions(PERMISSIONS.SETTINGS_MANAGE)
  purgeExpired() {
    return this.attendanceService.runRetentionPurgeNow();
  }
}
