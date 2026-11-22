// 远程扩展桥服务端协议常量

import {
  MAX_ENVELOPE_FRAME_BYTES,
  PROTOCOL_ID,
  PROTOCOL_VERSION,
} from '../../shared/secureBridge';

/** WebSocket 子协议名称 */
export const BRIDGE_SUBPROTOCOL = PROTOCOL_ID;

/** 桥协议版本，与共享层保持一致 */
export const BRIDGE_PROTOCOL_VERSION = PROTOCOL_VERSION;

/** 认证前文本帧最大字节数 */
export const MAX_PRE_AUTH_FRAME_BYTES = 16 * 1024;

/** WebSocket 单帧最大字节数 */
export const MAX_WS_PAYLOAD_BYTES = MAX_ENVELOPE_FRAME_BYTES;

/** 配对连接认证超时（毫秒） */
export const PAIR_PREAUTH_TIMEOUT_MS = 30_000;

/** 重连连接认证超时（毫秒） */
export const RECONNECT_PREAUTH_TIMEOUT_MS = 15_000;

/** 配对码有效期（毫秒） */
export const PAIRING_CODE_TTL_MS = 120_000;

/** 同时最多待使用的配对码数量 */
export const MAX_PENDING_PAIRING_CODES = 1;

/** 单个配对码允许的确认失败次数 */
export const PAIRING_CODE_MAX_ATTEMPTS = 3;

/** 全局配对失败窗口（毫秒） */
export const PAIRING_FAILURE_WINDOW_MS = 60_000;

/** 全局配对失败达到该次数后短暂锁定 */
export const PAIRING_FAILURE_LIMIT = 5;

/** 全局配对锁定时长（毫秒） */
export const PAIRING_LOCKOUT_MS = 30_000;

/** 升级尝试滑动窗口（毫秒） */
export const UPGRADE_RATE_WINDOW_MS = 60_000;

/** 单个 IP 窗口内允许的升级尝试次数 */
export const UPGRADE_IP_ATTEMPT_LIMIT = 30;

/** 全局窗口内允许的升级尝试次数 */
export const UPGRADE_GLOBAL_ATTEMPT_LIMIT = 300;

/** 单个 IP 超限后的锁定时长（毫秒） */
export const UPGRADE_IP_LOCKOUT_MS = 60_000;

/** 全局超限后的锁定时长（毫秒） */
export const UPGRADE_GLOBAL_LOCKOUT_MS = 30_000;

/** 配对 nonce 有效期（毫秒） */
export const NONCE_TTL_MS = 60_000;

/** 配对 nonce 最大未消费数量 */
export const MAX_OUTSTANDING_NONCES = 32;

/** 配对 nonce 原始字节数 */
export const NONCE_BYTES = 16;

/** 重连挑战随机数字节数 */
export const RECONNECT_CHALLENGE_BYTES = 32;

/** 配对公开路由前缀 */
export const PUBLIC_BRIDGE_PREFIX = '/bridge';

/** 操作员路由前缀 */
export const OPERATOR_BRIDGE_PREFIX = '/api/bridge';
