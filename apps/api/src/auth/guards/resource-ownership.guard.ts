import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RESOURCE_TYPE_KEY } from '../decorators/auth.decorators';
import { PrismaService } from '../../storage/prisma.service';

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
    const resourceType = this.reflector.getAllAndOverride<string>(RESOURCE_TYPE_KEY, [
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

    let isOwner = false;

    if (resourceType === 'document') {
      const doc = await this.prisma.userDocument.findUnique({
        where: { id: resourceId },
        select: { userId: true },
      });
      if (!doc) {
        throw new NotFoundException(`Document with ID "${resourceId}" not found`);
      }
      isOwner = doc.userId === user.id;
    } else if (resourceType === 'experience') {
      const exp = await this.prisma.userExperience.findUnique({
        where: { id: resourceId },
        select: { userId: true },
      });
      if (!exp) {
        throw new NotFoundException(`Experience with ID "${resourceId}" not found`);
      }
      isOwner = exp.userId === user.id;
    } else if (resourceType === 'preference') {
      const pref = await this.prisma.searchPreferences.findUnique({
        where: { id: resourceId },
        select: { userId: true },
      });
      if (!pref) {
        throw new NotFoundException(`Preference with ID "${resourceId}" not found`);
      }
      isOwner = pref.userId === user.id;
    } else if (resourceType === 'outreach_target') {
      const target = await this.prisma.outreachTarget.findUnique({
        where: { id: resourceId },
        select: { userId: true },
      });
      if (!target) {
        throw new NotFoundException(`Outreach target with ID "${resourceId}" not found`);
      }
      isOwner = target.userId === user.id;
    }

    if (!isOwner) {
      throw new ForbiddenException(
        'Access denied: You do not have permission to access or modify this resource',
      );
    }

    return true;
  }
}
