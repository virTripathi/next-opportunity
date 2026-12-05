import type { SearchPreferences } from '@next-opportunity/shared-types';
import { SearchPreferencesDto, UpdatePreferencesDto } from './dto/preferences.dto';

/**
 * Contract for the preferences persistence layer.
 * Defined as an abstract class so NestJS can inject it via DI.
 */
export abstract class PreferencesRepository {
  abstract findDefault(): Promise<SearchPreferences<Date> | null>;
  abstract findById(id: string): Promise<SearchPreferences<Date> | null>;
  abstract create(dto: SearchPreferencesDto, userId?: string): Promise<SearchPreferences<Date>>;
  abstract update(id: string, dto: UpdatePreferencesDto): Promise<SearchPreferences<Date>>;
  abstract findOrCreateDefault(): Promise<SearchPreferences<Date>>;
  abstract findByUserId?(userId: string): Promise<SearchPreferences<Date> | null>;
  abstract findOrCreateForUser?(userId: string): Promise<SearchPreferences<Date>>;
  abstract findLatestConfigured?(): Promise<SearchPreferences<Date> | null>;
}
