import { SpeedLimitController } from '../../../main/utils/aria2/speedLimit/speedLimitController';
import type {
  SpeedLimitProfile,
  SpeedLimitSettingsPatch,
  SpeedLimitState,
  SpeedLimitRpc,
  SpeedLimitServiceDeps,
  TurtleState,
} from './types';

/**
 * 构造 aria2 全局限速选项
 * @param limits 限速档位
 * @returns aria2 changeGlobalOption 选项
 */
export const buildSpeedLimitOptions = (
  limits: SpeedLimitProfile,
): Record<string, string> => {
  const download = Math.max(0, Math.floor(limits.download));
  const upload = Math.max(0, Math.floor(limits.upload));
  return {
    'max-overall-download-limit': String(download),
    'max-overall-upload-limit': String(upload),
  };
};

/**
 * 将限速下发到 aria2
 * @param limits 限速档位
 * @param rpc aria2 RPC 注入接口
 */
export const applySpeedLimitToEngine = async (
  limits: SpeedLimitProfile,
  rpc: SpeedLimitRpc,
): Promise<void> => {
  await rpc.changeGlobalOption(buildSpeedLimitOptions(limits));
};

/**
 * Headless 限速服务
 * 直接复用桌面端限速控制器，保留双档位、低速模式、日程切换与自适应限速语义；
 * 配置读写与 aria2 RPC 均通过注入接口提供。
 */
export class SpeedLimitService {
  /** 桌面限速控制器 */
  private readonly controller: SpeedLimitController;

  constructor(private readonly deps: SpeedLimitServiceDeps) {
    this.controller = new SpeedLimitController({
      getSettings: deps.getSettings,
      saveSettings: deps.saveSettings,
      applyLimits: (limits) => applySpeedLimitToEngine(limits, deps.rpc),
      isEngineReady: deps.isEngineReady,
      emit: (state) => {
        deps.onStateChange?.(state);
      },
      isVideoAppRunning: deps.isVideoAppRunning,
      now: deps.now,
      tickMs: deps.tickMs,
    });
  }

  /**
   * 读取当前限速状态
   * @returns 限速状态
   */
  getState(): SpeedLimitState {
    return this.controller.getState();
  }

  /**
   * 读取当前生效限速
   * @returns 生效限速
   */
  getEffective(): SpeedLimitProfile {
    return this.controller.getEffective();
  }

  /**
   * 重算并下发限速
   */
  recompute(): Promise<void> {
    return this.controller.recompute();
  }

  /**
   * 强制重新下发当前生效限速
   * @returns 最新状态
   */
  async apply(): Promise<SpeedLimitState> {
    await this.controller.onEngineReady();
    return this.getState();
  }

  /**
   * 设置低速模式
   * @param turtle 低速模式
   * @returns 最新状态
   */
  setTurtle(turtle: TurtleState): Promise<SpeedLimitState> {
    return this.controller.setTurtle(turtle);
  }

  /**
   * 设置限速档位
   * @param patch 限速补丁
   * @returns 最新状态
   */
  setProfile(patch: SpeedLimitSettingsPatch): Promise<SpeedLimitState> {
    return this.controller.setProfile(patch);
  }

  /**
   * 启动定时重算
   */
  start(): void {
    this.controller.start();
  }

  /**
   * 停止定时重算
   */
  stop(): void {
    this.controller.stop();
  }
}
