import { ForbiddenException } from '@nestjs/common';
import { EncryptionUtil } from '../common/crypto/encryption';

/**
 * Ensures private user-ingested jobs cannot be read or mutated by other users.
 */
export function assertJobAccessible(
  job: { ownerUserId?: string | null } | null,
  userId: string,
): void {
  if (job?.ownerUserId && job.ownerUserId !== userId) {
    throw new ForbiddenException('Access denied: job belongs to another user');
  }
}

/**
 * Constant-time SHA-256 secret comparison helper for header/token checks.
 */
export function timingSafeTokenEqual(a: string, b: string): boolean {
  return EncryptionUtil.timingSafeEqual(a, b);
}
