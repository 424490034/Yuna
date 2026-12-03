/**
 * Harness 挂起交互门轮询：对 orchestrator + worker 线程复用 IDE 的 chat:pendingInteractions 快照
 * 数据按 threadId 轮询聚合；门解决（提交/超时）后快照自然消失，无需本地状态
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { YunaShellAPI } from '../../yuna/types/yunaShell';
import type { AgentUserInputRequest } from '../../yuna/types/agentSessionTypes';
import type { PlanQuestion } from '../../yuna/utils/planParser';

/** 挂起交互门快照条目（与主进程 agentInteractionCore.PendingInteractionSnapshot 形状一致） */
export type HarnessGateSnapshot =
  | { kind: 'tool_approval'; id: string; threadId: string; createdAt: number; request: { approvalId: string; toolName: string; command?: string; path?: string }; agentId?: string; interrupted?: boolean; interruptedReason?: string }
  | { kind: 'user_input'; id: string; threadId: string; createdAt: number; request: AgentUserInputRequest; interrupted?: boolean; interruptedReason?: string }
  | { kind: 'plan_question'; id: string; threadId: string; createdAt: number; request: { requestId: string; question: PlanQuestion }; interrupted?: boolean; interruptedReason?: string }
  | { kind: 'mistake_limit'; id: string; threadId: string; createdAt: number; request: { recoveryId: string; consecutiveFailures: number; threshold: number }; interrupted?: boolean; interruptedReason?: string }
  | { kind: 'first_chunk_gate'; id: string; threadId: string; createdAt: number; request: { gateId: string; warnMs: number; terminateMs: number }; interrupted?: boolean; interruptedReason?: string };

/** 轮询间隔（毫秒）：与事件轮询同量级，门出现/消失及时可见 */
const GATES_POLL_MS = 2_000;

/** 页面隐藏时的轮询退避（毫秒） */
const HIDDEN_POLL_MS = 6_000;

/** 轮询单飞标记类型 */
interface PollState {
  /** 是否在飞 */
  inFlight: boolean;
}

/**
 * 拉取多个线程的挂起交互门。
 * @param shell shell 通道
 * @param threadIds 需要轮询的线程 id（orchestrator + worker）
 * @returns 按线程聚合的门条目列表
 */
export function useHarnessGates(
  shell: YunaShellAPI | undefined,
  threadIds: string[],
): { gates: HarnessGateSnapshot[]; refresh: () => void } {
  /** 门快照（threadId → 条目数组） */
  const [gates, setGates] = useState<HarnessGateSnapshot[]>([]);
  /** 线程 id 稳定键（排序后拼接，避免数组身份变化重启轮询） */
  const threadKey = threadIds.slice().sort().join('|');
  /** 线程键 ref（轮询闭包读取） */
  const threadKeyRef = useRef(threadKey);
  threadKeyRef.current = threadKey;
  /** 单飞标记 */
  const pollRef = useRef<PollState>({ inFlight: false });

  /** 拉一轮全部门快照 */
  const refresh = useCallback(async () => {
    if (!shell || pollRef.current.inFlight) {
      return;
    }
    pollRef.current.inFlight = true;
    try {
      const ids = threadKeyRef.current.split('|').filter(Boolean);
      const results = await Promise.all(
        ids.map(async (id) => {
          try {
            const r = (await shell.invoke('chat:pendingInteractions', id)) as {
              ok?: boolean;
              items?: HarnessGateSnapshot[];
            } | null;
            return Array.isArray(r?.items) ? (r?.items as HarnessGateSnapshot[]) : [];
          } catch {
            return [];
          }
        }),
      );
      setGates(results.flat());
    } finally {
      pollRef.current.inFlight = false;
    }
  }, [shell]);

  // info 提交后立即拉一轮（供门卡 onRefresh）
  const refreshNow = useCallback(() => {
    void refresh();
  }, [refresh]);

  // info 线程集合或 shell 变化立即刷新
  useEffect(() => {
    void refresh();
  }, [refresh, threadKey]);

  // info 固定轮询：页面隐藏时退避，恢复可见立即拉
  useEffect(() => {
    if (!shell || threadIds.length === 0) {
      setGates([]);
      return;
    }
    /** 计时器 */
    let timer: ReturnType<typeof setInterval> | null = null;
    /** 页面可见性变化处理 */
    const onVisible = (): void => {
      if (document.visibilityState === 'visible') {
        void refresh();
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    timer = setInterval(() => {
      if (document.visibilityState === 'hidden') {
        return;
      }
      void refresh();
    }, document.visibilityState === 'hidden' ? HIDDEN_POLL_MS : GATES_POLL_MS);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      if (timer) {
        clearInterval(timer);
      }
    };
  }, [shell, threadKey, threadIds.length, refresh]);

  return { gates, refresh: refreshNow };
}
