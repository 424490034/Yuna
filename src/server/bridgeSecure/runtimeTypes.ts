// 桥运行时的对外状态快照类型

import type { ExtensionAttestationStatus } from './attestationPolicy';

/** 操作员可见的状态快照 */
export interface BridgeStatusSnapshot {
  /** 是否启用 */
  enabled: boolean;
  /** 公开地址 */
  publicUrl: string | null;
  /** 服务实例标识 */
  instanceId: string;
  /** 凭证数量 */
  credentials: number;
  /** 待使用配对码数量 */
  pendingPairingCodes: number;
  /** 活动连接数量 */
  liveConnections: number;
  /** attestation 状态 */
  attestation: ExtensionAttestationStatus;
}

/** 对外凭证快照 */
export interface BridgeCredentialSnapshot {
  /** 凭证标识 */
  credentialId: string;
  /** 浏览器类型 */
  browser: string;
  /** 已验证来源 */
  verifiedOrigin: string;
  /** 安装标识 */
  installationId: string;
  /** 凭证状态 */
  state: string;
  /** 创建时间 */
  createdAt: number;
  /** 提交时间 */
  committedAt: number | null;
}
