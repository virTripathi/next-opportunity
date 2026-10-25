import { Injectable, Logger } from '@nestjs/common';
import { JobSourceConnector } from '../contracts/job-source-connector';

/**
 * Registry that resolves available connectors.
 *
 * Connectors are injected as a multi-provider array (CONNECTOR_PROVIDERS token).
 * The SearchService depends on this registry, not on individual connectors.
 *
 * To add a new connector:
 * 1. Implement JobSourceConnector
 * 2. Add it to the CONNECTOR_PROVIDERS array in JobSourcesModule
 * 3. The registry will automatically include it
 */
@Injectable()
export class JobSourceRegistry {
  private readonly logger = new Logger(JobSourceRegistry.name);
  private readonly connectorMap: Map<string, JobSourceConnector>;

  constructor(connectors: JobSourceConnector[]) {
    this.connectorMap = new Map(connectors.map((c) => [c.sourceId, c]));
    this.logger.log(
      `Registered ${connectors.length} connector(s): ${connectors.map((c) => c.sourceId).join(', ')}`,
    );
  }

  getConnector(sourceId: string): JobSourceConnector | undefined {
    return this.connectorMap.get(sourceId);
  }

  getAll(): JobSourceConnector[] {
    return Array.from(this.connectorMap.values());
  }

  getEnabled(enabledSourceIds: string[] | string): JobSourceConnector[] {
    const ids = Array.isArray(enabledSourceIds)
      ? enabledSourceIds
      : typeof enabledSourceIds === 'string'
        ? enabledSourceIds
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : [];

    return ids
      .map((id) => {
        const connector = this.connectorMap.get(id);
        if (!connector) {
          this.logger.warn(
            `Connector "${id}" is listed in ENABLED_JOB_SOURCES but is not registered`,
          );
        }
        return connector;
      })
      .filter((c): c is JobSourceConnector => c !== undefined);
  }
}

/** DI token for the multi-provider connector array */
export const CONNECTOR_PROVIDERS = 'CONNECTOR_PROVIDERS';
