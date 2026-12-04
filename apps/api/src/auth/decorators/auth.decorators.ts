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

export const REQUIRE_STRICT_JWT_KEY = 'requireStrictJwt';
/**
 * Decorator to enforce strict Bearer JWT authentication and disallow
 * x-extension-key fallback authentication (required on autofill PII routes).
 */
export const RequireStrictJwt = () => SetMetadata(REQUIRE_STRICT_JWT_KEY, true);

export const RESOURCE_TYPE_KEY = 'resourceType';
export type OwnedResourceType =
  | 'document'
  | 'experience'
  | 'preference'
  | 'education'
  | 'certification'
  | 'language'
  | 'applicationAnswer'
  | 'outreach_target';
/**
 * Decorator to specify resource type for ownership verification.
 */
export const RequireResourceOwnership = (resourceType: OwnedResourceType) =>
  SetMetadata(RESOURCE_TYPE_KEY, resourceType);
