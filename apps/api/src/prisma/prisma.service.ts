import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

const TRANSIENT_CODES = new Set(['P1001', 'P1002', 'P1017', 'P2024']);

export function isDbConnectivityError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const code = (err as { code?: unknown }).code;
  if (typeof code === 'string' && TRANSIENT_CODES.has(code)) return true;
  const name = (err as { name?: unknown }).name;
  if (name === 'PrismaClientInitializationError') return true;
  const message = (err as { message?: unknown }).message;
  return (
    typeof message === 'string' &&
    /Can't reach database server|Server has closed the connection|Connection terminated|Timed out fetching a new connection|ETIMEDOUT|ECONNRESET|ECONNREFUSED/i.test(
      message,
    )
  );
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PrismaService.name);

  constructor() {
    super();

    // Auto-retry transient Neon wake-up / pooler connection drops before failing requests
    this.$use(async (params, next) => {
      const maxAttempts = 3;
      let lastErr: unknown;
      for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        try {
          return await next(params);
        } catch (err) {
          lastErr = err;
          if (!isDbConnectivityError(err) || attempt === maxAttempts) {
            throw err;
          }
          const waitMs = attempt === 1 ? 600 : 1400;
          this.logger.warn(
            `Transient DB connectivity error on ${params.model ?? 'query'}.${params.action} (attempt ${attempt}/${maxAttempts}), retrying in ${waitMs}ms...`,
          );
          await delay(waitMs);
          await this.$connect().catch(() => undefined);
        }
      }
      throw lastErr;
    });
  }

  async onModuleInit(): Promise<void> {
    if (process.env.SKIP_DB_CONNECT === 'true') return;
    // Start non-blocking warmup so HTTP server binds immediately even if DB is offline or Neon compute is waking up
    void this.$connect().catch((err) => {
      if (isDbConnectivityError(err)) {
        this.logger.warn(
          'Initial PostgreSQL connection failed (offline or Neon compute waking up); retrying on incoming requests.',
        );
      } else {
        this.logger.error(
          'Unexpected PostgreSQL warmup error',
          err instanceof Error ? err.stack : String(err),
        );
      }
    });
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }
}
