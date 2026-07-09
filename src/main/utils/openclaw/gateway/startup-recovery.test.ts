import { describe, expect, it } from 'vitest';
import {
  getGatewayStartRetryAfterMs,
  getGatewayStartupRecoveryAction,
  isTransientGatewayStartError,
} from './startup-recovery';

describe('gateway startup recovery', () => {
  it('treats gateway starting as transient', () => {
    expect(isTransientGatewayStartError(new Error('gateway starting; retry shortly'))).toBe(true);
  });

  it('retries gateway starting errors while attempts remain', () => {
    expect(getGatewayStartupRecoveryAction({
      startupError: new Error('gateway starting; retry shortly retryAfterMs=500'),
      startupStderrLines: [],
      configRepairAttempted: false,
      attempt: 1,
      maxAttempts: 3,
    })).toBe('retry');
  });

  it('extracts retryAfterMs from gateway starting errors', () => {
    expect(getGatewayStartRetryAfterMs(new Error('gateway starting; retry shortly retryAfterMs=500'))).toBe(500);
  });

  it('falls back to undefined when retryAfterMs is missing', () => {
    expect(getGatewayStartRetryAfterMs(new Error('gateway starting; retry shortly'))).toBeUndefined();
  });
});
