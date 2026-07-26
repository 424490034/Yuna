// info 流生命周期策略 - 区分对话流与一次性 prompt 流
// info 对话流：跨窗口广播 + 30s 宽限期 + 支持 late-attach
// info prompt 流：主进程内部使用 + 立即清除 + 不支持 attach

import type { ActiveStream } from '../types';

// info 流生命周期接口 - 固定点策略钩子
// info StreamManager 据此决定广播 / 清理 / attach 行为，避免分支散落
export interface StreamLifecycle {
  // info 策略名称（chat / prompt）
  readonly name: string;

  // info 完成后的宽限期（ms）
  // info chat 流 30s，给重连留时间；prompt 流 0
  readonly gracePeriodMs: number;

  // info 是否广播到渲染进程
  // info chat 流广播 chunk/done/error；prompt 流主进程内部使用，不广播
  readonly shouldBroadcast: boolean;

  // info 是否在完成后立即清除
  // info chat 流 false（走宽限期）；prompt 流 true（立即清除）
  readonly shouldEvictImmediately: boolean;

  // info 是否支持 late attach
  // info chat 流支持（窗口重连可重放缓冲区）；prompt 流不支持
  readonly canAttach: boolean;

  // info 流创建时钩子（同步）
  onCreated?(stream: ActiveStream): void;

  // info 流进入终态时钩子（同步）
  onTerminal?(stream: ActiveStream): void;
}

// info 对话流生命周期 - 跨窗口广播 + 30s 宽限期 + 支持 attach
export const chatStreamLifecycle: StreamLifecycle = {
  name: 'chat',
  gracePeriodMs: 30_000,
  shouldBroadcast: true,
  shouldEvictImmediately: false,
  canAttach: true,
};

// info prompt 流生命周期 - 主进程内部使用 + 立即清除 + 不支持 attach
// info 用于翻译 / 命名 / 摘要等一次性场景
export const promptStreamLifecycle: StreamLifecycle = {
  name: 'prompt',
  gracePeriodMs: 0,
  shouldBroadcast: false,
  shouldEvictImmediately: true,
  canAttach: false,
};

// info 工厂函数 - 创建带自定义宽限期的对话流生命周期
export function createChatStreamLifecycle(gracePeriodMs: number): StreamLifecycle {
  return {
    ...chatStreamLifecycle,
    gracePeriodMs,
  };
}

