import { computeEffectiveLimits } from './effectiveLimits';
import {
  isScheduleActive,
  resolveSpeedLimitReason,
} from './reason';
import type {
  SpeedLimitProfile,
  SpeedLimitSettings,
  SpeedLimitSettingsPatch,
  SpeedLimitState,
  TurtleState,
} from './types';

/** 日程检查间隔（60 秒） */
const SCHEDULE_TICK_MS = 60_000;

/** 限速控制器依赖 */
export interface SpeedLimitControllerDeps {
  /** 读取限速设置 */
  getSettings: () => SpeedLimitSettings;
  /** 保存限速补丁 */
  saveSettings: (patch: SpeedLimitSettingsPatch) => SpeedLimitSettings;
  /** 下发限速到引擎 */
  applyLimits: (limits: SpeedLimitProfile) => Promise<void>;
  /** 引擎是否就绪 */
  isEngineReady: () => boolean;
  /** 状态事件 */
  emit: (state: SpeedLimitState) => void;
  /** 视频应用是否运行 */
  isVideoAppRunning?: () => boolean;
  /** 当前时间 */
  now?: () => Date;
  /** 检查间隔 */
  tickMs?: number;
}

/**
 * 判断限速档位是否相同
 * @param left 档位
 * @param right 档位
 * @returns 是否相同
 */
const sameProfile = (
  left: SpeedLimitProfile,
  right: SpeedLimitProfile,
): boolean => left.download === right.download && left.upload === right.upload;

/**
 * 限速控制器
 * 负责双档限速、低速模式、日程/自适应触发与引擎下发
 */
export class SpeedLimitController {
  /** 上一次成功下发的档位 */
  private lastPushed: SpeedLimitProfile | null = null;
  /** 日程定时器 */
  private scheduleTimer: ReturnType<typeof setInterval> | null = null;
  /** 是否已停止 */
  private stopped = false;
  /** 生命周期代次 */
  private lifecycleGeneration = 0;
  /** 进行中的重算任务 */
  private recomputeTask: Promise<void> | null = null;

  /**
   * 构造控制器
   * @param deps 依赖
   */
  constructor(private readonly deps: SpeedLimitControllerDeps) {}

  /**
   * 获取当前时间
   * @returns 当前时间
   */
  private now(): Date {
    return this.deps.now ? this.deps.now() : new Date();
  }

  /**
   * 读取生效限速
   * @returns 生效限速
   */
  getEffective(): SpeedLimitProfile {
    return computeEffectiveLimits(this.deps.getSettings(), {
      now: this.now(),
      videoAppRunning: this.deps.isVideoAppRunning?.() ?? false,
    });
  }

  /**
   * 读取当前状态
   * @returns 限速状态
   */
  getState(): SpeedLimitState {
    const settings = this.deps.getSettings();
    const now = this.now();
    const videoAppRunning = this.deps.isVideoAppRunning?.() ?? false;
    return {
      turtle: settings.turtle,
      effective: computeEffectiveLimits(settings, { now, videoAppRunning }),
      activeReason: resolveSpeedLimitReason(
        settings,
        now,
        videoAppRunning,
      ),
      scheduleActive: isScheduleActive(settings, now),
      settings,
      updatedAt: now.getTime(),
    };
  }

  /**
   * 重算并下发限速
   * @returns 完成 Promise
   */
  recompute(): Promise<void> {
    if (this.stopped) {
      return Promise.resolve();
    }
    if (this.recomputeTask) {
      return this.recomputeTask;
    }
    const task = this.runRecompute().finally(() => {
      this.recomputeTask = null;
    });
    this.recomputeTask = task;
    return task;
  }

  /**
   * 执行重算
   */
  private async runRecompute(): Promise<void> {
    const generation = this.lifecycleGeneration;
    const state = this.getState();
    if (
      this.deps.isEngineReady() &&
      (this.lastPushed === null || !sameProfile(this.lastPushed, state.effective))
    ) {
      try {
        await this.deps.applyLimits(state.effective);
        if (!this.isCurrent(generation)) {
          return;
        }
        this.lastPushed = state.effective;
      } catch {
        if (!this.isCurrent(generation)) {
          return;
        }
      }
    }
    if (!this.isCurrent(generation)) {
      return;
    }
    this.deps.emit(state);
  }

  /**
   * 引擎就绪时强制下发
   * @returns 完成 Promise
   */
  async onEngineReady(): Promise<void> {
    if (this.stopped) {
      return;
    }
    this.lastPushed = null;
    await this.recompute();
  }

  /**
   * 设置低速模式
   * @param turtle 低速模式
   * @returns 最新状态
   */
  async setTurtle(turtle: TurtleState): Promise<SpeedLimitState> {
    this.deps.saveSettings({ turtle });
    await this.recompute();
    return this.getState();
  }

  /**
   * 设置限速档位
   * @param patch 补丁
   * @returns 最新状态
   */
  async setProfile(
    patch: SpeedLimitSettingsPatch,
  ): Promise<SpeedLimitState> {
    this.deps.saveSettings(patch);
    await this.recompute();
    return this.getState();
  }

  /**
   * 启动定时检查
   */
  start(): void {
    if (this.scheduleTimer) {
      return;
    }
    this.stopped = false;
    const generation = this.lifecycleGeneration;
    this.scheduleTimer = setInterval(() => {
      if (!this.isCurrent(generation)) {
        return;
      }
      void this.recompute();
    }, this.deps.tickMs ?? SCHEDULE_TICK_MS);
    void this.recompute();
  }

  /**
   * 停止定时检查
   */
  stop(): void {
    if (!this.stopped) {
      this.stopped = true;
      this.lifecycleGeneration += 1;
    }
    if (this.scheduleTimer) {
      clearInterval(this.scheduleTimer);
      this.scheduleTimer = null;
    }
    this.recomputeTask = null;
  }

  /**
   * 判断代次是否仍有效
   * @param generation 代次
   * @returns 是否有效
   */
  private isCurrent(generation: number): boolean {
    return !this.stopped && this.lifecycleGeneration === generation;
  }
}
