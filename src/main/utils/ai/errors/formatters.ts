import { formatErrorMessage, isAppError, extractErrorCode, redactSensitiveInfo } from './errors';

export interface ErrorFormatOptions {
  includeStack?: boolean;
  includeDetails?: boolean;
  includeCode?: boolean;
  redactSensitive?: boolean;
}

export interface FormattedError {
  message: string;
  code?: string;
  stack?: string;
  details?: unknown;
}

export function formatError(
  error: unknown,
  options?: ErrorFormatOptions,
): FormattedError {
  const opts = {
    includeStack: options?.includeStack ?? false,
    includeDetails: options?.includeDetails ?? false,
    includeCode: options?.includeCode ?? true,
    redactSensitive: options?.redactSensitive ?? true,
  };

  let message = formatErrorMessage(error);
  if (opts.redactSensitive) {
    message = redactSensitiveInfo(message);
  }

  const formatted: FormattedError = {
    message,
  };

  if (opts.includeCode) {
    const code = isAppError(error) ? error.code : extractErrorCode(error);
    if (code && code !== 'UNKNOWN') {
      formatted.code = code;
    }
  }

  if (opts.includeStack && error instanceof Error && error.stack) {
    let stack = error.stack;
    if (opts.redactSensitive) {
      stack = redactSensitiveInfo(stack);
    }
    formatted.stack = stack;
  }

  if (opts.includeDetails && isAppError(error) && error.details) {
    formatted.details = error.details;
  }

  return formatted;
}

export function formatErrorForJson(error: unknown): string {
  return JSON.stringify(formatError(error));
}

export function formatErrorForLog(error: unknown): string {
  const formatted = formatError(error, {
    includeStack: true,
    includeCode: true,
    redactSensitive: true,
  });

  const lines: string[] = [];

  if (formatted.code) {
    lines.push(`[${formatted.code}]`);
  }

  lines.push(formatted.message);

  if (formatted.details) {
    lines.push(`Details: ${JSON.stringify(formatted.details)}`);
  }

  if (formatted.stack) {
    lines.push('');
    lines.push(formatted.stack);
  }

  return lines.join('\n');
}

export function formatErrorsList(errors: unknown[]): string {
  return errors.map((err, idx) => `${idx + 1}. ${formatErrorMessage(err)}`).join('\n');
}

export function extractErrorChain(error: unknown): Error[] {
  const chain: Error[] = [];

  let current: unknown = error;
  while (current) {
    if (current instanceof Error) {
      chain.push(current);
      current = (current as Error & { cause?: unknown }).cause;
    } else {
      break;
    }
  }

  return chain;
}

export function formatErrorChain(error: unknown): string {
  const chain = extractErrorChain(error);

  // info 如果不是 Error 实例，直接使用 formatErrorMessage
  if (chain.length === 0) {
    return formatErrorMessage(error);
  }

  if (chain.length === 1) {
    return formatErrorMessage(error);
  }

  const lines: string[] = [];
  lines.push('Error chain:');

  chain.forEach((err, idx) => {
    lines.push(`${idx + 1}. ${err.message}`);
  });

  return lines.join('\n');
}
