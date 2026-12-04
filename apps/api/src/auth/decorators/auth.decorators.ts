import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';
/**
 * Decorator to mark routes as publicly accessible, bypassing global JwtAuthGuard.
 */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

export const ROLES_KEY = 'roles';
/**
 * Decorator to define roles permitted to access a handler.
 */
export const Roles = (...roles: string[]) => SetMetadata(ROLES_KEY, roles);

export const RESOURCE_TYPE_KEY = 'resourceType';
/**
 * Decorator to specify resource type for ownership verification.
 */
export const RequireResourceOwnership = (
  resourceType: 'document' | 'experience' | 'preference' | 'outreach_target',
) => SetMetadata(RESOURCE_TYPE_KEY, resourceType);
