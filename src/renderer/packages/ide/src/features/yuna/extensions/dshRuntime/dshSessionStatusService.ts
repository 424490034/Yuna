/** 官方 uiSession.sessionStatus 的统一状态表，数据来自 IDE retained 会话目录。 */

import { createSnapshotStore, type ObservableSnapshot } from './dshClientStoreBridge';
import { dshRetainedSessionService } from './sessions/dshRetainedSessionService';
import { dshUiSessionPendingInteractions } from './dshUiSessionPendingService';

export interface DshSessionStatus {
  readonly running: boolean | undefined;
  readonly pendingInteraction: unknown;
  readonly completionUnread: boolean;
  readonly completionFailed: boolean;
}

const localUnread = new Set<string>();
/** IDE 后台回复未读集合（AppMainWorkspace 同步；与官方 mark 合并为 completionUnread）。 */
let ideUnread: ReadonlySet<string> = new Set();
const state = createSnapshotStore<ReadonlyMap<string, DshSessionStatus>>(new Map(), { flush: 'sync' });

function refresh(): void {
  const list = dshRetainedSessionService.list.getSnapshot();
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
    refresh();
  },
  /** IDE 同步后台回复未读集合（与官方 mark 合并，驱动 completionUnread）。 */
  syncIdeUnread(ids: ReadonlySet<string>): void {
    if (ids === ideUnread) return;
    ideUnread = new Set(ids);
    refresh();
  },
};
