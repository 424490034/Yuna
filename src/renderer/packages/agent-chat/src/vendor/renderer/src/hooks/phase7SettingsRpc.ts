/**
 * 七期设置 RPC 辅助：请求/响应形状与设置快照读取。
 */

/** 设置 RPC 请求体 */
export interface Phase7SettingsRpcRequest {
  /** 读取或写入动作 */
  action: 'get' | 'set';
  /** 写入时的设置补丁 */
  settings?: Record<string, unknown>;
}

/** 设置 RPC 响应体 */
export interface Phase7SettingsRpcResponse {
  /** 服务端是否成功 */
  ok: boolean;
  /** 读取时的设置快照 */
  settings?: Record<string, unknown> | null;
  /** 失败说明 */
  error?: string;
}

/** 判断普通对象 */
export function isPlainRecord(
  value: unknown,
): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 读取设置快照中的 phase7 分区 */
export function readPhase7Section(settings: unknown): unknown {
  if (!isPlainRecord(settings)) {
    return undefined;
  }
  // capabilities 域
  const capabilities = settings.capabilities;
  return isPlainRecord(capabilities) ? capabilities.phase7 : undefined;
}

/** 将异常归一为可读文本 */
export function toErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }
  if (typeof error === 'string' && error) {
    return error;
  }
  return fallback;
}

/** 读取服务端响应中的失败说明 */
export function readResponseError(
  payload: unknown,
  fallback: string,
): string {
  return isPlainRecord(payload) &&
    typeof payload.error === 'string' &&
    payload.error
    ? payload.error
    : fallback;
}
