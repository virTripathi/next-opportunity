import * as crypto from 'node:crypto';
import { ForbiddenException } from '@nestjs/common';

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
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}
