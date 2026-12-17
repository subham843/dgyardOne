import crypto from 'node:crypto';
import * as bcrypt from 'bcryptjs';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  computeSubscriptionHealth,
  resolveDurationDays,
  type LicenseBillingCycle,
  type LicensePlanTier,
  type SignedLicensePayload,
} from '@dgyard/shared';
import { AuditService } from '../audit/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  generateEd25519KeyPair,
  generateHumanLicenseKey,
  signLicensePayload,
  verifySignedLicenseToken,
} from './license-crypto';
import { provisionWorkspaceInTransaction } from './workspace-provisioner';

const PLATFORM_KEYPAIR_ID = 'license_ed25519';

@Injectable()
export class LicensingService {
  private cachedKeys: { publicKeyPem: string; privateKeyPem: string } | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async getOrInitKeyPair(): Promise<{ publicKeyPem: string; privateKeyPem: string }> {
    const envPriv = process.env.LICENSE_PRIVATE_KEY_PEM?.replace(/\\n/g, '\n').trim();
    const envPub = process.env.LICENSE_PUBLIC_KEY_PEM?.replace(/\\n/g, '\n').trim();
    if (envPriv && envPub) {
      return { publicKeyPem: envPub, privateKeyPem: envPriv };
    }

    if (this.cachedKeys) return this.cachedKeys;

    const existing = await this.prisma.platformKeyPair.findUnique({
      where: { id: PLATFORM_KEYPAIR_ID },
    });
    if (existing) {
      this.cachedKeys = {
        publicKeyPem: existing.publicKeyPem,
        privateKeyPem: existing.privateKeyPem,
      };
      return this.cachedKeys;
    }

    const generated = generateEd25519KeyPair();
    try {
      const saved = await this.prisma.platformKeyPair.create({
        data: {
          id: PLATFORM_KEYPAIR_ID,
          publicKeyPem: generated.publicKeyPem,
          privateKeyPem: generated.privateKeyPem,
        },
      });
      this.cachedKeys = {
        publicKeyPem: saved.publicKeyPem,
        privateKeyPem: saved.privateKeyPem,
      };
      return this.cachedKeys;
    } catch {
      const retry = await this.prisma.platformKeyPair.findUniqueOrThrow({
        where: { id: PLATFORM_KEYPAIR_ID },
      });
      this.cachedKeys = {
        publicKeyPem: retry.publicKeyPem,
        privateKeyPem: retry.privateKeyPem,
      };
      return this.cachedKeys;
    }
  }

  async getPublicKeyPem(): Promise<string> {
    const { publicKeyPem } = await this.getOrInitKeyPair();
    return publicKeyPem;
  }

  async createSignedLicenseRecord(params: {
    businessId?: string | null;
    businessName: string;
    planTier: LicensePlanTier;
    billingCycle: LicenseBillingCycle;
    durationDays?: number | null;
    maxUsers: number;
    maxDevices: number;
    enabledModules?: string[];
    boundFingerprint?: string | null;
    notes?: string | null;
    createdByProfileId?: string | null;
    autoActivate?: boolean;
    boundEmail?: string | null;
    customerName?: string | null;
    customerMobile?: string | null;
    customerCompanyName?: string | null;
  }) {
    const { privateKeyPem } = await this.getOrInitKeyPair();
    const licenseId = crypto.randomUUID();
    const licenseKey = generateHumanLicenseKey();
    const durationDays = resolveDurationDays(params.billingCycle, params.durationDays);
    const now = new Date();
    const expiresAt =
      params.billingCycle === 'PERPETUAL'
        ? null
        : new Date(now.getTime() + durationDays * 24 * 60 * 60 * 1000);
    const enabledModules = params.enabledModules?.filter(Boolean) ?? [];

    const payload: SignedLicensePayload = {
      v: 1,
      licenseId,
      licenseKey,
      businessId: params.businessId || licenseId,
      businessName: params.businessName,
      planTier: params.planTier,
      billingCycle: params.billingCycle,
      durationDays,
      maxUsers: params.maxUsers,
      maxDevices: params.maxDevices,
      machineFingerprint: params.boundFingerprint?.trim() || null,
      ...(enabledModules.length > 0 ? { enabledModules } : {}),
      issuedAt: now.toISOString(),
      expiresAt: expiresAt ? expiresAt.toISOString() : null,
    };

    const signedToken = signLicensePayload(payload, privateKeyPem);

    return this.prisma.licenseKey.create({
      data: {
        id: licenseId,
        businessId: params.businessId || null,
        licenseKey,
        signedToken,
        planTier: params.planTier,
        billingCycle: params.billingCycle,
        durationDays,
        maxUsers: params.maxUsers,
        maxDevices: params.maxDevices,
        enabledModules,
        boundFingerprint: params.boundFingerprint?.trim() || null,
        status: params.autoActivate ? 'ACTIVE' : 'ISSUED',
        boundEmail: params.boundEmail?.trim().toLowerCase() || null,
        customerName: params.customerName?.trim() || null,
        customerMobile: params.customerMobile?.trim() || null,
        customerCompanyName: params.customerCompanyName?.trim() || null,
        activatedAt: params.autoActivate ? now : null,
        expiresAt,
        notes: params.notes?.trim() || null,
        createdByProfileId: params.createdByProfileId ?? null,
      },
    });
  }

  async getBusinessLicenseStatus(businessId: string) {
    const business = await this.prisma.business.findUnique({
      where: { id: businessId },
      select: {
        id: true,
        name: true,
        planTier: true,
        billingCycle: true,
        subscriptionStatus: true,
        subscriptionStartsAt: true,
        subscriptionExpiresAt: true,
        maxUsers: true,
        maxDevices: true,
        enabledModules: true,
        cloudBackupEnabled: true,
      },
    });
    if (!business) throw new NotFoundException('Business not found');

    const [activeUsersCount, activeLicenses, devices, publicKeyPem] = await Promise.all([
      this.prisma.businessMember.count({
        where: { businessId, isActive: true, role: { code: { not: 'OWNER' } } },
      }),
      this.prisma.licenseKey.findMany({
        where: { businessId, status: { in: ['ACTIVE', 'ISSUED'] } },
        orderBy: { createdAt: 'desc' },
        take: 5,
      }),
      this.prisma.licenseDeviceActivation.findMany({
        where: { businessId, isActive: true },
        orderBy: { lastVerifiedAt: 'desc' },
      }),
      this.getPublicKeyPem(),
    ]);

    const subscription = computeSubscriptionHealth({
      planTier: business.planTier,
      billingCycle: business.billingCycle,
      status: business.subscriptionStatus,
      expiresAt: business.subscriptionExpiresAt,
      enabledModules: business.enabledModules,
    });

    const latestActive = activeLicenses.find((l) => l.status === 'ACTIVE') ?? activeLicenses[0] ?? null;

    return {
      businessId: business.id,
      businessName: business.name,
      subscription,
      limits: {
        maxUsers: business.maxUsers,
        activeUsers: activeUsersCount,
        maxDevices: business.maxDevices,
        activeDevices: devices.length,
        cloudBackupEnabled: business.cloudBackupEnabled,
        enabledModules: business.enabledModules,
      },
      activeLicense: latestActive
        ? {
            id: latestActive.id,
            licenseKey: latestActive.licenseKey,
            signedToken: latestActive.signedToken,
            planTier: latestActive.planTier,
            billingCycle: latestActive.billingCycle,
            status: latestActive.status,
            activatedAt: latestActive.activatedAt,
            expiresAt: latestActive.expiresAt,
            boundFingerprint: latestActive.boundFingerprint,
            enabledModules: latestActive.enabledModules,
          }
        : null,
      devices,
      publicKeyPem,
      serverUtc: new Date().toISOString(),
    };
  }

  async activateForCustomer(params: {
    licenseKey: string;
    email: string;
    fullName: string;
    mobile: string;
    password: string;
    companyName: string;
    machineFingerprint?: string | null;
    deviceName?: string | null;
    platform?: string | null;
  }) {
    const email = params.email.trim().toLowerCase();
    const mobile = params.mobile.trim();
    const lookupKey = params.licenseKey.trim().toUpperCase();
    if (!email || !mobile || !params.fullName.trim() || !params.companyName.trim()) {
      throw new BadRequestException('Customer name, company name, email and mobile are required');
    }

    const license = await this.prisma.licenseKey.findUnique({
      where: { licenseKey: lookupKey },
      include: {
        business: true,
        deviceActivations: { where: { isActive: true } },
      },
    });
    if (!license) throw new NotFoundException('Invalid license key');
    if (license.status === 'REVOKED') {
      throw new ForbiddenException('This license key has been revoked');
    }
    if (!license.boundEmail) {
      throw new BadRequestException('This license key is not enabled for customer self-registration');
    }
    if (license.boundEmail !== email) {
      throw new ForbiddenException('This license key belongs to a different email address');
    }
    if (license.activatedAt) {
      throw new ConflictException('This license key has already been activated');
    }

    const fingerprint = params.machineFingerprint?.trim() || null;
    if (license.boundFingerprint && fingerprint && license.boundFingerprint !== fingerprint) {
      throw new ForbiddenException('This license key is hardware-locked to a different computer');
    }
    if (license.boundFingerprint && !fingerprint) {
      throw new ForbiddenException('This hardware-locked license requires the D.G.Yard One Desktop app');
    }

    const now = new Date();
    const expiresAt =
      license.billingCycle === 'PERPETUAL'
        ? null
        : new Date(now.getTime() + license.durationDays * 24 * 60 * 60 * 1000);
    const { privateKeyPem } = await this.getOrInitKeyPair();

    // Case 1: Unbound fresh customer key (no workspace created yet)
    if (!license.businessId) {
      const [existingMobile, existingEmail] = await Promise.all([
        this.prisma.profile.findUnique({ where: { mobile } }),
        this.prisma.profile.findUnique({ where: { email } }),
      ]);

      // If user already owns a workspace under this email, activate key onto their existing workspace
      if (existingEmail) {
        const ownerMembership = await this.prisma.businessMember.findFirst({
          where: { profileId: existingEmail.id, isActive: true, role: { code: 'OWNER' } },
          include: { business: true },
        });
        if (!ownerMembership) {
          throw new ConflictException('This email is already registered without an owner workspace.');
        }

        const payload: SignedLicensePayload = {
          v: 1,
          licenseId: license.id,
          licenseKey: license.licenseKey,
          businessId: ownerMembership.businessId,
          businessName: ownerMembership.business.name,
          planTier: license.planTier,
          billingCycle: license.billingCycle,
          durationDays: license.durationDays,
          maxUsers: license.maxUsers,
          maxDevices: license.maxDevices,
          machineFingerprint: license.boundFingerprint ?? fingerprint,
          ...(license.enabledModules.length > 0 ? { enabledModules: license.enabledModules } : {}),
          issuedAt: now.toISOString(),
          expiresAt: expiresAt ? expiresAt.toISOString() : null,
        };
        const signedToken = signLicensePayload(payload, privateKeyPem);

        await this.prisma.$transaction(async (tx) => {
          await tx.business.update({
            where: { id: ownerMembership.businessId },
            data: {
              planTier: license.planTier,
              billingCycle: license.billingCycle,
              subscriptionStatus: 'ACTIVE',
              subscriptionStartsAt: now,
              subscriptionExpiresAt: expiresAt,
              maxUsers: license.maxUsers,
              maxDevices: license.maxDevices,
              enabledModules: license.enabledModules,
              cloudBackupEnabled: license.planTier !== 'OFFLINE',
            },
          });
          await tx.licenseKey.update({
            where: { id: license.id },
            data: {
              businessId: ownerMembership.businessId,
              boundProfileId: existingEmail.id,
              status: 'ACTIVE',
              activatedAt: now,
              expiresAt,
              signedToken,
            },
          });
          if (fingerprint) {
            await tx.licenseDeviceActivation.upsert({
              where: {
                licenseKeyId_machineFingerprint: {
                  licenseKeyId: license.id,
                  machineFingerprint: fingerprint,
                },
              },
              update: { isActive: true, lastVerifiedAt: now },
              create: {
                licenseKeyId: license.id,
                businessId: ownerMembership.businessId,
                machineFingerprint: fingerprint,
                deviceName: params.deviceName?.trim() || 'Customer Device',
                platform: params.platform?.trim() || 'web',
              },
            });
          }
        });

        return {
          activated: true,
          businessId: ownerMembership.businessId,
          businessName: ownerMembership.business.name,
          email,
          mobile: existingEmail.mobile,
        };
      }

      if (existingMobile) {
        throw new ConflictException('This mobile number is already registered');
      }

      const passwordHash = await bcrypt.hash(params.password, 12);
      const created = await this.prisma.$transaction(async (tx) => {
        const ws = await provisionWorkspaceInTransaction(tx, {
          businessName: params.companyName.trim(),
          ownerName: params.fullName.trim(),
          ownerMobile: mobile,
          ownerEmail: email,
          passwordHash,
          planTier: license.planTier,
          billingCycle: license.billingCycle,
          subscriptionStatus: 'ACTIVE',
          subscriptionStartsAt: now,
          subscriptionExpiresAt: expiresAt,
          maxUsers: license.maxUsers,
          maxDevices: license.maxDevices,
          enabledModules: license.enabledModules,
        });

        const payload: SignedLicensePayload = {
          v: 1,
          licenseId: license.id,
          licenseKey: license.licenseKey,
          businessId: ws.business.id,
          businessName: ws.business.name,
          planTier: license.planTier,
          billingCycle: license.billingCycle,
          durationDays: license.durationDays,
          maxUsers: license.maxUsers,
          maxDevices: license.maxDevices,
          machineFingerprint: license.boundFingerprint ?? fingerprint,
          ...(license.enabledModules.length > 0 ? { enabledModules: license.enabledModules } : {}),
          issuedAt: now.toISOString(),
          expiresAt: expiresAt ? expiresAt.toISOString() : null,
        };
        const signedToken = signLicensePayload(payload, privateKeyPem);

        await tx.licenseKey.update({
          where: { id: license.id },
          data: {
            businessId: ws.business.id,
            boundProfileId: ws.profile.id,
            status: 'ACTIVE',
            activatedAt: now,
            expiresAt,
            signedToken,
          },
        });

        if (fingerprint) {
          await tx.licenseDeviceActivation.create({
            data: {
              licenseKeyId: license.id,
              businessId: ws.business.id,
              machineFingerprint: fingerprint,
              deviceName: params.deviceName?.trim() || 'Customer Device',
              platform: params.platform?.trim() || 'web',
            },
          });
        }
        return ws;
      });

      return {
        activated: true,
        businessId: created.business.id,
        businessName: created.business.name,
        email,
        mobile,
      };
    }

    // Case 2: License already belongs to an existing workspace (renewal / legacy placeholder)
    const ownerMembership = await this.prisma.businessMember.findFirst({
      where: { businessId: license.businessId, role: { code: 'OWNER' }, isActive: true },
      include: { profile: true, business: true },
    });
    if (!ownerMembership) {
      throw new NotFoundException('License activation workspace is missing');
    }

    const isPlaceholderMobile = ownerMembership.profile.mobile.startsWith('P') && ownerMembership.profile.mobile.length >= 16;
    if (isPlaceholderMobile) {
      const existingMobile = await this.prisma.profile.findFirst({
        where: { mobile, id: { not: ownerMembership.profileId } },
      });
      if (existingMobile) throw new ConflictException('This mobile number is already registered');
    }
    const existingEmail = await this.prisma.profile.findFirst({
      where: { email, id: { not: ownerMembership.profileId } },
    });
    if (existingEmail) throw new ConflictException('This email address is already registered');

    const passwordHash = await bcrypt.hash(params.password, 12);
    const targetBusinessName = isPlaceholderMobile
      ? params.companyName.trim()
      : ownerMembership.business.name;
    const payload: SignedLicensePayload = {
      v: 1,
      licenseId: license.id,
      licenseKey: license.licenseKey,
      businessId: license.businessId,
      businessName: targetBusinessName,
      planTier: license.planTier,
      billingCycle: license.billingCycle,
      durationDays: license.durationDays,
      maxUsers: license.maxUsers,
      maxDevices: license.maxDevices,
      machineFingerprint: license.boundFingerprint ?? fingerprint,
      ...(license.enabledModules.length > 0 ? { enabledModules: license.enabledModules } : {}),
      issuedAt: now.toISOString(),
      expiresAt: expiresAt ? expiresAt.toISOString() : null,
    };
    const signedToken = signLicensePayload(payload, privateKeyPem);

    await this.prisma.$transaction(async (tx) => {
      if (isPlaceholderMobile) {
        await tx.profile.update({
          where: { id: ownerMembership.profileId },
          data: {
            fullName: params.fullName.trim(),
            mobile,
            email,
            passwordHash,
            isActive: true,
          },
        });
      }
      await tx.business.update({
        where: { id: license.businessId! },
        data: {
          name: targetBusinessName,
          legalName: targetBusinessName,
          ...(isPlaceholderMobile ? { phone: mobile, email } : {}),
          planTier: license.planTier,
          billingCycle: license.billingCycle,
          subscriptionStatus: 'ACTIVE',
          subscriptionStartsAt: now,
          subscriptionExpiresAt: expiresAt,
          maxUsers: license.maxUsers,
          maxDevices: license.maxDevices,
          enabledModules: license.enabledModules,
          cloudBackupEnabled: license.planTier !== 'OFFLINE',
        },
      });
      await tx.licenseKey.update({
        where: { id: license.id },
        data: {
          boundProfileId: ownerMembership.profileId,
          status: 'ACTIVE',
          activatedAt: now,
          expiresAt,
          signedToken,
        },
      });
      if (fingerprint) {
        await tx.licenseDeviceActivation.upsert({
          where: {
            licenseKeyId_machineFingerprint: {
              licenseKeyId: license.id,
              machineFingerprint: fingerprint,
            },
          },
          update: { isActive: true, lastVerifiedAt: now },
          create: {
            licenseKeyId: license.id,
            businessId: license.businessId!,
            machineFingerprint: fingerprint,
            deviceName: params.deviceName?.trim() || 'Customer Device',
            platform: params.platform?.trim() || 'web',
          },
        });
      }
    });

    return {
      activated: true,
      businessId: license.businessId,
      businessName: targetBusinessName,
      email,
      mobile: isPlaceholderMobile ? mobile : ownerMembership.profile.mobile,
    };
  }

  async activateLicense(params: {
    businessId: string;
    memberId: string;
    licenseInput: string;
    machineFingerprint?: string | null;
    deviceName?: string | null;
    platform?: string | null;
  }) {
    const rawInput = params.licenseInput.trim();
    if (!rawInput) {
      throw new BadRequestException('Enter a license key or signed license token');
    }

    const { publicKeyPem, privateKeyPem } = await this.getOrInitKeyPair();
    let lookupKey = rawInput.toUpperCase();

    if (rawInput.startsWith('CTK1.')) {
      const verified = verifySignedLicenseToken(rawInput, publicKeyPem);
      if (!verified.valid) {
        throw new BadRequestException(verified.reason);
      }
      if (verified.payload.businessId !== params.businessId) {
        throw new ForbiddenException('This license token belongs to a different company');
      }
      lookupKey = verified.payload.licenseKey;
    }

    const license = await this.prisma.licenseKey.findUnique({
      where: { licenseKey: lookupKey },
      include: {
        business: true,
        deviceActivations: { where: { isActive: true } },
      },
    });

    if (!license || license.businessId !== params.businessId) {
      throw new NotFoundException('Invalid license key for this company');
    }
    if (license.status === 'REVOKED') {
      throw new ForbiddenException('This license key has been revoked by D.G.Yard');
    }

    const now = new Date();
    let finalExpiresAt = license.expiresAt;
    if (!license.activatedAt && license.billingCycle !== 'PERPETUAL') {
      finalExpiresAt = new Date(now.getTime() + license.durationDays * 24 * 60 * 60 * 1000);
    }
    if (finalExpiresAt && finalExpiresAt.getTime() <= now.getTime()) {
      throw new ForbiddenException('This license key has expired. Contact D.G.Yard for renewal.');
    }

    const cleanFingerprint = params.machineFingerprint?.trim() || null;
    if (license.boundFingerprint && cleanFingerprint && license.boundFingerprint !== cleanFingerprint) {
      throw new ForbiddenException(
        'This license key is hardware-locked to a different computer.',
      );
    }
    if (license.boundFingerprint && !cleanFingerprint) {
      throw new ForbiddenException(
        'This hardware-locked license must be activated from the D.G.Yard One Desktop app.',
      );
    }

    if (cleanFingerprint) {
      const otherDevices = license.deviceActivations.filter(
        (d) => d.machineFingerprint !== cleanFingerprint,
      );
      if (otherDevices.length >= license.maxDevices) {
        throw new ForbiddenException(
          `Maximum device limit (${license.maxDevices}) reached for this license. Surrender an old PC from your License Portal to activate here.`,
        );
      }
    }

    const signedPayload: SignedLicensePayload = {
      v: 1,
      licenseId: license.id,
      licenseKey: license.licenseKey,
      businessId: license.businessId!,
      businessName: license.business?.name || license.customerCompanyName || 'D.G.Yard One',
      planTier: license.planTier,
      billingCycle: license.billingCycle,
      durationDays: license.durationDays,
      maxUsers: license.maxUsers,
      maxDevices: license.maxDevices,
      machineFingerprint: license.boundFingerprint ?? cleanFingerprint,
      ...(license.enabledModules.length > 0 ? { enabledModules: license.enabledModules } : {}),
      issuedAt: (license.activatedAt ?? now).toISOString(),
      expiresAt: finalExpiresAt ? finalExpiresAt.toISOString() : null,
    };
    const refreshedToken = signLicensePayload(signedPayload, privateKeyPem);

    await this.prisma.$transaction(async (tx) => {
      await tx.licenseKey.update({
        where: { id: license.id },
        data: {
          status: 'ACTIVE',
          activatedAt: license.activatedAt ?? now,
          expiresAt: finalExpiresAt,
          signedToken: refreshedToken,
        },
      });

      if (cleanFingerprint) {
        await tx.licenseDeviceActivation.upsert({
          where: {
            licenseKeyId_machineFingerprint: {
              licenseKeyId: license.id,
              machineFingerprint: cleanFingerprint,
            },
          },
          update: {
            isActive: true,
            deviceName: params.deviceName?.trim() || undefined,
            platform: params.platform?.trim() || undefined,
            lastVerifiedAt: now,
          },
          create: {
            licenseKeyId: license.id,
            businessId: license.businessId!,
            machineFingerprint: cleanFingerprint,
            deviceName: params.deviceName?.trim() || 'Desktop Workstation',
            platform: params.platform?.trim() || 'desktop',
          },
        });
      }

      await tx.business.update({
        where: { id: license.businessId! },
        data: {
          planTier: license.planTier,
          billingCycle: license.billingCycle,
          subscriptionStatus: 'ACTIVE',
          subscriptionStartsAt: license.activatedAt ?? now,
          subscriptionExpiresAt: finalExpiresAt,
          maxUsers: license.maxUsers,
          maxDevices: license.maxDevices,
          enabledModules: license.enabledModules,
          cloudBackupEnabled: license.planTier !== 'OFFLINE',
        },
      });
    });

    await this.auditService.record({
      businessId: params.businessId,
      memberId: params.memberId,
      action: 'LICENSE_ACTIVATED',
      entityType: 'LicenseKey',
      entityId: license.id,
      newValues: {
        licenseKey: license.licenseKey,
        planTier: license.planTier,
        billingCycle: license.billingCycle,
        expiresAt: finalExpiresAt,
      },
    });

    return this.getBusinessLicenseStatus(params.businessId);
  }

  async heartbeat(params: {
    businessId: string;
    machineFingerprint?: string | null;
    deviceName?: string | null;
    platform?: string | null;
  }) {
    if (params.machineFingerprint?.trim()) {
      await this.prisma.licenseDeviceActivation.updateMany({
        where: {
          businessId: params.businessId,
          machineFingerprint: params.machineFingerprint.trim(),
          isActive: true,
        },
        data: {
          lastVerifiedAt: new Date(),
          ...(params.deviceName?.trim() ? { deviceName: params.deviceName.trim() } : {}),
          ...(params.platform?.trim() ? { platform: params.platform.trim() } : {}),
        },
      });
    }
    return this.getBusinessLicenseStatus(params.businessId);
  }

  async deactivateDevice(businessId: string, deviceId: string) {
    const device = await this.prisma.licenseDeviceActivation.findFirst({
      where: { id: deviceId, businessId, isActive: true },
      include: { licenseKey: true },
    });
    if (!device) throw new NotFoundException('Active device activation not found');

    await this.prisma.$transaction(async (tx) => {
      await tx.licenseDeviceActivation.update({
        where: { id: device.id },
        data: { isActive: false },
      });
      if (device.licenseKey.boundFingerprint === device.machineFingerprint) {
        await tx.licenseKey.update({
          where: { id: device.licenseKeyId },
          data: { boundFingerprint: null },
        });
      }
    });

    return { unbound: true, machineFingerprint: device.machineFingerprint };
  }

  async listCustomerOrders(businessId: string) {
    const [business, keys] = await Promise.all([
      this.prisma.business.findUnique({ where: { id: businessId }, select: { email: true } }),
      this.prisma.licenseKey.findMany({ where: { businessId }, select: { id: true } }),
    ]);
    const keyIds = keys.map((k) => k.id);
    const orFilters: Array<Record<string, unknown>> = [];
    if (keyIds.length > 0) orFilters.push({ licenseKeyId: { in: keyIds } });
    if (business?.email) orFilters.push({ customerEmail: business.email.toLowerCase() });
    if (orFilters.length === 0) return [];

    return this.prisma.storefrontOrder.findMany({
      where: { OR: orFilters },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  }
}
