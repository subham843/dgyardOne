import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { CurrentUser, type AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { AuthService } from './auth.service';

const loginSchema = z.object({
  identifier: z.string().min(3),
  password: z.string().min(6),
  deviceName: z.string().max(120).optional(),
  platform: z.enum(['WEB', 'ANDROID', 'DESKTOP']).optional(),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(10),
});

const logoutSchema = z.object({
  refreshToken: z.string().optional(),
});

const switchCompanySchema = z.object({
  businessId: z.string().uuid(),
  refreshToken: z.string().optional(),
  deviceName: z.string().max(120).optional(),
  platform: z.enum(['WEB', 'ANDROID', 'DESKTOP']).optional(),
});

const createCompanySchema = z.object({
  businessName: z.string().min(2).max(150),
  legalName: z.string().max(150).optional(),
  gstin: z.string().max(20).optional(),
  city: z.string().max(100).optional(),
  state: z.string().max(100).optional(),
  industryType: z.string().max(60).optional(),
  phone: z.string().max(20).optional(),
  email: z.string().email().optional().or(z.literal('')),
  refreshToken: z.string().optional(),
  deviceName: z.string().max(120).optional(),
  platform: z.enum(['WEB', 'ANDROID', 'DESKTOP']).optional(),
});

function extractClientIp(req: Request): string | undefined {
  const cfIp = req.headers['cf-connecting-ip'];
  if (typeof cfIp === 'string' && cfIp.trim()) {
    return cfIp.trim();
  }
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim()) {
    return forwarded.split(',')[0]?.trim();
  }
  if (Array.isArray(forwarded) && forwarded.length > 0) {
    return forwarded[0]?.split(',')[0]?.trim();
  }
  return req.ip;
}

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('login')
  @HttpCode(HttpStatus.OK)
  login(
    @Body(new ZodValidationPipe(loginSchema)) body: z.infer<typeof loginSchema>,
    @Req() req: Request,
  ) {
    return this.authService.login({
      ...body,
      ipAddress: extractClientIp(req),
    });
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  refresh(
    @Body(new ZodValidationPipe(refreshSchema)) body: z.infer<typeof refreshSchema>,
    @Req() req: Request,
  ) {
    return this.authService.refresh(body.refreshToken, extractClientIp(req));
  }

  @Post('logout')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  async logout(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(logoutSchema)) body: z.infer<typeof logoutSchema>,
  ) {
    await this.authService.logout(user.profileId, body.refreshToken);
    return { success: true };
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  me(@CurrentUser() user: AuthenticatedUser) {
    return user;
  }

  @Get('companies')
  @UseGuards(JwtAuthGuard)
  listCompanies(@CurrentUser() user: AuthenticatedUser) {
    return this.authService.listCompanies(user.profileId);
  }

  @Post('switch-company')
  @UseGuards(JwtAuthGuard)
  @HttpCode(HttpStatus.OK)
  switchCompany(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(switchCompanySchema)) body: z.infer<typeof switchCompanySchema>,
    @Req() req: Request,
  ) {
    return this.authService.switchCompany(user.profileId, {
      ...body,
      ipAddress: extractClientIp(req),
    });
  }

  @Post('companies')
  @UseGuards(JwtAuthGuard)
  createCompany(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createCompanySchema)) body: z.infer<typeof createCompanySchema>,
    @Req() req: Request,
  ) {
    return this.authService.createCompany(user, {
      ...body,
      ipAddress: extractClientIp(req),
    });
  }
}
