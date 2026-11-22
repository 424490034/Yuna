import type { TurtleState } from '../../../../../../apis/aria2/speedLimit';

/** 状态栏限速控制 */
export interface SpeedLimitControl {
  /** 当前低速档位 */
  mode: TurtleState;
  /** 正在切换的档位 */
  pendingMode: TurtleState | null;
  /** 切换失败信息 */
  error: string | null;
  /** 当前生效下载限速 */
  downloadLimit: number | null;
  /** 当前生效上传限速 */
  uploadLimit: number | null;
  /** 切换低速档位 */
  onSelectMode: (mode: TurtleState) => void | Promise<void>;
}

/** 完成后关机阶段 */
export type CompletionShutdownPhase =
  | 'off'
  | 'waiting'
  | 'countdown'
  | 'preparing'
  | 'requested'
  | 'failed';

/** 完成后关机状态 */
export interface CompletionShutdownState {
  /** 当前平台是否支持系统关机 */
  supported: boolean;
  /** 当前阶段 */
  phase: CompletionShutdownPhase;
  /** 倒计时截止时间 */
  deadline: number | null;
  /** 失败原因代码 */
  error: 'unavailable' | 'prepare-failed' | 'timeout' | 'failed' | null;
  /** 失败原始信息 */
  message: string | null;
}

/** 引擎徽标状态 */
export type EngineBadgeStatus =
  | 'unknown'
  | 'ready'
  | 'starting'
  | 'offline'
  | 'error';

/** NAT 徽标状态 */
export type NatBadgeStatus =
  | 'unknown'
  | 'disabled'
  | 'connecting'
  | 'pending'
  | 'mapped'
  | 'error';

/** 引擎徽标详情 */
export interface EngineBadgeDetail {
  /** 是否在线 */
  online: boolean;
  /** 进程是否运行 */
  isRunning: boolean;
  /** RPC 是否就绪 */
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

/** 状态栏数据源 */
export interface StatusBarSources {
  /** 下载限速（null 表示未知） */
  downloadLimit: number | null;
  /** 上传限速（null 表示未知） */
  uploadLimit: number | null;
  /** 下载速度（null 表示未知） */
  downloadSpeed: number | null;
  /** 上传速度（null 表示未知） */
  uploadSpeed: number | null;
  /** 引擎状态 */
  engine: EngineBadgeStatus;
  /** 引擎详情 */
  engineDetail: EngineBadgeDetail;
  /** NAT 状态 */
  nat: NatBadgeStatus;
}
