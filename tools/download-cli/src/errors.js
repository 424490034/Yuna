// CLI 退出码约定
export const ExitCode = Object.freeze({
  OK: 0,
  USAGE: 2,
  CONFIG: 3,
  CONNECTION: 4,
  SERVER: 5,
  ENDPOINT: 6,
  INPUT: 7,
  INTERRUPTED: 130,
});

// 统一的可预期错误类型
export class CliError extends Error {
  constructor(message, { code = 'CLI_ERROR', exitCode = 1, cause, ...details } = {}) {
    super(message, cause ? { cause } : undefined);
    this.name = 'CliError';
    this.code = code;
    this.exitCode = exitCode;
    Object.assign(this, details);
  }
}

// 参数错误
export const usageError = (message) =>
  new CliError(message, { code: 'USAGE', exitCode: ExitCode.USAGE });

// 配置错误
export const configError = (message, options = {}) =>
  new CliError(message, { code: 'CONFIG', exitCode: ExitCode.CONFIG, ...options });

// 连接错误
export const connectionError = (message, options = {}) =>
  new CliError(message, { code: 'CONNECTION', exitCode: ExitCode.CONNECTION, ...options });

// 服务端/API 错误
export const serverError = (message, options = {}) =>
  new CliError(message, { code: 'SERVER', exitCode: ExitCode.SERVER, ...options });

// endpoint 安全校验错误
export const endpointError = (message, options = {}) =>
  new CliError(message, { code: 'ENDPOINT', exitCode: ExitCode.ENDPOINT, ...options });

// 输入文件/下载源错误
export const inputError = (message, options = {}) =>
  new CliError(message, { code: 'INPUT', exitCode: ExitCode.INPUT, ...options });

// 将错误格式化为可读的单行文本
export function formatError(error) {
  if (error instanceof CliError) {
    return `error [${error.code}]: ${error.message}`;
  }
  if (error instanceof Error) {
    return `error [UNEXPECTED]: ${error.message}`;
  }
  return `error [UNEXPECTED]: ${String(error)}`;
}
