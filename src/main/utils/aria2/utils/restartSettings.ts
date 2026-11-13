/** 允许通过重启保存的系统配置键 */
export const RESTART_SYSTEM_KEYS = [
  'rpc-listen-port',
  'listen-port',
  'dht-listen-port',
] as const;

/** 重启配置键类型 */
export type RestartSystemKey = (typeof RESTART_SYSTEM_KEYS)[number];

/** 重启配置更新 */
export type RestartSystemUpdates = Partial<Record<RestartSystemKey, number>>;

/**
 * 清洗重启类系统配置
 * 仅允许端口类键，并校验端口范围
 * @param input 原始配置
 * @returns 合规配置
 */
export const sanitizeRestartSettings = (
  input: Record<string, unknown>,
): RestartSystemUpdates => {
  const updates: RestartSystemUpdates = {};
  RESTART_SYSTEM_KEYS.forEach((key) => {
    if (!(key in input)) {
      return;
    }
    const value = Number(input[key]);
    if (!Number.isInteger(value) || value < 1 || value > 65535) {
      throw new Error(`配置项 ${key} 的端口非法`);
    }
    updates[key] = value;
  });
  return updates;
};
