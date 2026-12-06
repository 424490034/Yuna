/**
 * pluginBuildApprovalGate — 安装期构建放行的挂起与恢复（进程内）。
 *
 * 语义：
 *   - 安装任务在检出构建脚本且用户未表态时，调用 `requestPluginBuildApproval` 挂起；
 *   - 渲染层确认卡经 RPC 调 `resolvePluginBuildApproval` 唤醒，任务继续；
 *   - 任务被取消或进程退出时挂起项按「拒绝」回收，避免任务悬挂。
 *
 * 该模块只维护挂起状态，不执行任何命令。
 */

/** 构建放行请求（展示给用户的证据） */
export interface PluginBuildApprovalAsk {
  /** 插件展示名 */
  pluginName: string;
  /** 会执行代码的脚本（名称 + 命令） */
  scripts: Array<{ name: string; command: string }>;
}

/** 用户决策 */
export interface PluginBuildApprovalAnswer {
  /** 是否允许执行构建脚本 */
  decision: 'allow' | 'deny';
  /** 是否记住该插件的选择 */
  remember: boolean;
}

/** 挂起项 */
interface PendingApproval {
  /** 请求证据 */
  ask: PluginBuildApprovalAsk;
  /** 唤醒回调 */
  resolve: (answer: PluginBuildApprovalAnswer) => void;
}

/** 任务 id → 挂起项 */
const pending = new Map<string, PendingApproval>();

/**
 * 挂起安装任务等待用户放行决策
 *
 * @param jobId 安装任务 id
 * @param ask 请求证据
 * @returns 用户决策；任务被取消时回落为拒绝且不记住
 */
export function requestPluginBuildApproval(
  jobId: string,
  ask: PluginBuildApprovalAsk,
): Promise<PluginBuildApprovalAnswer> {
  return new Promise((resolve) => {
    pending.set(jobId, { ask, resolve });
  });
}

/**
 * 唤醒挂起的安装任务
 *
 * @param jobId 安装任务 id
 * @param decision 用户决策
 * @param remember 是否记住选择
 * @returns 是否存在挂起项（不存在表示任务已取消或已恢复）
 */
export function resolvePluginBuildApproval(
  jobId: string,
  decision: 'allow' | 'deny',
  remember: boolean,
): boolean {
  const item = pending.get(jobId);
  if (!item) {
    return false;
  }
  pending.delete(jobId);
  item.resolve({ decision, remember });
  return true;
}

/**
 * 按拒绝回收挂起项（任务取消/失败时调用，保证任务不悬挂）
 *
 * @param jobId 安装任务 id
 * @returns 是否确有挂起项被回收
 */
export function abortPluginBuildApproval(jobId: string): boolean {
  const item = pending.get(jobId);
  if (!item) {
    return false;
  }
  pending.delete(jobId);
  item.resolve({ decision: 'deny', remember: false });
  return true;
}

/**
 * 读取挂起中的放行请求（安装任务查询接口据此渲染确认卡）
 *
 * @param jobId 安装任务 id
 * @returns 请求证据；无挂起时 null
 */
export function readPendingPluginBuildApproval(jobId: string): PluginBuildApprovalAsk | null {
  const item = pending.get(jobId);
  return item ? { pluginName: item.ask.pluginName, scripts: [...item.ask.scripts] } : null;
}

/** 测试用：清空全部挂起项（按拒绝回收） */
export function resetPluginBuildApprovalsForTest(): void {
  for (const [jobId] of pending) {
    abortPluginBuildApproval(jobId);
  }
  pending.clear();
}
