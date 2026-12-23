/** DSH uiWorkspace 导航动作到 IDE React 工作区动作的稳定模块桥。 */

import { createSnapshotStore, type ObservableSnapshot } from './dshClientStoreBridge';
import { getDshWorkspacesHostService, type DshWorkspaceView } from './dshWorkspaceHostAdapter';

export interface DshWorkspaceNavigationSnapshot {
  readonly sessionId?: string;
  readonly workspacePath?: string;
  readonly workspaceId?: string;
}

export interface DshWorkspaceNavigationHost {
  openSession(sessionId: string, workspacePath?: string): Promise<void>;
  openWorkspace(path: string): Promise<boolean>;
  createSession(workspacePath?: string): Promise<string>;
  clearSession(sessionId: string): void;
}

const navigationStore = createSnapshotStore<DshWorkspaceNavigationSnapshot>({}, { flush: 'sync' });
const currentWorkspaceStore = createSnapshotStore<DshWorkspaceView | undefined>(undefined, { flush: 'sync' });
let workspaceWatchStarted = false;

let navigationGeneration = 0;
let activeHost: DshWorkspaceNavigationHost | undefined;

/** 注入最新 React 回调；晚到的旧 cleanup 不能清除后来注册的宿主。 */
export function registerDshWorkspaceNavigationHost(host: DshWorkspaceNavigationHost): () => void {
  const generation = ++navigationGeneration;
  activeHost = host;
  return () => {
    if (generation === navigationGeneration && activeHost === host) {
      activeHost = undefined;
    }
  };
}

/** IDE 当前会话/工作区变化同步给 DSH 根 standard hooks。 */
export function publishDshWorkspaceNavigationSnapshot(snapshot: DshWorkspaceNavigationSnapshot): void {
  const current = navigationStore.getSnapshot();
  if (
    current.sessionId === snapshot.sessionId &&
    current.workspacePath === snapshot.workspacePath &&
    current.workspaceId === snapshot.workspaceId
  ) {
    return;
  }
  navigationStore.set({ ...snapshot });
}

export function getDshWorkspaceNavigationSnapshot(): ObservableSnapshot<DshWorkspaceNavigationSnapshot> {
  return navigationStore;
}

function publishCurrentWorkspace(): void {
  const navigation = navigationStore.getSnapshot();
  const workspaces = getDshWorkspacesHostService().list.getSnapshot().items;
  const workspace = navigation.workspaceId
    ? workspaces.find((item) => item.workspaceId === navigation.workspaceId)
    : navigation.workspacePath
      ? workspaces.find((item) => item.path.toLowerCase() === navigation.workspacePath!.toLowerCase())
      : undefined;
  if (currentWorkspaceStore.getSnapshot()?.workspaceId !== workspace?.workspaceId) {
    currentWorkspaceStore.set(workspace);
  }
}

/** 当前 DSH 工作区投影，供根 useWorkspace 标准 hook 读取。 */
export function getDshCurrentWorkspaceSource(): ObservableSnapshot<DshWorkspaceView | undefined> {
  if (!workspaceWatchStarted) {
    workspaceWatchStarted = true;
    navigationStore.subscribe(publishCurrentWorkspace);
    getDshWorkspacesHostService().list.subscribe(publishCurrentWorkspace);
    publishCurrentWorkspace();
  }
  return currentWorkspaceStore;
}

function workspacePathOf(workspaceId: string | undefined): string | undefined {
  if (!workspaceId) {
    return undefined;
  }
  return getDshWorkspacesHostService()
    .list.getSnapshot()
    .items.find((item) => item.workspaceId === workspaceId)?.path;
}

/** 根据会话成员关系解析工作区，再走 IDE 原生的跨工作区会话选择链。 */
export async function openDshWorkspaceSession(sessionId: string): Promise<void> {
  if (!activeHost) {
    throw new Error('IDE workspace navigation host is unavailable');
  }
  const workspacePath = getDshWorkspacesHostService()
    .list.getSnapshot()
    .items.find((item) => item.sessionIds.includes(sessionId))?.path;
  await activeHost.openSession(sessionId, workspacePath);
}

export async function openDshWorkspace(workspaceId: string): Promise<void> {
  if (!activeHost) {
    throw new Error('IDE workspace navigation host is unavailable');
  }
  const workspacePath = workspacePathOf(workspaceId);
  if (!workspacePath) {
    throw new Error(`uiWorkspace.openWorkspace: unknown workspace ${workspaceId}`);
  }
  const opened = await activeHost.openWorkspace(workspacePath);
  if (!opened) {
    throw new Error(`uiWorkspace.openWorkspace: could not open workspace ${workspaceId}`);
  }
}

export async function createDshWorkspaceSession(workspaceId?: string): Promise<string> {
  if (!activeHost) {
    throw new Error('IDE workspace navigation host is unavailable');
  }
  const workspacePath = workspacePathOf(workspaceId);
  if (workspaceId && !workspacePath) {
    throw new Error(`uiWorkspace.startSession: unknown workspace ${workspaceId}`);
  }
  return activeHost.createSession(workspacePath);
}

export function currentDshWorkspaceSessionId(): string | undefined {
  return navigationStore.getSnapshot().sessionId;
}

export function clearDshWorkspaceSession(sessionId: string): void {
  if (navigationStore.getSnapshot().sessionId === sessionId) {
    const { sessionId: _removed, ...workspace } = navigationStore.getSnapshot();
    void _removed;
    navigationStore.set(workspace);
  }
  activeHost?.clearSession(sessionId);
}
