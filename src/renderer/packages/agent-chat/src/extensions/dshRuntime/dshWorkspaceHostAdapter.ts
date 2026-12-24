/**
 * DSH 官方工作区 Controller Client 契约到 IDE 主进程工作区服务的适配层。
 *
 * 主进程保存跨窗口权威状态；这里只维护官方 WorkspaceSnapshot 投影与命令面。
 * 所有 RPC 串行执行，避免快照读取和 mutation 回包乱序覆盖较新的状态。
 */

import { createSnapshotStore, type ObservableSnapshot, type SnapshotStore } from './dshClientStoreBridge';
import { DshRemoteError } from './dshRemoteError';

export interface DshWorkspaceView {
  readonly workspaceId: string;
  readonly path: string;
  readonly title: string;
  readonly sessionIds: readonly string[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface DshWorkspaceSnapshot {
  readonly items: readonly DshWorkspaceView[];
  readonly archivedSessionIds: readonly string[];
  readonly pinnedSessionIds: readonly string[];
  readonly state: 'idle' | 'loading' | 'error';
  readonly phase: 'pending' | 'ready';
  readonly error: DshRemoteFailure | null;
}

export interface DshRemoteFailure {
  readonly code: string;
  readonly message: string;
  readonly details?: unknown;
}

export interface DshDirectoryEntry {
  readonly name: string;
  readonly path: string;
  readonly hidden: boolean;
}

export interface DshDirectoryListing {
  readonly path: string;
  readonly home: string;
  readonly crumbs: readonly DshDirectoryEntry[];
  readonly entries: readonly DshDirectoryEntry[];
  readonly truncated: boolean;
}

export class DshWorkspaceCreateError extends Error {
  override readonly name = 'WorkspaceCreateError';

  constructor(readonly rpcError: DshRemoteFailure) {
    super(`workspace create failed: ${rpcError.code}: ${rpcError.message}`);
  }
}

export class DshWorkspaceArchiveError extends Error {
  override readonly name = 'WorkspaceArchiveError';

  constructor(readonly rpcError: DshRemoteFailure) {
    super(`workspace session archive failed: ${rpcError.code}: ${rpcError.message}`);
  }
}

export interface DshWorkspacesHostService {
  readonly list: ObservableSnapshot<DshWorkspaceSnapshot>;
  create(input: { path: string }): Promise<DshWorkspaceView>;
  initializeDefault(signal?: AbortSignal): Promise<DshWorkspaceView | undefined>;
  rename(workspaceId: string, title: string): Promise<DshWorkspaceView>;
  delete(workspaceId: string): Promise<void>;
  insertBefore(workspaceId: string, beforeWorkspaceId?: string): Promise<void>;
  archiveSession(sessionId: string, options?: { readonly stopActivity?: boolean }): Promise<void>;
  unarchiveSession(sessionId: string): Promise<void>;
  archiveAllSessions(workspaceId: string): Promise<readonly string[]>;
  pinSession(sessionId: string): Promise<void>;
  unpinSession(sessionId: string): Promise<void>;
  insertSessionBefore(workspaceId: string, sessionId: string, beforeSessionId?: string): Promise<DshWorkspaceView>;
  refresh(): Promise<DshWorkspaceSnapshot>;
}

type RpcRecord = Record<string, unknown>;

function isRecord(value: unknown): value is RpcRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stringValue(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.flatMap((item) => (typeof item === 'string' && item ? [item] : []))
    : [];
}

function remoteFailure(error: unknown): DshRemoteFailure {
  if (error instanceof DshRemoteError) {
    return { code: error.code, message: error.message, details: error.details };
  }
  if (isRecord(error)) {
    const code = stringValue(error.code) ?? 'gateway/internal';
    const message = stringValue(error.message) ?? code;
    return { code, message, details: error.details };
  }
  return {
    code: 'gateway/internal',
    message: error instanceof Error ? error.message : String(error),
  };
}

function asRemoteError(error: unknown): DshRemoteError {
  const failure = remoteFailure(error);
  return new DshRemoteError(failure.code, failure.message, failure.details);
}

function parseWorkspace(value: unknown): DshWorkspaceView {
  if (!isRecord(value)) {
    throw new DshRemoteError('gateway/internal', 'workspace RPC returned an invalid workspace');
  }
  const workspaceId = stringValue(value.workspaceId);
  const workspacePath = stringValue(value.path);
  const title = stringValue(value.title);
  const createdAt = stringValue(value.createdAt);
  const updatedAt = stringValue(value.updatedAt);
  if (!workspaceId || !workspacePath || !title || !createdAt || !updatedAt) {
    throw new DshRemoteError('gateway/internal', 'workspace RPC returned an incomplete workspace');
  }
  return {
    workspaceId,
    path: workspacePath,
    title,
    sessionIds: stringList(value.sessionIds),
    createdAt,
    updatedAt,
  };
}

function parseSnapshot(value: unknown): DshWorkspaceSnapshot {
  if (!isRecord(value) || value.ok !== true) {
    throw new DshRemoteError('gateway/internal', 'workspace snapshot RPC returned an invalid result');
  }
  return {
    items: Array.isArray(value.items) ? value.items.map(parseWorkspace) : [],
    archivedSessionIds: stringList(value.archivedSessionIds),
    pinnedSessionIds: stringList(value.pinnedSessionIds),
    state: value.state === 'loading' || value.state === 'error' ? value.state : 'idle',
    phase: value.phase === 'pending' ? 'pending' : 'ready',
    error: isRecord(value.error) ? remoteFailure(value.error) : null,
  };
}

function errorResult(value: unknown): DshRemoteError | undefined {
  if (!isRecord(value) || value.ok !== false) {
    return undefined;
  }
  const code = stringValue(value.error) ?? 'gateway/internal';
  const message = stringValue(value.message) ?? code;
  return new DshRemoteError(code, message, value.details);
}

async function invokeWorkspaceRpc(channel: string, ...args: unknown[]): Promise<RpcRecord> {
  const shell = typeof window === 'undefined' ? undefined : window.yunaShell;
  if (!shell) {
    throw new DshRemoteError('gateway/unavailable', 'IDE shell is unavailable');
  }
  let result: unknown;
  try {
    result = await shell.invoke(channel, ...args);
  } catch (error) {
    throw asRemoteError(error);
  }
  const failure = errorResult(result);
  if (failure) {
    throw failure;
  }
  if (!isRecord(result) || result.ok !== true) {
    throw new DshRemoteError('gateway/internal', `workspace RPC returned an invalid result: ${channel}`);
  }
  return result;
}

function replaceWorkspace(items: readonly DshWorkspaceView[], workspace: DshWorkspaceView): DshWorkspaceView[] {
  const index = items.findIndex((item) => item.workspaceId === workspace.workspaceId);
  if (index < 0) {
    return [...items, workspace];
  }
  return items.map((item) => (item.workspaceId === workspace.workspaceId ? workspace : item));
}

const emptySnapshot: DshWorkspaceSnapshot = {
  items: [],
  archivedSessionIds: [],
  pinnedSessionIds: [],
  state: 'loading',
  phase: 'pending',
  error: null,
};

class WorkspaceHostService implements DshWorkspacesHostService {
  readonly list: SnapshotStore<DshWorkspaceSnapshot> = createSnapshotStore(emptySnapshot, { flush: 'sync' });

  private operationTail: Promise<void> = Promise.resolve();
  private started = false;

  private enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.operationTail.then(operation, operation);
    this.operationTail = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  private patchSnapshot(
    update: (current: DshWorkspaceSnapshot) => DshWorkspaceSnapshot,
  ): void {
    this.list.set(update(this.list.getSnapshot()));
  }

  private installSnapshot = (snapshot: DshWorkspaceSnapshot): DshWorkspaceSnapshot => {
    this.list.set(snapshot);
    return snapshot;
  };

  private upsert(workspace: DshWorkspaceView): void {
    this.patchSnapshot((current) => ({
      ...current,
      items: replaceWorkspace(current.items, workspace),
      state: 'idle',
      phase: 'ready',
      error: null,
    }));
  }

  private async command(channel: string, ...args: unknown[]): Promise<RpcRecord> {
    try {
      return await invokeWorkspaceRpc(channel, ...args);
    } catch (error) {
      throw asRemoteError(error);
    }
  }

  start(): void {
    if (this.started) {
      return;
    }
    this.started = true;
    const shell = typeof window === 'undefined' ? undefined : window.yunaShell;
    shell?.subscribeThreadsChanged?.(() => {
      void this.refresh().catch(() => undefined);
    });
    shell?.subscribeChat?.((payload) => {
      if (payload && typeof payload === 'object'
        && (payload as { type?: unknown }).type === 'dsh_workspace_changed') {
        void this.refresh().catch(() => undefined);
      }
    });
    void this.refresh().catch(() => undefined);
  }

  refresh(): Promise<DshWorkspaceSnapshot> {
    return this.enqueue(async () => {
      const current = this.list.getSnapshot();
      if (current.phase === 'pending') {
        this.list.set({ ...current, state: 'loading' });
      }
      try {
        const snapshot = parseSnapshot(await invokeWorkspaceRpc('workspace:dshSnapshot'));
        return this.installSnapshot(snapshot);
      } catch (error) {
        const failure = remoteFailure(error);
        const failed = this.list.getSnapshot();
        this.list.set({ ...failed, state: 'error', error: failure });
        throw asRemoteError(error);
      }
    });
  }

  create(input: { path: string }): Promise<DshWorkspaceView> {
    return this.enqueue(async () => {
      let result: RpcRecord;
      try {
        result = await invokeWorkspaceRpc('workspace:dshCreate', input);
      } catch (error) {
        throw new DshWorkspaceCreateError(remoteFailure(error));
      }
      const workspace = parseWorkspace(result.workspace);
      this.upsert(workspace);
      return workspace;
    });
  }

  initializeDefault(signal?: AbortSignal): Promise<DshWorkspaceView | undefined> {
    if (signal?.aborted) {
      return Promise.reject(new DshRemoteError('gateway/cancelled', 'default workspace initialization cancelled'));
    }
    return this.enqueue(async () => {
      let result: RpcRecord;
      try {
        result = await invokeWorkspaceRpc('workspace:dshInitializeDefault');
      } catch (error) {
        throw new DshWorkspaceCreateError(remoteFailure(error));
      }
      if (signal?.aborted) {
        throw new DshRemoteError('gateway/cancelled', 'default workspace initialization cancelled');
      }
      if (result.workspace === undefined) {
        return undefined;
      }
      const workspace = parseWorkspace(result.workspace);
      this.upsert(workspace);
      return workspace;
    });
  }

  rename(workspaceId: string, title: string): Promise<DshWorkspaceView> {
    return this.enqueue(async () => {
      const result = await this.command('workspace:dshRename', { workspaceId, title });
      const workspace = parseWorkspace(result.workspace);
      this.upsert(workspace);
      return workspace;
    });
  }

  delete(workspaceId: string): Promise<void> {
    return this.enqueue(async () => {
      await this.command('workspace:dshDelete', { workspaceId });
      this.patchSnapshot((current) => ({
        ...current,
        items: current.items.filter((item) => item.workspaceId !== workspaceId),
      }));
    });
  }

  insertBefore(workspaceId: string, beforeWorkspaceId?: string): Promise<void> {
    return this.enqueue(async () => {
      const result = await this.command('workspace:dshInsertBefore', { workspaceId, beforeWorkspaceId });
      const order = stringList(result.workspaceIds);
      this.patchSnapshot((current) => {
        const byId = new Map(current.items.map((item) => [item.workspaceId, item]));
        const ordered = order.flatMap((id) => {
          const item = byId.get(id);
          return item ? [item] : [];
        });
        const included = new Set(ordered.map((item) => item.workspaceId));
        return {
          ...current,
          items: [...ordered, ...current.items.filter((item) => !included.has(item.workspaceId))],
        };
      });
    });
  }

  archiveSession(sessionId: string, options: { readonly stopActivity?: boolean } = {}): Promise<void> {
    return this.enqueue(async () => {
      let result: RpcRecord;
      try {
        result = await invokeWorkspaceRpc('workspace:dshArchiveSession', {
          sessionId,
          options: { stopActivity: options.stopActivity === true },
        });
      } catch (error) {
        throw new DshWorkspaceArchiveError(remoteFailure(error));
      }
      const archivedSessionIds = stringList(result.archivedSessionIds);
      this.patchSnapshot((current) => ({
        ...current,
        archivedSessionIds,
        pinnedSessionIds: current.pinnedSessionIds.filter((id) => id !== sessionId),
      }));
    });
  }

  unarchiveSession(sessionId: string): Promise<void> {
    return this.enqueue(async () => {
      const result = await this.command('workspace:dshUnarchiveSession', { sessionId });
      const archivedSessionIds = stringList(result.archivedSessionIds);
      this.patchSnapshot((current) => ({ ...current, archivedSessionIds }));
    });
  }

  archiveAllSessions(workspaceId: string): Promise<readonly string[]> {
    return this.enqueue(async () => {
      let result: RpcRecord;
      try {
        result = await invokeWorkspaceRpc('workspace:dshArchiveAllSessions', { workspaceId });
      } catch (error) {
        throw new DshWorkspaceArchiveError(remoteFailure(error));
      }
      const newlyArchivedSessionIds = stringList(result.newlyArchivedSessionIds);
      const archivedSessionIds = stringList(result.archivedSessionIds);
      const archived = new Set(newlyArchivedSessionIds);
      this.patchSnapshot((current) => ({
        ...current,
        archivedSessionIds,
        pinnedSessionIds: current.pinnedSessionIds.filter((id) => !archived.has(id)),
      }));
      return newlyArchivedSessionIds;
    });
  }

  pinSession(sessionId: string): Promise<void> {
    return this.enqueue(async () => {
      const result = await this.command('workspace:dshPinSession', { sessionId });
      const pinnedSessionIds = stringList(result.pinnedSessionIds);
      this.patchSnapshot((current) => ({ ...current, pinnedSessionIds }));
    });
  }

  unpinSession(sessionId: string): Promise<void> {
    return this.enqueue(async () => {
      const result = await this.command('workspace:dshUnpinSession', { sessionId });
      const pinnedSessionIds = stringList(result.pinnedSessionIds);
      this.patchSnapshot((current) => ({ ...current, pinnedSessionIds }));
    });
  }

  insertSessionBefore(workspaceId: string, sessionId: string, beforeSessionId?: string): Promise<DshWorkspaceView> {
    return this.enqueue(async () => {
      const result = await this.command('workspace:dshInsertSessionBefore', {
        workspaceId,
        sessionId,
        beforeSessionId,
      });
      const workspace = parseWorkspace(result.workspace);
      this.upsert(workspace);
      return workspace;
    });
  }
}

const workspaceHostService = new WorkspaceHostService();

/** 为插件提供官方 workspaces 服务的单例；首次访问时启动初始快照拉取。 */
export function getDshWorkspacesHostService(): DshWorkspacesHostService {
  workspaceHostService.start();
  return workspaceHostService;
}

/** 按 IDE 已有目录选择器实现 DSH directoryPicker.pick。 */
export async function pickDshDirectory(): Promise<string | null> {
  const shell = typeof window === 'undefined' ? undefined : window.yunaShell;
  if (!shell) {
    throw new DshRemoteError('directory-picker/unavailable', 'native directory picker is unavailable');
  }
  const result = await shell.invoke('workspace:pickDirectory');
  if (!isRecord(result) || result.ok !== true) {
    throw new DshRemoteError('directory-picker/unavailable', 'native directory picker failed');
  }
  return result.canceled === true ? null : stringValue(result.path) ?? null;
}

/** 按官方 browse 契约调用 IDE 主进程目录浏览能力。 */
export async function listDshDirectory(target?: string, signal?: AbortSignal): Promise<DshDirectoryListing> {
  if (signal?.aborted) {
    throw new DshRemoteError('gateway/cancelled', 'directory listing cancelled');
  }
  try {
    const result = await invokeWorkspaceRpc('workspace:dshListDirectory', target);
    if (signal?.aborted) {
      throw new DshRemoteError('gateway/cancelled', 'directory listing cancelled');
    }
    const parseEntry = (entry: unknown): DshDirectoryEntry | undefined => {
      if (!isRecord(entry)) {
        return undefined;
      }
      const name = stringValue(entry.name);
      const entryPath = stringValue(entry.path);
      return name && entryPath ? { name, path: entryPath, hidden: entry.hidden === true } : undefined;
    };
    const entries = Array.isArray(result.entries)
      ? result.entries.flatMap((entry) => parseEntry(entry) ?? [])
      : [];
    const crumbs = Array.isArray(result.crumbs)
      ? result.crumbs.flatMap((entry) => parseEntry(entry) ?? [])
      : [];
    return {
      path: stringValue(result.path) ?? '',
      home: stringValue(result.home) ?? '',
      crumbs,
      entries,
      truncated: result.truncated === true,
    };
  } catch (error) {
    throw asRemoteError(error);
  }
}

/** 按官方 browse 契约创建单层子目录。 */
export async function createDshDirectory(parent: string, name: string): Promise<string> {
  try {
    const result = await invokeWorkspaceRpc('workspace:dshCreateDirectory', { path: parent, name });
    const created = stringValue(result.path);
    if (!created) {
      throw new DshRemoteError('directory-picker/create-failed', 'directory RPC returned no path');
    }
    return created;
  } catch (error) {
    throw asRemoteError(error);
  }
}
