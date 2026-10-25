import { Injectable, Logger } from '@nestjs/common';
import { PreferencesRepository, StoredPreferences } from './preferences.repository';
import { SearchPreferencesSchema, UpdatePreferencesSchema } from './dto/preferences.dto';
import { NotFoundError } from '../common/errors';

@Injectable()
export class PreferencesService {
  private readonly logger = new Logger(PreferencesService.name);

  constructor(private readonly preferencesRepository: PreferencesRepository) {}

  async getDefault(): Promise<StoredPreferences> {
    return this.preferencesRepository.findOrCreateDefault();
  }

  async findOrCreateForUser(userId: string): Promise<StoredPreferences> {
    if (this.preferencesRepository.findOrCreateForUser) {
      return this.preferencesRepository.findOrCreateForUser(userId);
    }
    return this.getDefault();
  }

  async getById(id: string): Promise<StoredPreferences> {
    const prefs = await this.preferencesRepository.findById(id);
    if (!prefs) throw new NotFoundError('SearchPreferences', id);
    return prefs;
  }

  async createPreferences(raw: unknown): Promise<StoredPreferences> {
    const dto = SearchPreferencesSchema.parse(raw);
    return this.preferencesRepository.create(dto);
  }

  async updatePreferences(id: string, raw: unknown): Promise<StoredPreferences> {
    const dto = UpdatePreferencesSchema.parse(raw);
    return this.preferencesRepository.update(id, dto);
  }
}
