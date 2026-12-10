import { SetMetadata } from '@nestjs/common';

export const ALLOW_EXPIRED_SUBSCRIPTION_KEY = 'allow_expired_subscription';
export const AllowExpiredSubscription = () => SetMetadata(ALLOW_EXPIRED_SUBSCRIPTION_KEY, true);
