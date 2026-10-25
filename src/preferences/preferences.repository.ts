import { SearchPreferencesDto, UpdatePreferencesDto } from './dto/preferences.dto';

/**
 * Contract for the preferences persistence layer.
 * Defined as an abstract class so NestJS can inject it via DI.
 */
export abstract class PreferencesRepository {
  abstract findDefault(): Promise<StoredPreferences | null>;
  abstract findById(id: string): Promise<StoredPreferences | null>;
  abstract create(dto: SearchPreferencesDto, userId?: string): Promise<StoredPreferences>;
  abstract update(id: string, dto: UpdatePreferencesDto): Promise<StoredPreferences>;
  abstract findOrCreateDefault(): Promise<StoredPreferences>;
  abstract findByUserId?(userId: string): Promise<StoredPreferences | null>;
  abstract findOrCreateForUser?(userId: string): Promise<StoredPreferences>;
}

export interface StoredPreferences {
  id: string;
  userId?: string;
  name: string;
  targetTitles: string[];
  skills: string[];
  locations: string[];
  workModes: string[];
  seniority: string[];
  excludedCompanies: string[];
  excludedKeywords: string[];
  createdAt: Date;
  updatedAt: Date;
}
