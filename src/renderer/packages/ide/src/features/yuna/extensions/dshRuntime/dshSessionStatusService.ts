/** 官方 uiSession.sessionStatus 的统一状态表，数据来自 IDE retained 会话目录。 */

import { createSnapshotStore, type ObservableSnapshot } from '../../../../../../agent-chat/src/extensions/dshRuntime/dshClientStoreBridge';
import { dshRetainedSessionService } from '../../../../../../agent-chat/src/extensions/dshRuntime/sessions/dshRetainedSessionService';
import { dshUiSessionPendingInteractions } from './dshUiSessionPendingService';

export interface DshSessionStatus {
  readonly running: boolean | undefined;
  readonly pendingInteraction: unknown;
  readonly completionUnread: boolean;
  readonly completionFailed: boolean;
}

/** 同一渲染源跨窗口共享的未读记录。键版本化，避免后续格式变化误读旧数据。 */
const LOCAL_UNREAD_STORAGE_KEY = 'yuan.dsh.sessionStatus.unread.v1';

/** 读取可用的 Web Storage；隐私模式或测试环境访问失败时退化为内存态。 */
function getLocalStorage(): Storage | undefined {
  try {
    const candidate = globalThis.localStorage;
    return candidate && typeof candidate.getItem === 'function' ? candidate : undefined;
  } catch {
    return undefined;
  }
}

/** 解析持久化数组，只接受去重后的非空字符串。 */
function readStoredUnread(raw: string | null): Set<string> {
  if (!raw) return new Set();
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((value): value is string => typeof value === 'string' && value.length > 0));
  } catch {
    return new Set();
  }
}

/** 写入未读集合；存储不可用不应破坏官方 mark 的本地语义。 */
function persistLocalUnread(): void {
  const storage = getLocalStorage();
  if (!storage) return;
  try {
    if (localUnread.size === 0) storage.removeItem(LOCAL_UNREAD_STORAGE_KEY);
    else storage.setItem(LOCAL_UNREAD_STORAGE_KEY, JSON.stringify([...localUnread]));
  } catch {
    // info 配额/权限失败时保持当前窗口内存态，后续 refresh 仍可正常工作。
  }
}

const localUnread = readStoredUnread(getLocalStorage()?.getItem(LOCAL_UNREAD_STORAGE_KEY) ?? null);
/** IDE 后台回复未读集合（AppMainWorkspace 同步；与官方 mark 合并为 completionUnread）。 */
let ideUnread: ReadonlySet<string> = new Set();
const state = createSnapshotStore<ReadonlyMap<string, DshSessionStatus>>(new Map(), { flush: 'sync' });

function refresh(): void {
  const list = dshRetainedSessionService.list.getSnapshot();
  if (list.phase === 'ready') {
    let pruned = false;
    for (const id of localUnread) {
      if (!list.byId[id]) {
        localUnread.delete(id);
        pruned = true;
      }
    }
    if (pruned) persistLocalUnread();
  }
  const pending = dshUiSessionPendingInteractions.getSnapshot();
  const next = new Map<string, DshSessionStatus>();
  for (const id of list.ids) {
    const row = list.byId[id];
    if (!row) continue;
    const completionUnread = localUnread.has(id) || ideUnread.has(id);
    next.set(id, {
      running: row.running,
      pendingInteraction: pending.get(id),
      completionUnread,
      completionFailed: completionUnread && row.turnStatus === 'error',
    });
  }
  const previous = state.getSnapshot();
  if (previous.size === next.size) {
    let equal = true;
    for (const [id, value] of next) {
      const prior = previous.get(id);
      if (
        !prior
        || prior.running !== value.running
        || prior.completionUnread !== value.completionUnread
        || prior.completionFailed !== value.completionFailed
        || prior.pendingInteraction !== value.pendingInteraction
      ) {
        equal = false;
        break;
      }
    }
    if (equal) return;
  }
  state.set(next);
}

dshRetainedSessionService.list.subscribe(refresh);
dshUiSessionPendingInteractions.subscribe(refresh);

/** storage 事件携带的未读集合立即替换当前窗口的本地记录。 */
function syncFromStorageEvent(event: StorageEvent): void {
  if (event.key !== LOCAL_UNREAD_STORAGE_KEY) return;
  const next = readStoredUnread(event.newValue);
  localUnread.clear();
  for (const id of next) localUnread.add(id);
  refresh();
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('storage', syncFromStorageEvent);
}
refresh();

const readingReady: ObservableSnapshot<boolean> = {
  getSnapshot: () => true,
  subscribe: () => () => undefined,
};

export const dshSessionStatusService = {
  getSnapshot: state.getSnapshot,
  subscribe: state.subscribe,
  readingReady,
  async mark(sessionId: string, unread: boolean): Promise<void> {
    if (!dshRetainedSessionService.list.getSnapshot().byId[sessionId]) {
      throw new Error(`unknown session: ${sessionId}`);
    }
    if (unread) localUnread.add(sessionId);
    else localUnread.delete(sessionId);
    persistLocalUnread();
    refresh();
  },
  /** IDE 同步后台回复未读集合（与官方 mark 合并，驱动 completionUnread）。 */
  syncIdeUnread(ids: ReadonlySet<string>): void {
    if (ids === ideUnread) return;
    ideUnread = new Set(ids);
    refresh();
  },
};
