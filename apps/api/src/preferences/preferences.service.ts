import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import type { SearchPreferences } from '@next-opportunity/shared-types';
import { PreferencesRepository } from './preferences.repository';
import { SearchPreferencesSchema, UpdatePreferencesSchema } from './dto/preferences.dto';
import { NotFoundError } from '../common/errors';

@Injectable()
export class PreferencesService {
  private readonly logger = new Logger(PreferencesService.name);

  constructor(private readonly preferencesRepository: PreferencesRepository) {}

  async getDefault(): Promise<SearchPreferences<Date>> {
    return this.preferencesRepository.findOrCreateDefault();
  }

  async findOrCreateForUser(userId: string): Promise<SearchPreferences<Date>> {
    if (!userId) {
      throw new UnauthorizedException('Authenticated user ID is required');
    }
    if (this.preferencesRepository.findOrCreateForUser) {
      return this.preferencesRepository.findOrCreateForUser(userId);
    }
    return this.getDefault();
  }

  async getById(id: string): Promise<SearchPreferences<Date>> {
    const prefs = await this.preferencesRepository.findById(id);
    if (!prefs) throw new NotFoundError('SearchPreferences', id);
    return prefs;
  }

  async createPreferences(raw: unknown): Promise<SearchPreferences<Date>> {
    const dto = SearchPreferencesSchema.parse(raw);
    return this.preferencesRepository.create(dto);
  }

  async updatePreferences(id: string, raw: unknown): Promise<SearchPreferences<Date>> {
    const dto = UpdatePreferencesSchema.parse(raw);
    return this.preferencesRepository.update(id, dto);
  }

  async updateForUser(userId: string, raw: unknown): Promise<SearchPreferences<Date>> {
    const prefs = await this.findOrCreateForUser(userId);
    const dto = UpdatePreferencesSchema.parse(raw);
    return this.preferencesRepository.update(prefs.id, dto);
  }
}
