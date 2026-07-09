/**
 * OpenClaw 设备审批相关类型定义
 */

/** 设备状态枚举 */
export enum DeviceStatus {
  Pending = 'pending',
  Approved = 'approved',
  Rejected = 'rejected',
}

/** 待审批设备信息 */
export interface PendingDevice {
  /** 请求ID */
  requestId: string;
  /** 设备ID */
  deviceId: string;
  /** 设备显示名称 */
  displayName?: string;
  /** 设备角色 */
  role?: string;
  /** 设备角色列表 */
  roles?: string[];
  /** 请求的权限范围 */
  scopes?: string[];
  /** 远程IP地址 */
  remoteIp?: string;
  /** 是否为修复请求 */
  isRepair?: boolean;
  /** 请求时间戳 */
  ts?: number;
}

/** 设备令牌摘要 */
export interface DeviceTokenSummary {
  /** 令牌值 */
  token: string;
  /** 角色名称 */
  role: string;
  /** 权限范围 */
  scopes?: string[];
  /** 创建时间戳 */
  createdAtMs?: number;
  /** 最后使用时间戳 */
  lastUsedAtMs?: number;
  /** 撤销时间戳 */
  revokedAtMs?: number;
}

/** 已配对设备信息 */
export interface PairedDevice {
  /** 设备ID */
  deviceId: string;
  /** 设备公钥 */
  publicKey?: string;
  /** 设备显示名称 */
  displayName?: string;
  /** 平台信息 */
  platform?: string;
  /** 客户端ID */
  clientId?: string;
  /** 客户端模式 */
  clientMode?: string;
  /** 设备角色 */
  role?: string;
  /** 设备角色列表 */
  roles?: string[];
  /** 权限范围列表 */
  scopes?: string[];
  /** 已批准的权限范围 */
  approvedScopes?: string[];
  /** 远程IP地址 */
  remoteIp?: string;
  /** 设备令牌映射 */
  tokens?: Record<string, DeviceTokenSummary>;
  /** 创建时间戳 */
  createdAtMs?: number;
  /** 批准时间戳 */
  approvedAtMs?: number;
}

/** 设备配对列表 */
export interface DevicePairingList {
  /** 待审批设备列表 */
  pending?: PendingDevice[];
  /** 已配对设备列表 */
  paired?: PairedDevice[];
}

/** 设备列表响应类型 */
export interface DeviceListResponse {
  /** 操作是否成功 */
  success: boolean;
  /** 设备配对列表 */
  data?: DevicePairingList;
  /** 错误信息 */
  error?: string;
}

/** 设备审批请求类型 */
export interface DeviceApproveRequest {
  /** 请求ID */
  requestId: string;
}

/** 设备审批响应类型 */
export interface DeviceApproveResponse {
  /** 操作是否成功 */
  success: boolean;
  /** 请求ID */
  requestId?: string;
  /** 设备信息 */
  device?: PairedDevice;
  /** 错误信息 */
  error?: string;
}

/** 设备拒绝请求类型 */
export interface DeviceRejectRequest {
  /** 请求ID */
  requestId: string;
}

/** 设备拒绝响应类型 */
export interface DeviceRejectResponse {
  /** 操作是否成功 */
  success: boolean;
  /** 错误信息 */
  error?: string;
}

/** OpenClaw 设备命令执行结果类型 */
export interface OpenClawDeviceResult {
  /** 操作模式 */
  mode: 'list' | 'approve';
  /** 操作是否成功 */
  success: boolean;
  /** 退出码 */
  exitCode: number | null;
  /** 标准输出 */
  stdout: string;
  /** 标准错误 */
  stderr: string;
  /** 执行命令 */
  command: string;
  /** 工作目录 */
  cwd: string;
  /** 执行耗时(毫秒) */
  durationMs: number;
  /** 是否超时 */
  timedOut?: boolean;
  /** 错误信息 */
  error?: string;
}
