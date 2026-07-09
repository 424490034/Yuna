/**
 * Gateway 启动环境变量清理
 * 移除 systemd/launchd 相关的环境变量，避免 Gateway 进程误入监管重试循环
 */

export const SUPERVISED_SYSTEMD_ENV_KEYS = [
  'OPENCLAW_SYSTEMD_UNIT',
  'INVOCATION_ID',
  'SYSTEMD_EXEC_PID',
  'JOURNAL_STREAM',
] as const;

export type GatewayEnv = Record<string, string | undefined>;

/**
 * OpenClaw CLI 将某些环境变量视为 systemd 监管提示。
 * 当这些变量存在于 YuanX 拥有的子进程启动中时，可能误入
 * 监管进程重试循环。清除这些变量以确保启动遵循 YuanX 生命周期。
 */
export function stripSystemdSupervisorEnv(env: GatewayEnv): GatewayEnv {
  const next = { ...env };
  for (const key of SUPERVISED_SYSTEMD_ENV_KEYS) {
    delete next[key];
  }
  return next;
}
