import type { StoredTrustedClient } from './types';
import type { SecureFailureTracker, WsCloseInfo } from './wsSecureFrames';

/** 服务端握手配置 */
export interface SecureHandshakeOptions {
  /** 升级请求来源 */
  origin: string | undefined;
  /** 服务实例标识 */
  instanceId: string;
  /** 客户端解析器 */
  resolveClient: (clientId: string) => StoredTrustedClient | undefined;
  /** 失败计数器 */
  failures: SecureFailureTracker;
  /** 时钟 */
  now?: () => number;
  /** 挑战有效期 */
  challengeTtlMs?: number;
  /** 随机源 */
  randomBytes?: (length: number) => Uint8Array;
  /** 单方向密钥帧上限 */
  maxFramesPerKey?: number;
  /** 时钟偏移上限 */
  maxClockSkewMs?: number;
}

/** 帧处理结果 */
export interface SecureHandshakeOutcome {
  /** 需要发送的握手帧 */
  reply?: Record<string, unknown>;
  /** 是否已完成认证 */
  authenticated?: boolean;
  /** 需要关闭连接 */
  close?: WsCloseInfo;
}

/** 二进制帧处理结果 */
export interface SecureBinaryOutcome {
  /** 解密后的明文 */
  plaintext?: Buffer;
  /** 需要关闭连接 */
  close?: WsCloseInfo;
}

/** 握手状态 */
export type HandshakeState =
  | 'awaiting-hello'
  | 'awaiting-pake'
  | 'awaiting-confirm'
  | 'authenticated'
  | 'closed';

/** 单轮 PAKE 结果 */
export interface PakeRun {
  /** 配对流量密钥 */
  ke: Uint8Array;
  /** 期望的客户端确认值 */
  expectedC: Uint8Array;
  /** 服务端确认值 */
  cB: Uint8Array;
}
