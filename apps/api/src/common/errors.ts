import { HttpException, HttpStatus } from '@nestjs/common';
import { BYOK_ERROR_CODE } from '@runglane/shared-types';

/**
 * Application-level error classes.
 * Keep these simple and typed; don't create one class per situation.
 */

/**
 * Thrown when an authenticated HTTP request invokes a live AI feature without an unlocked browser key.
 */
export class ByokKeyRequiredException extends HttpException {
  constructor(
    message = 'Your browser API key is locked or not configured. Please unlock or add your API key to use live AI features.',
  ) {
    super(
      {
        statusCode: HttpStatus.PRECONDITION_REQUIRED,
        error: BYOK_ERROR_CODE.KEY_REQUIRED,
        message,
      },
      HttpStatus.PRECONDITION_REQUIRED,
    );
  }
}

/**
 * Thrown when an upstream LLM provider rejects the user's BYOK key (401/403).
 * Uses 422 so clients do not confuse an invalid LLM key with an expired JWT session (401).
 */
export class ByokKeyInvalidException extends HttpException {
  constructor(provider: string, detail?: string) {
    super(
      {
        statusCode: HttpStatus.UNPROCESSABLE_ENTITY,
        error: BYOK_ERROR_CODE.KEY_INVALID,
        message: detail || `Your ${provider} API key was rejected by the provider.`,
      },
      HttpStatus.UNPROCESSABLE_ENTITY,
    );
  }
}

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
