/**
 * 会话（线程）变更跨窗口广播。
 *
 * 背景：会话列表有两套数据源——当前工作区主列表（threads:listLight）与 agent 侧栏
 * 分组列表（threads:listAgentSidebar）。删除/重命名/置顶等写操作过去只在发起窗口内
 * 主动 refreshThreads，侧栏分组与其它窗口的列表不失效，表现为「点了没反应，重开窗口才生效」。
 *
 * 此处统一在写入口广播一次变更，渲染层按窗口身份过滤后各自刷新：
 * - 发起窗口（sourceWinId 相同）依赖自身既有刷新链，忽略广播避免重复拉取；
 * - 其它窗口与侧栏分组据此增量刷新。
 */

import { broadcastToYunaWindows } from '../../../routerWin/ide/yunaAppWindow';

/** 会话变更广播通道（与渲染层 subscribeThreadsChanged 同口径，两处改动必须同步） */
export const THREADS_CHANGED_CHANNEL = 'yuna-shell:threadsChanged';

/** 会话变更原因：区分删行与整表更新的消费方处理 */
export type ThreadsChangedReason =
  | 'created'
  | 'renamed'
  | 'deleted'
  | 'pinned'
  | 'model';

/** 会话变更广播载荷 */
export type ThreadsChangedPayload = {
  /** 变更原因 */
  reason: ThreadsChangedReason;
  /** 受影响线程 id（created/deleted/renamed 必带） */
  threadId?: string;
  /** 受影响线程归属工作区身份键（缺省表示不限定，消费方全量刷新） */
  workspaceRoot?: string | null;
  /** 发起窗口 id：发起窗口自身已有刷新链，收到同口径广播时忽略 */
  sourceWinId?: string;
};

/**
 * 广播会话变更
 * @param payload 变更原因、线程 id、归属工作区与发起窗口 id
 */
export function broadcastThreadsChanged(payload: ThreadsChangedPayload): void {
  // info 广播是尽力而为：无窗口宿主或测试替身缺少广播能力时不阻断会话流程
  if (typeof broadcastToYunaWindows !== 'function') {
    return;
  }
  broadcastToYunaWindows(THREADS_CHANGED_CHANNEL, payload);
}
