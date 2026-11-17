import type {
  SpeedLimitAdaptivePatch,
  SpeedLimitAutoPatch,
  SpeedLimitProfile,
  SpeedLimitSchedule,
  SpeedLimitSettings,
  SpeedLimitSettingsPatch,
  SpeedLimitState,
  SpeedLimitVideoApp,
  TurtleState,
} from '../../../main/utils/aria2/speedLimit/types';

export type {
  SpeedLimitAdaptivePatch,
  SpeedLimitAutoPatch,
  SpeedLimitProfile,
  SpeedLimitSchedule,
  SpeedLimitSettings,
  SpeedLimitSettingsPatch,
  SpeedLimitState,
  SpeedLimitVideoApp,
  TurtleState,
};

/** 限速下发的 aria2 RPC 注入接口 */
export interface SpeedLimitRpc {
  /** 修改 aria2 全局选项 */
  changeGlobalOption(options: Record<string, string>): Promise<unknown>;
}

/** 限速服务依赖 */
export interface SpeedLimitServiceDeps {
  /** 读取限速设置 */
  getSettings: () => SpeedLimitSettings;
  /** 保存限速补丁并返回最新设置 */
  saveSettings: (patch: SpeedLimitSettingsPatch) => SpeedLimitSettings;
  /** aria2 RPC 客户端 */
  rpc: SpeedLimitRpc;
  /** 引擎是否就绪 */
  isEngineReady: () => boolean;
  /** 视频应用是否运行 */
  isVideoAppRunning?: () => boolean;
  /** 当前时间 */
  now?: () => Date;
  /** 定时重算间隔（毫秒） */
  tickMs?: number;
  /** 状态变化回调 */
  onStateChange?: (state: SpeedLimitState) => void;
}
