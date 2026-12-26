import { BadRequestException } from '@nestjs/common';

export function parseBoundedIntParam(
  raw: string | undefined,
  options: { name: string; defaultValue: number; min: number; max: number },
): number {
  if (raw === undefined || raw.trim() === '') {
    return options.defaultValue;
  }
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < options.min) {
    throw new BadRequestException(`${options.name} must be an integer >= ${options.min}`);
  }
  return Math.min(parsed, options.max);
}

export function parseBoundedFloatParam(
  raw: string | undefined,
  options: { name: string; min: number; max: number },
): number | undefined {
  if (raw === undefined || raw.trim() === '') {
    return undefined;
  }
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < options.min || parsed > options.max) {
    throw new BadRequestException(
      `${options.name} must be a number between ${options.min} and ${options.max}`,
    );
  }
  return parsed;
}

export function parseEnumParam<T extends string>(
  raw: string | undefined,
  options: { name: string; allowed: readonly T[] },
): T | undefined {
  if (raw === undefined || raw.trim() === '') {
    return undefined;
  }
  const normalized = raw.trim().toLowerCase();
  if (!options.allowed.includes(normalized as T)) {
    throw new BadRequestException(`${options.name} must be one of: ${options.allowed.join(', ')}`);
  }
  return normalized as T;
}

export function parseEnumListParam<T extends string>(
  raw: string | string[] | undefined,
  options: { name: string; allowed: readonly T[] },
): T[] | undefined {
  if (raw === undefined) {
    return undefined;
  }
  const entries = (Array.isArray(raw) ? raw : [raw])
    .flatMap((part) => part.split(','))
    .map((part) => part.trim().toLowerCase())
    .filter(Boolean);
  if (entries.length === 0) {
    return undefined;
  }
  const allowedSet = new Set<string>(options.allowed);
  const unique: T[] = [];
  for (const entry of entries) {
    if (!allowedSet.has(entry)) {
      throw new BadRequestException(
        `${options.name} contains invalid value "${entry}". Allowed: ${options.allowed.join(', ')}`,
      );
    }
    if (!unique.includes(entry as T)) {
      unique.push(entry as T);
    }
  }
  return unique;
}

export function parseBooleanParam(raw: string | undefined, name: string): boolean {
  if (raw === undefined || raw.trim() === '') {
    return false;
  }
  const normalized = raw.trim().toLowerCase();
  if (normalized === 'true' || normalized === '1') return true;
  if (normalized === 'false' || normalized === '0') return false;
  throw new BadRequestException(`${name} must be true or false`);
}
