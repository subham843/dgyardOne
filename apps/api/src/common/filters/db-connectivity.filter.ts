import { ArgumentsHost, Catch, HttpStatus, Logger } from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import type { Request, Response } from 'express';
import { isDbConnectivityError } from '../../prisma/prisma.service';

@Catch()
export class DbConnectivityExceptionFilter extends BaseExceptionFilter {
  private readonly logger = new Logger(DbConnectivityExceptionFilter.name);

  override catch(exception: unknown, host: ArgumentsHost): void {
    if (!isDbConnectivityError(exception)) {
      super.catch(exception, host);
      return;
    }

    const ctx = host.switchToHttp();
    const req = ctx.getRequest<Request>();
    const res = ctx.getResponse<Response>();

    this.logger.warn(
      `DB unreachable on ${req?.method ?? 'HTTP'} ${req?.url ?? ''} — returning 503 Service Unavailable`,
    );

    if (!res.headersSent) {
      res.status(HttpStatus.SERVICE_UNAVAILABLE).json({
        statusCode: HttpStatus.SERVICE_UNAVAILABLE,
        error: 'Service Unavailable',
        message: 'Database temporarily unreachable. Check internet connection or retry in a moment.',
      });
    }
  }
}
