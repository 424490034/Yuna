/**
 * WebSearch 错误类
 */
export class WebSearchError extends Error {
  /** Provider ID */
  providerId: string;
  /** HTTP 状态码 */
  statusCode?: number;

  constructor(providerId: string, message: string, statusCode?: number) {
    super(`[webSearch:${providerId}] ${message}`);
    this.name = 'WebSearchError';
    this.providerId = providerId;
    this.statusCode = statusCode;
  }
}

/**
 * Provider 不支持指定能力的错误
 */
export class CapabilityNotSupportedError extends WebSearchError {
  constructor(providerId: string, capability: string) {
    super(providerId, `Provider does not support capability: ${capability}`);
    this.name = 'CapabilityNotSupportedError';
  }
}

/**
 * API Key 缺失错误
 */
export class ApiKeyMissingError extends WebSearchError {
  constructor(providerId: string) {
    super(providerId, 'API Key is required but not configured');
    this.name = 'ApiKeyMissingError';
  }
}