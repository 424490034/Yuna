/**
 * 归档集仅作为 DSH 工作区快照的只读投影，渲染层通过它派生筛选与行状态。
 */

import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { getDshWorkspacesHostService } from '../../../../../agent-chat/src/extensions/dshRuntime/dshWorkspaceHostAdapter';

/**
 * 订阅并返回主进程持久化的归档会话集合。
 * @returns 归档会话 id 只读集合；快照变化时返回新集合
 */
export function useDshArchivedSessionIds(): ReadonlySet<string> {
  /** 工作区服务单例；首次访问会触发一次快照拉取 */
  const service = useMemo(() => getDshWorkspacesHostService(), []);
  const subscribe = useCallback(
    (listener: () => void) => service.list.subscribe(listener),
    [service],
  );
  const getSnapshot = useCallback(() => service.list.getSnapshot(), [service]);
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return useMemo(() => new Set(snapshot.archivedSessionIds), [snapshot]);
}
