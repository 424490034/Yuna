// info 托管进程状态订阅（渲染层）
// info 主进程在状态跃迁时广播（IpcMainKey.ManagedToolStatusChanged），
// info 渲染层订阅后即时刷新，取代定时轮询

import { useEffect, useRef, useState } from 'react';

import { IpcMainKey } from '../../../../../../../../main/consts';
import type {
  ManagedToolStatus,
  ManagedToolStatusState,
} from '../../../../../../../../shared/types/codeCli';

// info 托管进程标识（与主进程广播载荷一致）
export type ManagedToolKind = 'deepseek-harness' | 'hermes-dashboard';

// info 广播载荷
interface ManagedToolStatusPayload {
  tool: ManagedToolKind;
  state: ManagedToolStatusState;
}

// info 控制器入参
interface UseManagedToolStatusOptions {
  // info 目标托管进程
  tool: ManagedToolKind;
  // info 是否启用订阅（非目标工具时不订阅）
  enabled: boolean;
}

/**
 * 订阅托管进程状态。
 * 返回当前状态快照；主进程未广播过状态时返回初始态（stopped）。
 */
export function useManagedToolStatus({
  tool,
  enabled,
}: UseManagedToolStatusOptions): ManagedToolStatusState {
  // info 状态快照
  const [state, setState] = useState<ManagedToolStatusState>({ status: 'stopped' });
  // info 目标工具以 ref 持有：订阅回调不因工具切换重建
  const toolRef = useRef(tool);
  toolRef.current = tool;

  // info 订阅主进程状态广播
  useEffect(() => {
    if (!enabled) return;
    const unsubscribe = window.electron?.ipcRenderer.on(
      IpcMainKey.ManagedToolStatusChanged,
      (payload: unknown) => {
        const event = payload as ManagedToolStatusPayload;
        if (event?.tool !== toolRef.current) return;
        setState(event.state);
      },
    );
    return () => unsubscribe?.();
  }, [enabled]);

  // info 工具切换时重置为初始态（避免上一个工具的状态串味）
  useEffect(() => {
    setState({ status: 'stopped' });
  }, [tool]);

  return state;
}

// info 状态是否为运行中
export function isManagedToolRunning(state: ManagedToolStatusState): boolean {
  return state.status === 'running';
}

// info 状态是否为启动中
export function isManagedToolStarting(state: ManagedToolStatusState): boolean {
  return state.status === 'starting';
}

// info 状态类型导出（供外部引用）
export type { ManagedToolStatus, ManagedToolStatusState };
