import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { OwnedResourceType, RESOURCE_TYPE_KEY } from '../decorators/auth.decorators';
import { PrismaService } from '../../storage/prisma.service';

interface OwnedRecord {
  userId: string | null;
}

/**
 * ResourceOwnershipGuard protects against Broken Object Level Authorization (BOLA/IDOR).
 * Ensures that the authenticated user actually owns the target entity before mutation or access.
 */
@Injectable()
export class ResourceOwnershipGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const resourceType = this.reflector.getAllAndOverride<OwnedResourceType>(RESOURCE_TYPE_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!resourceType) {
      return true;
    }

    const request = context.switchToHttp().getRequest();
    const user = request.user;
    const resourceId = request.params.id;

    if (!user || !user.id) {
      throw new ForbiddenException('User context missing');
    }

    // Admins bypass ownership checks
    if (user.role === 'admin') {
      return true;
    }

    if (!resourceId) {
      return true;
    }

    const lookupTable: Record<
      OwnedResourceType,
      { label: string; find: () => Promise<OwnedRecord | null> }
    > = {
      document: {
        label: 'Document',
        find: () =>
          this.prisma.userDocument.findUnique({
            where: { id: resourceId },
            select: { userId: true },
          }),
      },
      experience: {
        label: 'Experience',
        find: () =>
          this.prisma.userExperience.findUnique({
            where: { id: resourceId },
            select: { userId: true },
          }),
      },
      preference: {
        label: 'Preference',
        find: () =>
          this.prisma.searchPreferences.findUnique({
            where: { id: resourceId },
            select: { userId: true },
          }),
      },
      education: {
        label: 'Education',
        find: () =>
          this.prisma.candidateEducation.findUnique({
            where: { id: resourceId },
            select: { userId: true },
          }),
      },
      certification: {
        label: 'Certification',
        find: () =>
          this.prisma.candidateCertification.findUnique({
            where: { id: resourceId },
            select: { userId: true },
          }),
      },
      language: {
        label: 'Language',
        find: () =>
          this.prisma.candidateLanguage.findUnique({
            where: { id: resourceId },
            select: { userId: true },
          }),
      },
      applicationAnswer: {
        label: 'ApplicationAnswer',
        find: () =>
          this.prisma.applicationAnswer.findUnique({
            where: { id: resourceId },
            select: { userId: true },
          }),
      },
      outreach_target: {
        label: 'Outreach target',
        find: () =>
          this.prisma.outreachTarget.findUnique({
            where: { id: resourceId },
            select: { userId: true },
          }),
      },
    };

    const entry = lookupTable[resourceType];
    if (!entry) {
      throw new ForbiddenException('Unsupported resource ownership check');
    }

    const record = await entry.find();
    if (!record) {
      throw new NotFoundException(`${entry.label} with ID "${resourceId}" not found`);
    }

    if (record.userId !== user.id) {
      throw new ForbiddenException(
        'Access denied: You do not have permission to access or modify this resource',
      );
    }

    return true;
  }
}
