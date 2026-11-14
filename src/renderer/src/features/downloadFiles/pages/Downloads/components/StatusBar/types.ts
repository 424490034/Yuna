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
  /** NAT 状态 */
  nat: NatBadgeStatus;
}
