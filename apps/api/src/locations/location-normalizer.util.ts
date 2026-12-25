import { inflateRawSync } from 'node:zlib';
import type { RegisterCoverage } from '@runglane/shared-types';
import { COUNTRY_SPONSOR_COVERAGE } from './locations.constants';

export function normalizeLocationToken(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s'-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildSearchTerms(parts: Array<string | null | undefined>): string {
  const unique = new Set<string>();
  for (const part of parts) {
    if (!part) continue;
    const normalized = normalizeLocationToken(part);
    if (normalized) {
      unique.add(normalized);
    }
  }
  return Array.from(unique).join(' | ');
}

export function formatLocationLabel(
  cityName?: string | null,
  stateName?: string | null,
  countryName?: string | null,
): string {
  return [cityName, stateName, countryName].filter((v) => Boolean(v && v.trim())).join(', ');
}

export function getRegisterCoverageForCountry(iso2: string | null | undefined): RegisterCoverage {
  if (!iso2) return 'unknown';
  return COUNTRY_SPONSOR_COVERAGE[iso2.toUpperCase()] ?? 'no_public_register';
}

/**
 * Extracts the first matching text entry from a standard PKZIP archive buffer using Node's native zlib.
 * Supports STORE (0) and DEFLATE (8) entries.
 */
export function extractZipTextEntry(zipBuffer: Buffer, targetSuffix = '.txt'): string {
  // Locate End of Central Directory record (PK\x05\x06)
  let eocdOffset = -1;
  const minOffset = Math.max(0, zipBuffer.length - 65557);
  for (let i = zipBuffer.length - 22; i >= minOffset; i--) {
    if (zipBuffer.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Invalid ZIP archive: End of Central Directory signature not found');
  }

  const totalEntries = zipBuffer.readUInt16LE(eocdOffset + 10);
  let cursor = zipBuffer.readUInt32LE(eocdOffset + 16);

  for (let entryIdx = 0; entryIdx < totalEntries; entryIdx++) {
    if (zipBuffer.readUInt32LE(cursor) !== 0x02014b50) {
      throw new Error('Invalid ZIP archive: Central Directory signature mismatch');
    }

    const compressionMethod = zipBuffer.readUInt16LE(cursor + 10);
    const compressedSize = zipBuffer.readUInt32LE(cursor + 20);
    const fileNameLen = zipBuffer.readUInt16LE(cursor + 28);
    const extraLen = zipBuffer.readUInt16LE(cursor + 30);
    const commentLen = zipBuffer.readUInt16LE(cursor + 32);
    const localHeaderOffset = zipBuffer.readUInt32LE(cursor + 42);
    const fileName = zipBuffer.subarray(cursor + 46, cursor + 46 + fileNameLen).toString('utf8');

    cursor += 46 + fileNameLen + extraLen + commentLen;

    if (!fileName.endsWith(targetSuffix)) {
      continue;
    }

    if (zipBuffer.readUInt32LE(localHeaderOffset) !== 0x04034b50) {
      throw new Error(`Invalid ZIP local header for "${fileName}"`);
    }

    const localNameLen = zipBuffer.readUInt16LE(localHeaderOffset + 26);
    const localExtraLen = zipBuffer.readUInt16LE(localHeaderOffset + 28);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const compressedSlice = zipBuffer.subarray(dataStart, dataStart + compressedSize);

    if (compressionMethod === 0) {
      return compressedSlice.toString('utf8');
    }
    if (compressionMethod === 8) {
      return inflateRawSync(compressedSlice).toString('utf8');
    }
    throw new Error(`Unsupported ZIP compression method (${compressionMethod}) for "${fileName}"`);
  }

  throw new Error(`ZIP archive does not contain an entry ending with "${targetSuffix}"`);
}
