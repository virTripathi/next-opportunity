import { Injectable, NotFoundException } from '@nestjs/common';
import { StorageProvider } from '../contracts/storage-provider.interface';
import { GoogleDriveStorageProvider } from './google-drive.storage-provider';
import { LocalStorageProvider } from './local.storage-provider';

@Injectable()
export class StorageProviderRegistry {
  private readonly providers = new Map<string, StorageProvider>();

  constructor(
    googleDriveProvider: GoogleDriveStorageProvider,
    localProvider: LocalStorageProvider,
  ) {
    this.register(googleDriveProvider);
    this.register(localProvider);
  }

  register(provider: StorageProvider): void {
    this.providers.set(provider.providerName, provider);
  }

  get(providerName: string): StorageProvider {
    const provider = this.providers.get(providerName);
    if (!provider) {
      throw new NotFoundException(
        `Storage provider "${providerName}" is not registered. Available: ${Array.from(this.providers.keys()).join(', ')}`,
      );
    }
    return provider;
  }

  getRegisteredProviders(): string[] {
    return Array.from(this.providers.keys());
  }
}
