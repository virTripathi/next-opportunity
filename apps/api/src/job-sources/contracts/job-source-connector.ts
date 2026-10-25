import { NormalizedJob, SearchPreferences } from '@next-opportunity/shared-types';

/**
 * Contract that every job-source connector must implement.
 *
 * Connectors are registered as NestJS providers and resolved
 * through JobSourceRegistry. The search service depends on this
 * contract, not on concrete connector classes.
 */
export abstract class JobSourceConnector {
  /**
   * Stable identifier for this source (e.g. "fixture", "hn-who-is-hiring").
   * Used in database records and enabled-sources configuration.
   */
  abstract readonly sourceId: string;

  /**
   * Human-readable display name for logging and reports.
   */
  abstract readonly displayName: string;

  /**
   * Discover available job listings for the given search preferences.
   *
   * Implementations:
   * - Must not throw for partial failures; prefer returning an empty array
   *   with a ConnectorError logged.
   * - Must return results within the configured timeout.
   * - Must not retain or log sensitive user data.
   * - Real network connectors must comply with the source's terms of service.
   */
  abstract fetchJobs(preferences: SearchPreferences<Date>): Promise<NormalizedJob[]>;
}
