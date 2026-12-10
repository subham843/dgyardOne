import { ExecutionContext, ForbiddenException, Inject, Injectable, Optional } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuthGuard } from '@nestjs/passport';
import { ALLOW_EXPIRED_SUBSCRIPTION_KEY } from '../decorators/allow-expired-subscription.decorator';
import type { AuthenticatedUser } from '../decorators/current-user.decorator';

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  constructor(@Optional() @Inject(Reflector) private readonly reflector?: Reflector) {
    super();
  }

  override async canActivate(context: ExecutionContext): Promise<boolean> {
    const allowed = (await super.canActivate(context)) as boolean;
    if (!allowed) return false;

    const reflector = this.reflector ?? new Reflector();
    const bypass = reflector.getAllAndOverride<boolean>(ALLOW_EXPIRED_SUBSCRIPTION_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (bypass) return true;

    const request = context.switchToHttp().getRequest<{ user?: AuthenticatedUser }>();
    const user = request.user;
    if (user?.isPlatformAdmin) return true;

    if (user?.subscription?.isBlocked) {
      throw new ForbiddenException({
        statusCode: 403,
        code:
          user.subscription.status === 'SUSPENDED'
            ? 'SUBSCRIPTION_SUSPENDED'
            : 'SUBSCRIPTION_EXPIRED',
        message:
          user.subscription.status === 'SUSPENDED'
            ? 'Company license has been suspended by D.G.Yard support.'
            : 'Your CosmoTrack ERP license has expired. Activate a valid license key to continue.',
        subscription: user.subscription,
      });
    }

    return true;
  }
}
