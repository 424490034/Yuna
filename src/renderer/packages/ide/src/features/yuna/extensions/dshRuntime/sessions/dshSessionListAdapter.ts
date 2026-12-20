/** 将 IDE 线程目录投影为官方 sessions.list 快照，并保留旧版消费字段。 */
import { createSnapshotStore, type SnapshotStore } from '../dshClientStoreBridge';
import type {
  DshIdeSessionCatalog, DshSessionListState, DshSessionRetainInfo, DshSessionSummary,
} from './dshSessionScopeTypes';

/** 创建空清单 store；phase 直到 IDE 首次同步后才变为 ready。 */
export function createDshSessionListStore(): SnapshotStore<DshSessionListState> {
  return createSnapshotStore<DshSessionListState>({
    ids: [], byId: {}, phase: 'pending', projectionsBySession: {}, current: undefined, items: [],
  });
}

/** 将 IDE 条目投影为不可变官方清单；引用计数由当前 generation 实时读取。 */
export function projectDshSessionList(
  previous: DshSessionListState,
  catalog: DshIdeSessionCatalog,
  readRetainInfo: (sessionId: string) => DshSessionRetainInfo,
): DshSessionListState {
  const ids: string[] = [];
  const byId: Record<string, DshSessionSummary> = {};
  const projectionsBySession: Record<string, unknown> = { ...previous.projectionsBySession };
  for (const entry of catalog.entries) {
    if (entry.id.length === 0 || byId[entry.id] !== undefined) continue;
    ids.push(entry.id);
    if (entry.projectionValues !== undefined) {
      projectionsBySession[entry.id] = { state: 'ready', values: entry.projectionValues };
    }
    byId[entry.id] = {
      id: entry.id,
      displayTitle: entry.title?.trim() || entry.id,
      ...(entry.title === undefined ? {} : { title: entry.title }),
      ...(entry.cwd === undefined ? {} : { cwd: entry.cwd }),
      running: entry.running === true,
      retainedBy: readRetainInfo(entry.id).retainedBy,
      blank: entry.blank === true,
      updatedAt: entry.updatedAt ?? 0,
      ...(entry.projectionValues === undefined ? {} : { projectionValues: entry.projectionValues }),
      ...(entry.turnStatus === undefined ? {} : { turnStatus: entry.turnStatus }),
    };
  }
  const items = ids.map(id => byId[id]).filter((item): item is DshSessionSummary => item !== undefined);
  const current = catalog.currentId === undefined ? undefined : { id: catalog.currentId };
  return {
    ids, byId, phase: 'ready', projectionsBySession, current, items,
  };
}

/** 在同一对象引用上更新 retainedBy，避免目录刷新覆盖本地引用计数。 */
export function withRetainedBy(
  state: DshSessionListState,
  sessionId: string,
  retainInfo: DshSessionRetainInfo,
): DshSessionListState {
  const row = state.byId[sessionId];
  if (row === undefined || sameRetainedBy(row.retainedBy, retainInfo.retainedBy)) return state;
  const nextRow = { ...row, retainedBy: retainInfo.retainedBy };
  return {
    ...state,
    byId: { ...state.byId, [sessionId]: nextRow },
    items: state.items.map(item => item.id === sessionId ? nextRow : item),
  };
}

/** 比较两个引用来源计数对象是否完全一致。 */
function sameRetainedBy(
  left: Readonly<Partial<Record<string, number>>>,
  right: Readonly<Partial<Record<string, number>>>,
): boolean {
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  return leftKeys.length === rightKeys.length && leftKeys.every(key => left[key] === right[key]);
}
