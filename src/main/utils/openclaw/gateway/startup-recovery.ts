/**
 * Gateway 启动恢复启发式检测。
 *
 * 本模块有意不依赖任何外部模块，以便在不依赖 Electron/runtime mock 的情况下进行单元测试。
 */

/** 无效配置匹配模式 */
const INVALID_CONFIG_PATTERNS: RegExp[] = [
  /\binvalid config\b/i,
  /\bconfig invalid\b/i,
  /\bunrecognized key\b/i,
  /\brun:\s*openclaw doctor --fix\b/i,
];

/** 临时启动错误匹配模式 */
const TRANSIENT_START_ERROR_PATTERNS: RegExp[] = [
  /WebSocket closed before handshake/i,
  /ECONNREFUSED/i,
  /Gateway process exited before becoming ready/i,
  /Timed out waiting for connect\.challenge/i,
  /Connect handshake timeout/i,
  // OpenClaw 可能在 connect RPC 被接受前发送 connect.challenge
  /gateway starting/i,
  // 孤立进程被杀死后端口仍被占用：属于临时错误，值得带 backoff 重试
  /Port \d+ still occupied after \d+ms/i,
];

/** 重试延时毫秒数匹配模式 */
const RETRY_AFTER_MS_PATTERN = /retryAfterMs=(\d+)/i;

/** Gateway 连接启动重试的退避延时数组（毫秒），最多 6 次重试 */
export const GATEWAY_CONNECT_STARTUP_RETRY_DELAYS_MS = [500, 1_000, 2_000, 4_000, 8_000, 8_000] as const;

function normalizeLogLine(value: string): string {
  return value.trim();
}

/**
 * 判断文本是否指示 OpenClaw 配置校验失败。
 */
export function isInvalidConfigSignal(text: string): boolean {
  const normalized = normalizeLogLine(text);
  if (!normalized) return false;
  return INVALID_CONFIG_PATTERNS.some((pattern) => pattern.test(normalized));
}

/**
 * 判断启动 stderr 行或启动错误消息是否指示 OpenClaw 配置校验失败。
 */
export function hasInvalidConfigFailureSignal(
  startupError: unknown,
  startupStderrLines: string[],
): boolean {
  for (const line of startupStderrLines) {
    if (isInvalidConfigSignal(line)) {
      return true;
    }
  }

  const errorText = startupError instanceof Error
    ? `${startupError.name}: ${startupError.message}`
    : String(startupError ?? '');

  return isInvalidConfigSignal(errorText);
}

/**
 * 单次启动流程中仅允许一次自动配置修复的重试守卫。
 */
export function shouldAttemptConfigAutoRepair(
  startupError: unknown,
  startupStderrLines: string[],
  alreadyAttempted: boolean,
): boolean {
  if (alreadyAttempted) return false;
  return hasInvalidConfigFailureSignal(startupError, startupStderrLines);
}

/**
 * 判断错误是否为可恢复的临时 Gateway 启动错误。
 */
export function isTransientGatewayStartError(error: unknown): boolean {
  const errorText = error instanceof Error
    ? `${error.name}: ${error.message}`
    : String(error ?? '');
  return TRANSIENT_START_ERROR_PATTERNS.some((pattern) => pattern.test(errorText));
}

/**
 * 判断错误消息是否表明 Gateway 仍在启动过程中。
 */
export function isGatewayStillStartingError(error: unknown): boolean {
  const errorText = error instanceof Error
    ? error.message
    : String(error ?? '');
  return /gateway starting/i.test(errorText);
}

/**
 * 从错误消息中解析 retryAfterMs 参数值。
 * 返回解析后的毫秒数，如果无法解析或值无效则返回 undefined。
 */
export function getGatewayStartRetryAfterMs(error: unknown): number | undefined {
  const errorText = error instanceof Error
    ? `${error.name}: ${error.message}`
    : String(error ?? '');
  const match = RETRY_AFTER_MS_PATTERN.exec(errorText);
  if (!match) return undefined;
  const retryAfterMs = Number(match[1]);
  return Number.isFinite(retryAfterMs) && retryAfterMs > 0 ? retryAfterMs : undefined;
}

/**
 * 带退避重试的 Gateway 连接函数。
 * 接收一个异步 executor，内部最多循环 6 次，每次失败后检查是否仍可重试，
 * 使用 GATEWAY_CONNECT_STARTUP_RETRY_DELAYS_MS 做退避延时。
 */
export async function connectGatewayWithStartupRetry(options: {
  connect: (port: number, externalToken?: string) => Promise<void>;
  port: number;
  externalToken?: string;
  delay: (ms: number) => Promise<void>;
  retryDelaysMs?: readonly number[];
  beforeAttempt?: () => void;
  logWarn?: (message: string) => void;
  logInfo?: (message: string) => void;
}): Promise<void> {
  const retryDelaysMs = options.retryDelaysMs ?? GATEWAY_CONNECT_STARTUP_RETRY_DELAYS_MS;
  const logWarn = options.logWarn ?? (() => {});
  const logInfo = options.logInfo ?? (() => {});
  let lastError: unknown;

  for (let attempt = 0; attempt <= retryDelaysMs.length; attempt += 1) {
    options.beforeAttempt?.();
    try {
      await options.connect(options.port, options.externalToken);
      if (attempt > 0) {
        logInfo(`Gateway connect succeeded after ${attempt + 1} attempt(s)`);
      }
      return;
    } catch (error) {
      lastError = error;
      if (!isGatewayStillStartingError(error) || attempt >= retryDelaysMs.length) {
        throw error;
      }
      const delayMs = retryDelaysMs[attempt] ?? retryDelaysMs[retryDelaysMs.length - 1]!;
      logWarn(
        `Gateway connect rejected while still starting (${String(error)}); `
        + `retrying in ${delayMs}ms (${attempt + 1}/${retryDelaysMs.length})`,
      );
      await options.delay(delayMs);
    }
  }

  throw lastError instanceof Error ? lastError : new Error(String(lastError ?? 'Gateway connect failed'));
}

/** Gateway 启动恢复动作类型 */
export type GatewayStartupRecoveryAction = 'repair' | 'retry' | 'fail';

/**
 * 根据启动错误信息、stderr 行、重试次数等综合判断应采取何种恢复动作。
 */
export function getGatewayStartupRecoveryAction(options: {
  startupError: unknown;
  startupStderrLines: string[];
  configRepairAttempted: boolean;
  attempt: number;
  maxAttempts: number;
}): GatewayStartupRecoveryAction {
  if (shouldAttemptConfigAutoRepair(
    options.startupError,
    options.startupStderrLines,
    options.configRepairAttempted,
  )) {
    return 'repair';
  }

  if (options.attempt < options.maxAttempts && isTransientGatewayStartError(options.startupError)) {
    return 'retry';
  }

  return 'fail';
}
