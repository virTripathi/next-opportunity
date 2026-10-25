/**
 * Application-level error classes.
 * Keep these simple and typed; don't create one class per situation.
 */

/**
 * Thrown when a requested resource is not found.
 */
export class NotFoundError extends Error {
  constructor(resource: string, id: string) {
    super(`${resource} with id "${id}" not found`);
    this.name = 'NotFoundError';
  }
}

/**
 * Thrown when a connector encounters a retrieval error.
 * The message should be sanitized — no URLs, tokens, or stack traces.
 */
export class ConnectorError extends Error {
  constructor(
    public readonly sourceId: string,
    message: string,
    public readonly cause?: unknown,
  ) {
    super(message);
    this.name = 'ConnectorError';
  }
}

/**
 * Thrown when configuration is invalid.
 */
export class ConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConfigurationError';
  }
}

/**
 * Thrown when ranking output fails validation.
 */
export class RankingValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RankingValidationError';
  }
}
