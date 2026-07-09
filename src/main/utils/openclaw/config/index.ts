/**
 * OpenClaw 配置常量
 * 从 YuanX electron/utils/config.ts 迁移
 */

/** 获取 Gateway 端口（统一使用 18789） */
function getDefaultGatewayPort(): number {
  return 18789;
}

/**
 * 端口配置
 * 统一使用 18789 端口
 */
export const PORTS = {
  /** OpenClaw Gateway 端口 */
  OPENCLAW_GATEWAY: getDefaultGatewayPort(),

  /** Host API 服务器端口 */
  HOST_API: 3210,
};

/**
 * 应用路径配置
 */
export const APP_PATHS = {
  /** OpenClaw 配置目录 */
  OPENCLAW_CONFIG: '~/.openclaw',

  /** yuan-platform 配置目录 */
  YUAN_CONFIG: '~/.yuan-platform',
} as const;

/**
 * Gateway 配置
 */
export const GATEWAY_CONFIG = {
  /** WebSocket 重连延迟（毫秒） */
  RECONNECT_DELAY: 5000,

  /** RPC 调用超时（毫秒） */
  RPC_TIMEOUT: 30000,

  /** 健康检查间隔（毫秒） */
  HEALTH_CHECK_INTERVAL: 30000,

  /** 最大启动重试次数 */
  MAX_STARTUP_RETRIES: 30,

  /** 启动重试间隔（毫秒） */
  STARTUP_RETRY_INTERVAL: 1000,
} as const;

/**
 * 获取端口配置
 */
export function getPort(key: keyof typeof PORTS): number {
  return PORTS[key];
}
