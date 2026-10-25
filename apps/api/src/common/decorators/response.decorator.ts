import { SetMetadata } from '@nestjs/common';

export const BYPASS_RESPONSE_ENVELOPE_KEY = 'bypass_response_envelope';

/**
 * Decorator to bypass the global ApiResponse envelope wrapping.
 * Used for endpoints requiring strict third-party schemas (e.g. Terminus health checks, raw file streaming).
 */
export const BypassResponseEnvelope = () => SetMetadata(BYPASS_RESPONSE_ENVELOPE_KEY, true);
