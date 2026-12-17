import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { UserRoleCode } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { executeBulkDelete } from '../common/utils/bulk-delete';

@Injectable()
export class StaffService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
  ) {}

  async listStaff(businessId: string) {
    const members = await this.prisma.businessMember.findMany({
      where: {
        businessId,
        role: { code: { not: 'OWNER' } },
      },
      include: {
        profile: {
          select: {
            id: true,
            fullName: true,
            mobile: true,
            email: true,
            isActive: true,
            lastLoginAt: true,
          },
        },
        role: { select: { id: true, code: true, name: true } },
        branch: { select: { id: true, code: true, name: true } },
        godown: { select: { id: true, code: true, name: true } },
      },
      orderBy: [{ isActive: 'desc' }, { createdAt: 'asc' }],
    });
    return members.map((m) => ({
      ...m,
      monthlySalary: Number(m.monthlySalary),
      overtimeHourlyRate: Number(m.overtimeHourlyRate),
    }));
  }

  async createStaff(
    businessId: string,
    actorMemberId: string,
    input: {
      fullName: string;
      mobile: string;
      email?: string;
      password: string;
      roleCode: UserRoleCode;
      branchId?: string;
      godownId?: string;
      employeeCode?: string;
      designation?: string;
      shiftStart?: string;
      shiftEnd?: string;
      weekOffDays?: string[];
      monthlySalary?: number;
      overtimeHourlyRate?: number;
      bankAccountNumber?: string;
      bankIfsc?: string;
      bankName?: string;
      upiId?: string;
      locationConsent?: boolean;
    },
  ) {
    const [business, activeMembers] = await Promise.all([
      this.prisma.business.findUnique({
        where: { id: businessId },
        select: { maxUsers: true, name: true },
      }),
      this.prisma.businessMember.count({
        where: { businessId, isActive: true },
      }),
    ]);
    if (!business) throw new NotFoundException('Business not found');
    if (activeMembers >= business.maxUsers) {
      throw new ForbiddenException(
        `User seat limit (${business.maxUsers} users) reached for your current D.G.Yard One plan. Upgrade your license to add more staff.`,
      );
    }

    const role = await this.prisma.role.findUnique({
      where: { businessId_code: { businessId, code: input.roleCode } },
    });
    if (!role) throw new BadRequestException('Invalid role for this business');

    const existingMobile = await this.prisma.profile.findUnique({
      where: { mobile: input.mobile.trim() },
    });
    if (existingMobile) {
      throw new ConflictException('Mobile number is already registered');
    }

    if (input.email) {
      const existingEmail = await this.prisma.profile.findUnique({
        where: { email: input.email.trim().toLowerCase() },
      });
      if (existingEmail) throw new ConflictException('Email is already registered');
    }

    const passwordHash = await bcrypt.hash(input.password, 12);

    const created = await this.prisma.$transaction(async (tx) => {
      const profile = await tx.profile.create({
        data: {
          fullName: input.fullName.trim(),
          mobile: input.mobile.trim(),
          email: input.email ? input.email.trim().toLowerCase() : null,
          passwordHash,
          isActive: true,
        },
      });

      const business = await tx.business.findUnique({
        where: { id: businessId },
        select: { workingHoursStart: true, workingHoursEnd: true },
      });

      const member = await tx.businessMember.create({
        data: {
          businessId,
          profileId: profile.id,
          roleId: role.id,
          branchId: input.branchId ?? null,
          godownId: input.godownId ?? null,
          employeeCode: input.employeeCode ?? null,
          designation: input.designation ?? null,
          shiftStart: input.shiftStart ?? business?.workingHoursStart ?? '09:00',
          shiftEnd: input.shiftEnd ?? business?.workingHoursEnd ?? '20:00',
          weekOffDays:
            input.weekOffDays && input.weekOffDays.length > 0 ? input.weekOffDays : ['SUNDAY'],
          monthlySalary: input.monthlySalary ?? 0,
          overtimeHourlyRate: input.overtimeHourlyRate ?? 0,
          bankAccountNumber: input.bankAccountNumber?.trim() || null,
          bankIfsc: input.bankIfsc?.trim().toUpperCase() || null,
          bankName: input.bankName?.trim() || null,
          upiId: input.upiId?.trim() || null,
          locationConsent: input.locationConsent ?? true,
          isActive: true,
        },
        include: {
          profile: {
            select: { id: true, fullName: true, mobile: true, email: true, isActive: true },
          },
          role: { select: { id: true, code: true, name: true } },
          branch: { select: { id: true, code: true, name: true } },
          godown: { select: { id: true, code: true, name: true } },
        },
      });

      return member;
    });

    await this.auditService.record({
      businessId,
      memberId: actorMemberId,
      action: 'STAFF_CREATED',
      entityType: 'BusinessMember',
      entityId: created.id,
      newValues: {
        fullName: created.profile.fullName,
        mobile: created.profile.mobile,
        roleCode: created.role.code,
      },
    });

    return created;
  }

  async updateStaff(
    businessId: string,
    actorMemberId: string,
    memberId: string,
    input: {
      fullName?: string;
      mobile?: string;
      email?: string | null;
      roleCode?: UserRoleCode;
      branchId?: string | null;
      godownId?: string | null;
      designation?: string | null;
      shiftStart?: string;
      shiftEnd?: string;
      weekOffDays?: string[];
      monthlySalary?: number;
      overtimeHourlyRate?: number;
      bankAccountNumber?: string | null;
      bankIfsc?: string | null;
      bankName?: string | null;
      upiId?: string | null;
      locationConsent?: boolean;
      isActive?: boolean;
      newPassword?: string;
    },
  ) {
    const member = await this.prisma.businessMember.findFirst({
      where: { id: memberId, businessId },
      include: { profile: true, role: true },
    });
    if (!member) throw new NotFoundException('Staff member not found');

    if (member.id === actorMemberId && input.isActive === false) {
      throw new BadRequestException('You cannot deactivate your own account');
    }

    const nextMobile = input.mobile?.trim();
    if (nextMobile && nextMobile !== member.profile.mobile) {
      const dupMob = await this.prisma.profile.findUnique({ where: { mobile: nextMobile } });
      if (dupMob && dupMob.id !== member.profileId) {
        throw new ConflictException('Mobile number is already registered');
      }
    }

    const nextEmail =
      input.email === undefined ? undefined : input.email?.trim().toLowerCase() || null;
    if (nextEmail && nextEmail !== member.profile.email) {
      const dupEmail = await this.prisma.profile.findUnique({ where: { email: nextEmail } });
      if (dupEmail && dupEmail.id !== member.profileId) {
        throw new ConflictException('Email is already registered');
      }
    }

    let roleId = member.roleId;
    if (input.roleCode) {
      const [business, activeMembers] = await Promise.all([
      this.prisma.business.findUnique({
        where: { id: businessId },
        select: { maxUsers: true, name: true },
      }),
      this.prisma.businessMember.count({
        where: { businessId, isActive: true },
      }),
    ]);
    if (!business) throw new NotFoundException('Business not found');
    if (activeMembers >= business.maxUsers) {
      throw new ForbiddenException(
        `User seat limit (${business.maxUsers} users) reached for your current D.G.Yard One plan. Upgrade your license to add more staff.`,
      );
    }

    const role = await this.prisma.role.findUnique({
        where: { businessId_code: { businessId, code: input.roleCode } },
      });
      if (!role) throw new BadRequestException('Invalid roleCode');
      roleId = role.id;
    }

    const passwordHash = input.newPassword
      ? await bcrypt.hash(input.newPassword, 12)
      : undefined;

    const updated = await this.prisma.$transaction(async (tx) => {
      if (
        input.fullName !== undefined ||
        nextMobile !== undefined ||
        nextEmail !== undefined ||
        passwordHash !== undefined
      ) {
        await tx.profile.update({
          where: { id: member.profileId },
          data: {
            fullName: input.fullName?.trim(),
            mobile: nextMobile,
            email: nextEmail,
            passwordHash,
          },
        });
      }

      if (input.isActive === false) {
        await tx.userSession.updateMany({
          where: { profileId: member.profileId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }

      return tx.businessMember.update({
        where: { id: member.id },
        data: {
          roleId,
          branchId: input.branchId === undefined ? undefined : input.branchId,
          godownId: input.godownId === undefined ? undefined : input.godownId,
          designation: input.designation,
          shiftStart: input.shiftStart,
          shiftEnd: input.shiftEnd,
          weekOffDays: input.weekOffDays,
          monthlySalary: input.monthlySalary,
          overtimeHourlyRate: input.overtimeHourlyRate,
          bankAccountNumber:
            input.bankAccountNumber === undefined
              ? undefined
              : input.bankAccountNumber?.trim() || null,
          bankIfsc:
            input.bankIfsc === undefined
              ? undefined
              : input.bankIfsc?.trim().toUpperCase() || null,
          bankName:
            input.bankName === undefined ? undefined : input.bankName?.trim() || null,
          upiId: input.upiId === undefined ? undefined : input.upiId?.trim() || null,
          locationConsent: input.locationConsent,
          isActive: input.isActive,
          deactivatedAt: input.isActive === false ? new Date() : input.isActive === true ? null : undefined,
        },
        include: {
          profile: {
            select: { id: true, fullName: true, mobile: true, email: true, isActive: true },
          },
          role: { select: { id: true, code: true, name: true } },
          branch: { select: { id: true, code: true, name: true } },
          godown: { select: { id: true, code: true, name: true } },
        },
      });
    });

    await this.auditService.record({
      businessId,
      memberId: actorMemberId,
      action: 'STAFF_UPDATED',
      entityType: 'BusinessMember',
      entityId: member.id,
      oldValues: {
        roleCode: member.role.code,
        isActive: member.isActive,
      },
      newValues: {
        roleCode: updated.role.code,
        isActive: updated.isActive,
        passwordChanged: Boolean(input.newPassword),
      },
    });

    return updated;
  }

  async deleteStaff(businessId: string, actorMemberId: string, memberId: string) {
    const member = await this.prisma.businessMember.findFirst({
      where: { id: memberId, businessId },
      include: { profile: true, role: true },
    });
    if (!member) throw new NotFoundException('Staff member not found');
    if (member.id === actorMemberId) {
      throw new BadRequestException('You cannot delete your own account');
    }
    if (member.role.code === 'OWNER') {
      throw new BadRequestException('Cannot delete Owner account');
    }

    const [
      bookedCnt,
      approvedCnt,
      payCnt,
      attCnt,
      locCnt,
      visitCnt,
      routeCnt,
      targetCnt,
      expCnt,
      delivCnt,
      dealerCnt,
    ] = await Promise.all([
      this.prisma.salesOrder.count({ where: { bookedById: memberId } }),
      this.prisma.salesOrder.count({ where: { approvedById: memberId } }),
      this.prisma.payment.count({ where: { collectedById: memberId } }),
      this.prisma.staffAttendance.count({ where: { memberId } }),
      this.prisma.staffLocationLog.count({ where: { memberId } }),
      this.prisma.dealerVisit.count({ where: { memberId } }),
      this.prisma.staffRoute.count({ where: { memberId } }),
      this.prisma.staffTarget.count({ where: { memberId } }),
      this.prisma.staffExpense.count({ where: { memberId } }),
      this.prisma.delivery.count({ where: { assignedStaffId: memberId } }),
      this.prisma.dealer.count({ where: { assignedSalespersonId: memberId } }),
    ]);

    if (
      bookedCnt +
        approvedCnt +
        payCnt +
        attCnt +
        locCnt +
        visitCnt +
        routeCnt +
        targetCnt +
        expCnt +
        delivCnt +
        dealerCnt >
      0
    ) {
      throw new ConflictException(
        `Cannot delete "${member.profile.fullName}": has attendance, orders, visits, expenses, payments, or assigned dealers. Deactivate instead.`,
      );
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.dealerAssignment.deleteMany({ where: { memberId } });
      await tx.notification.deleteMany({ where: { memberId } });
      await tx.auditLog.updateMany({ where: { memberId }, data: { memberId: null } });
      await tx.businessMember.delete({ where: { id: memberId } });

      const otherMemberships = await tx.businessMember.count({
        where: { profileId: member.profileId },
      });
      if (otherMemberships === 0) {
        await tx.userSession.deleteMany({ where: { profileId: member.profileId } });
        await tx.profile.delete({ where: { id: member.profileId } });
      }
    });

    await this.auditService.record({
      businessId,
      memberId: actorMemberId,
      action: 'STAFF_DELETED',
      entityType: 'BusinessMember',
      entityId: memberId,
      oldValues: {
        fullName: member.profile.fullName,
        mobile: member.profile.mobile,
        roleCode: member.role.code,
      },
    });

    return { deleted: true };
  }

  bulkDeleteStaff(businessId: string, actorMemberId: string, ids: string[]) {
    return executeBulkDelete(ids, (id) => this.deleteStaff(businessId, actorMemberId, id));
  }

  async listRolesWithPermissions(businessId: string) {
    const [roles, allPermissions] = await Promise.all([
      this.prisma.role.findMany({
        where: { businessId },
        include: {
          rolePermissions: { include: { permission: true } },
        },
        orderBy: { code: 'asc' },
      }),
      this.prisma.permission.findMany({ orderBy: [{ module: 'asc' }, { code: 'asc' }] }),
    ]);

    return {
      roles: roles.map((r) => ({
        id: r.id,
        code: r.code,
        name: r.name,
        description: r.description,
        permissions: r.rolePermissions.map((rp) => rp.permission.code),
      })),
      availablePermissions: allPermissions,
    };
  }

  async updateRolePermissions(
    businessId: string,
    actorMemberId: string,
    roleId: string,
    permissionCodes: string[],
  ) {
    const role = await this.prisma.role.findFirst({
      where: { id: roleId, businessId },
      include: { rolePermissions: { include: { permission: true } } },
    });
    if (!role) throw new NotFoundException('Role not found');
    if (role.code === 'OWNER') {
      throw new BadRequestException('Owner role retains full system permissions');
    }

    const perms = await this.prisma.permission.findMany({
      where: { code: { in: permissionCodes } },
    });

    await this.prisma.$transaction(async (tx) => {
      await tx.rolePermission.deleteMany({ where: { roleId: role.id } });
      if (perms.length > 0) {
        await tx.rolePermission.createMany({
          data: perms.map((p) => ({ roleId: role.id, permissionId: p.id })),
        });
      }
    });

    await this.auditService.record({
      businessId,
      memberId: actorMemberId,
      action: 'ROLE_PERMISSIONS_UPDATED',
      entityType: 'Role',
      entityId: role.id,
      oldValues: { permissions: role.rolePermissions.map((rp) => rp.permission.code) },
      newValues: { permissions: perms.map((p) => p.code) },
    });

    return { roleId: role.id, code: role.code, permissions: perms.map((p) => p.code) };
  }
}
