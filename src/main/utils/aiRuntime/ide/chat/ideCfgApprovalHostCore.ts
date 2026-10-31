// info cfg 写审批宿主：三态等待器（once/session/deny/timeout）+ 宿主装配 + 应用后广播
import type { CfgApproval, CfgChangeRequest } from './ideCfgApprovalCore';
import { setCfgApprovalHost } from './ideCfgApprovalCore';
import { broadcastYunaSettingsChanged } from '../../../routerWin/ide/yunaAppWindow';

// info 审批事件载荷（经 chat 事件通道下发渲染层）
export interface CfgApprovalRequestEvent {
  // info 审批 id（回执关联键）
  approvalId: string;
  // info 设置项点分 id
  path: string;
  // info 原值（已格式化）
  previous: string;
  // info 新值（已格式化）
  value: string;
  // info 是否持久化
  save: boolean;
  // info 更高优先级层提示
  shadowedBy?: string;
}

// info 挂起等待器形状
interface PendingCfgApproval {
  // info 线程 id
  threadId: string;
  // info 结算（幂等：已结算后标记移除）
  settle: (decision: CfgApproval) => void;
}

// info 审批等待器注册表：approvalId → 挂起项
const waiters = new Map<string, PendingCfgApproval>();

// info 审批 id 序号
let waitCfgApprovalSeq = 0;

// info 发起 cfg 审批等待（用户响应/中止/超时后 resolve）
export function waitCfgApproval(params: {
  // info 线程 id
  threadId: string;
  // info 轮次中止信号（中止按 deny 结算，与「关闭弹窗即拒绝」语义一致）
  signal: AbortSignal;
  // info 事件发射（渲染层审批卡数据源）
  emit: (event: CfgApprovalRequestEvent) => void;
  // info 变更请求
  request: CfgChangeRequest;
  // info 决策超时窗口（毫秒；>0 启用，超时按 timeout 结算）
  decisionTimeoutMs?: number;
}): Promise<CfgApproval> {
  const approvalId = `cfg-${params.threadId}-${waitCfgApprovalSeq++}`;
  return new Promise<CfgApproval>((resolve) => {
    // info 已中止轮次不再下发审批载荷（防悬空审批卡）
    if (params.signal.aborted) {
      resolve('deny');
      return;
    }
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const settle = (decision: CfgApproval): void => {
      if (settled) {
        return;
      }
      settled = true;
      waiters.delete(approvalId);
      params.signal.removeEventListener('abort', onAbort);
      if (timer) {
        clearTimeout(timer);
      }
      resolve(decision);
    };
    const onAbort = (): void => settle('deny');
    params.signal.addEventListener('abort', onAbort, { once: true });
    if (params.decisionTimeoutMs && params.decisionTimeoutMs > 0) {
      timer = setTimeout(() => settle('timeout'), params.decisionTimeoutMs);
    }
    waiters.set(approvalId, { threadId: params.threadId, settle });
    params.emit({
      approvalId,
      path: params.request.path,
      previous: params.request.previous,
      value: params.request.value,
      save: params.request.save,
      ...(params.request.shadowedBy ? { shadowedBy: params.request.shadowedBy } : {}),
    });
  });
}

// info 由 RPC 通道结算 cfg 审批（无对应等待器时返回 false）
export function resolveCfgApproval(approvalId: string, decision: CfgApproval): boolean {
  const entry = waiters.get(approvalId);
  if (!entry) {
    return false;
  }
  entry.settle(decision);
  return true;
}

// info 待审批快照（测试/审计用）
export function listPendingCfgApprovals(): string[] {
  return [...waiters.keys()];
}

// info 装配 cfg 审批宿主（有交互 UI 且非子代理的轮次调用）
export function installCfgApprovalHost(params: {
  // info 线程 id
  threadId: string;
  // info 轮次中止信号
  signal: AbortSignal;
  // info 事件发射（渲染层审批卡数据源）
  emit: (event: CfgApprovalRequestEvent) => void;
  // info 决策超时窗口（毫秒）
  decisionTimeoutMs?: number;
}): void {
  setCfgApprovalHost({
    approve: (request, options) =>
      waitCfgApproval({
        threadId: params.threadId,
        signal: options?.signal ?? params.signal,
        emit: params.emit,
        request,
        ...(params.decisionTimeoutMs ? { decisionTimeoutMs: params.decisionTimeoutMs } : {}),
      }),
    // info 应用后广播变更路径（渲染层设置面板重取回显）
    applied: (change) => broadcastYunaSettingsChanged(change.path),
  });
}

// info 卸载 cfg 审批宿主（无交互/子代理会话或会话销毁）
export function uninstallCfgApprovalHost(): void {
  setCfgApprovalHost(null);
}

// info 清空审批状态（测试用）
export function resetCfgApprovalHostForTests(): void {
  waiters.clear();
  waitCfgApprovalSeq = 0;
  setCfgApprovalHost(null);
}
