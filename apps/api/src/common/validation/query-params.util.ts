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
