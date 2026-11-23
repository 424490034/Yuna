/** 引擎诊断展示快照 */
export interface EngineDiagnosticsSnapshot {
  /** 是否在线 */
  online: boolean;
  /** 引擎是否运行 */
  isRunning: boolean;
  /** RPC 是否可达 */
  rpcReady: boolean;
  /** 版本 */
  version?: string;
  /** RPC 端口 */
  port?: number;
  /** 进程 PID */
  pid?: number;
  /** 失败原因 */
  reason?: string;
}

/** 诊断对话框属性 */
export interface EngineDiagnosticsDialogProps {
  /** 是否打开 */
  open: boolean;
  /** 关闭 */
  onClose: () => void;
  /** 当前展示状态 */
  engine: EngineDiagnosticsSnapshot;
}

/** 引擎恢复动作 */
export type RecoveryAction = 'restart' | 'forceStop' | 'resetPort';

/** 诊断状态摘要 */
export interface DiagnosticsStatusSnapshot {
  /** 引擎是否运行 */
  isRunning?: boolean;
  /** RPC 是否就绪 */
  rpcReady?: boolean;
  /** 进程 PID */
  pid?: number;
  /** RPC 端口 */
  port?: number;
}

/** 版本摘要 */
export interface DiagnosticsVersionSnapshot {
  /** aria2 版本 */
  version?: string;
  /** 启用特性 */
  enabledFeatures?: string[];
}

/** 会话摘要 */
export interface DiagnosticsSessionSnapshot {
  /** 会话标识 */
  sessionId?: string;
}

/** Tracker 摘要 */
export interface DiagnosticsTrackerSnapshot {
  /** 同步阶段 */
  phase?: string;
  /** 有效 Tracker 数量 */
  trackerCount?: number;
  /** 最近成功时间 */
  lastSyncAt?: number;
  /** 最近错误 */
  error?: string;
}

/** 恢复操作按钮 */
export interface RecoveryActionItem {
  /** 动作标识 */
  key: RecoveryAction;
  /** 按钮文本 */
  label: string;
  /** 是否加载中 */
  loading: boolean;
  /** 是否禁用 */
  disabled: boolean;
}
