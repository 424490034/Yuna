// info 共享广播层进度节流策略：按作用域 + 通道挑选节流窗口与合并键
// info 仅注册真正高频的进度/增量通道；终态由策略显式立即发送

import { IpcMainKey } from '../../consts';
import type { BroadcastScope } from './windowBroadcastCenter';

/** 一次节流计划 */
export interface BroadcastThrottlePlan {
  /** 节流间隔毫秒（100-250） */
  intervalMs: number;
  /** 同键合并，窗口到期只发最后一次 */
  key: string;
  /** 终态立即发送，并先冲刷同键积压 */
  immediate?: boolean;
}

/** 按载荷推导节流计划；返回 null 表示不节流 */
export type BroadcastThrottleResolver = (args: readonly unknown[]) => BroadcastThrottlePlan | null;

/** 工作区文件导入进度通道（与 transferProgressPush 使用同一通道名） */
const WORKSPACE_TRANSFER_PROGRESS_CHANNEL = 'yuna-shell:workspaceTransferProgress';

/** aria2 监控中属于进度/增量的高频事件类型 */
const ARIA2_PROGRESS_EVENT_TYPES: ReadonlySet<string> = new Set<string>([
  'task-updated',
  'stats-updated',
  'activity-updated',
  'transfer-stats-updated',
  'tracker-sync',
  'nat-changed',
]);

/** 按作用域分组的通道策略表 */
const policiesByScope: Map<BroadcastScope, Map<string, BroadcastThrottleResolver>> = new Map();

/** 注册一条通道节流策略 */
export function registerBroadcastThrottle(
  scope: BroadcastScope,
  channel: string,
  resolver: BroadcastThrottleResolver,
): void {
  // info 懒创建作用域策略表
  let policies = policiesByScope.get(scope);
  if (!policies) {
    policies = new Map<string, BroadcastThrottleResolver>();
    policiesByScope.set(scope, policies);
  }
  policies.set(channel, resolver);
}

/** 解析通道节流计划；未注册返回 null */
export function resolveBroadcastThrottle(
  scope: BroadcastScope,
  channel: string,
  args: readonly unknown[],
): BroadcastThrottlePlan | null {
  // info 查作用域策略
  const resolver = policiesByScope.get(scope)?.get(channel);
  if (!resolver) {
    return null;
  }
  return resolver(args);
}

/** 工作区导入进度：按传输 id 合并，done 阶段立即收尾 */
const resolveWorkspaceTransferThrottle: BroadcastThrottleResolver = (args) => {
  // info 读取进度载荷
  const payload = args[0] as { id?: unknown; phase?: unknown } | undefined;
  if (!payload || typeof payload.id !== 'string') {
    return null;
  }
  return {
    intervalMs: 150,
    key: `workspace-transfer:${payload.id}`,
    immediate: payload.phase === 'done',
  };
};

/** 桌面快捷方式扫描进度：状态快照按单键合并 */
const resolveDesktopLnkScanThrottle: BroadcastThrottleResolver = () => ({
  intervalMs: 150,
  key: 'desktop-lnk-scan',
});

/** aria2 监控进度：按事件类型合并，非进度事件立即发送 */
const resolveAria2MonitorThrottle: BroadcastThrottleResolver = (args) => {
  // info 读取事件类型
  const payload = args[0] as { type?: unknown } | undefined;
  const type = payload && typeof payload.type === 'string' ? payload.type : '';
  if (!ARIA2_PROGRESS_EVENT_TYPES.has(type)) {
    return null;
  }
  return { intervalMs: 200, key: `aria2-monitor:${type}` };
};

// info IDE 独立窗口：文件导入进度
registerBroadcastThrottle('yuna', WORKSPACE_TRANSFER_PROGRESS_CHANNEL, resolveWorkspaceTransferThrottle);
// info 全局窗口：桌面扫描进度（部分测试桩缺少该常量时跳过注册）
if (IpcMainKey.DesktopLnkScanProgress) {
  registerBroadcastThrottle('global', IpcMainKey.DesktopLnkScanProgress, resolveDesktopLnkScanThrottle);
}
// info 全局窗口：下载/任务监控进度（部分测试桩缺少该常量时跳过注册）
if (IpcMainKey.Aria2MonitorEvent) {
  registerBroadcastThrottle('global', IpcMainKey.Aria2MonitorEvent, resolveAria2MonitorThrottle);
}
