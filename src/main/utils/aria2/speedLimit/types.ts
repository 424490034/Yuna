/** 低速模式状态 */
export type TurtleState = 'off' | 'on' | 'auto';

/** 限速生效原因 */
export type SpeedLimitReason =
  | 'base'
  | 'turtle'
  | 'schedule'
  | 'videoApp'
  | 'adaptive'
  | 'none';

/** 限速档位 */
export interface SpeedLimitProfile {
  /** 下载限速（字节/秒，0 表示不限速） */
  download: number;
  /** 上传限速（字节/秒，0 表示不限速） */
  upload: number;
}

/** 限速日程 */
export interface SpeedLimitSchedule {
  /** 是否启用 */
  enabled: boolean;
  /** 开始时间 HH:mm */
  from: string;
  /** 结束时间 HH:mm */
  to: string;
  /** 生效星期（0=周日，空数组表示每天） */
  days: number[];
}

/** 视频应用探测配置 */
export interface SpeedLimitVideoApp {
  /** 是否启用 */
  enabled: boolean;
  /** 进程名列表 */
  processNames: string[];
}

/** 测速提供方 */
export interface SpeedTestProvider {
  /** 提供方标识 */
  id: string;
  /** 显示名称 */
  label: string;
  /** 下载测速地址 */
  download: { url: string; sizeParam?: string } | null;
  /** 上传测速地址 */
  upload: { url: string } | null;
}

/** 测速配置 */
export interface SpeedTestSettings {
  /** 提供方列表 */
  providers: SpeedTestProvider[];
  /** 当前提供方 */
  selectedProviderId: string;
  /** 并发数 */
  concurrency: number;
  /** 最长时长（秒） */
  maxDurationSec: number;
  /** 最大数据量（MB） */
  maxDataMB: number;
}

/** 自适应限速配置 */
export interface SpeedLimitAdaptive {
  /** 是否启用 */
  enabled: boolean;
  /** 链路下载容量（字节/秒） */
  linkDown: number;
  /** 链路上传容量（字节/秒） */
  linkUp: number;
  /** 可用带宽百分比 */
  headroomPercent: number;
  /** 测速配置 */
  speedTest: SpeedTestSettings;
}

/** 自动低速触发配置 */
export interface SpeedLimitAuto {
  /** 日程触发 */
  schedule: SpeedLimitSchedule;
  /** 视频应用触发 */
  videoApp: SpeedLimitVideoApp;
  /** 自适应触发 */
  adaptive: SpeedLimitAdaptive;
}

/** 限速设置 */
export interface SpeedLimitSettings {
  /** 常规档位 */
  base: SpeedLimitProfile;
  /** 低速档位 */
  alt: SpeedLimitProfile;
  /** 低速模式 */
  turtle: TurtleState;
  /** 自动触发配置 */
  auto: SpeedLimitAuto;
}

/** 限速状态 */
export interface SpeedLimitState {
  /** 低速模式 */
  turtle: TurtleState;
  /** 当前生效限速 */
  effective: SpeedLimitProfile;
  /** 生效原因 */
  activeReason: SpeedLimitReason;
  /** 日程是否处于生效时段 */
  scheduleActive: boolean;
  /** 当前设置 */
  settings: SpeedLimitSettings;
  /** 更新时间戳 */
  updatedAt: number;
}

/** 测速结果 */
export interface SpeedTestResult {
  /** 是否成功 */
  ok: boolean;
  /** 提供方标识 */
  providerId: string;
  /** 下载速度（字节/秒） */
  download: number;
  /** 上传速度（字节/秒） */
  upload: number;
  /** 耗时（毫秒） */
  durationMs: number;
  /** 失败原因 */
  reason: string;
  /** 测量时间戳 */
  measuredAt: number;
}

/** 历史峰值 */
export interface SpeedLimitHistoryPeak {
  /** 下载峰值（字节/秒） */
  download: number;
  /** 上传峰值（字节/秒） */
  upload: number;
  /** 采样数量 */
  sampleCount: number;
}

/** 自适应配置补丁 */
export interface SpeedLimitAdaptivePatch
  extends Partial<Omit<SpeedLimitAdaptive, 'speedTest'>> {
  /** 测速配置 */
  speedTest?: Partial<SpeedTestSettings>;
}

/** 自动触发配置补丁 */
export interface SpeedLimitAutoPatch {
  /** 日程触发 */
  schedule?: Partial<SpeedLimitSchedule>;
  /** 视频应用触发 */
  videoApp?: Partial<SpeedLimitVideoApp>;
  /** 自适应触发 */
  adaptive?: SpeedLimitAdaptivePatch;
}

/** 限速设置补丁 */
export interface SpeedLimitSettingsPatch {
  /** 常规档位 */
  base?: Partial<SpeedLimitProfile>;
  /** 低速档位 */
  alt?: Partial<SpeedLimitProfile>;
  /** 低速模式 */
  turtle?: TurtleState;
  /** 自动触发配置 */
  auto?: SpeedLimitAutoPatch;
}
