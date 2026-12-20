/** DSH 官方 uiWorkspace 服务在 IDE 导航、工作区命令与目录选择器之上的实现。 */

import { createSnapshotStore, type ObservableSnapshot } from './dshClientStoreBridge';
import {
  createDshDirectory,
  getDshWorkspacesHostService,
  listDshDirectory,
  pickDshDirectory,
  type DshDirectoryListing,
} from './dshWorkspaceHostAdapter';
import {
  clearDshWorkspaceSession,
  getDshWorkspaceNavigationSnapshot,
  openDshWorkspaceSession,
} from './dshWorkspaceNavigationBridge';
import { dshRetainedSessionService } from './sessions/dshRetainedSessionService';
import { composerSegmentsActions } from '../../utils/composerStore';
import { DSH_OPEN_SUBAGENT_SESSION_EVENT, type DshSubagentAddress } from './dshSubagentProjection';

export interface DshCurrentSessionSnapshot {
  readonly sessionId?: string;
  readonly adapter: {
    readonly current: ObservableSnapshot<DshCurrentSessionSnapshot>;
  };
}

type DshAccessEffect = (() => void) | Iterable<() => void>;

export interface DshStartSessionOptions {
  readonly prompt?: string;
  readonly clearPreviousDraft?: boolean;
  readonly whenDraftExists?: 'replace' | 'append' | 'keep';
  readonly agentPreset?: string;
}

function disposeAccessEffect(effect: DshAccessEffect): () => void {
  if (typeof effect === 'function') {
    return effect;
  }
  const disposers = Array.from(effect).filter((item): item is () => void => typeof item === 'function');
  return () => {
    for (const dispose of disposers.reverse()) {
      dispose();
    }
  };
}

const currentSessionStore = createSnapshotStore<DshCurrentSessionSnapshot>({ adapter: {} as never }, { flush: 'sync' });

// 官方 current 是 adapter.current 的同一可观察源；首次发布时把自引用补成稳定对象。
const currentSessionSource: ObservableSnapshot<DshCurrentSessionSnapshot> = {
  getSnapshot: currentSessionStore.getSnapshot,
  subscribe: currentSessionStore.subscribe,
};
currentSessionStore.set({
  adapter: { current: currentSessionSource },
});
getDshWorkspaceNavigationSnapshot().subscribe(() => {
  const sessionId = getDshWorkspaceNavigationSnapshot().getSnapshot().sessionId;
  currentSessionStore.set({
    ...(sessionId ? { sessionId } : {}),
    adapter: { current: currentSessionSource },
  });
});

class IdeDshUiWorkspaceService {
  readonly current = currentSessionSource;

  openSession(target: string | DshSubagentAddress): void {
    if (typeof target !== 'string') {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent(DSH_OPEN_SUBAGENT_SESSION_EVENT, { detail: target }));
      }
      return;
    }
    void openDshWorkspaceSession(target).catch((error: unknown) => {
      console.warn('uiWorkspace.openSession failed:', error);
    });
  }

  async connectWorkspace(
    workspaceId: string,
    options: { readonly agentPreset?: string } = {},
  ): Promise<string> {
    const workspaces = getDshWorkspacesHostService();
    const snapshot = workspaces.list.getSnapshot();
    const workspace = snapshot.items.find((item) => item.workspaceId === workspaceId);
    if (!workspace) {
      throw new Error(`uiWorkspace.connectWorkspace: unknown workspace ${workspaceId}`);
    }
    const archived = new Set(snapshot.archivedSessionIds);
    const sessionList = dshRetainedSessionService.list.getSnapshot();
    const reusable = sessionList.ids.find((id) => {
      const summary = sessionList.byId[id];
      const listedPreset = summary?.projectionValues?.agentPreset;
      return summary?.blank === true && summary.cwd === workspace.path
        && workspace.sessionIds.includes(id) && !archived.has(id)
        && (options.agentPreset === undefined
          || typeof listedPreset !== 'string'
          || listedPreset === options.agentPreset);
    });
    if (reusable) {
      return reusable;
    }
    const created = await dshRetainedSessionService.create({
      workspaceId,
      ...(options.agentPreset === undefined ? {} : { agentPreset: options.agentPreset }),
    });
    await workspaces.refresh();
    return created;
  }

  async openWorkspace(
    workspaceId: string,
    beforeOpen?: (sessionId: string) => void,
    options: DshStartSessionOptions = {},
  ): Promise<void> {
    const sessionId = await this.connectWorkspace(workspaceId, options);
    beforeOpen?.(sessionId);
    await openDshWorkspaceSession(sessionId);
    this.initializeDraft(options);
  }

  private initializeDraft(options: DshStartSessionOptions): void {
    const policy = options.whenDraftExists ?? (options.clearPreviousDraft === true ? 'replace' : 'keep');
    const current = composerSegmentsActions.getMain();
    const hasDraft = current.some((segment) => segment.kind !== 'text' || segment.text.length > 0);
    if (policy === 'replace') {
      composerSegmentsActions.setMain(options.prompt
        ? [{ id: `dsh-draft-${Date.now()}`, kind: 'text', text: options.prompt }]
        : []);
      return;
    }
    if (options.prompt === undefined) return;
    if (!hasDraft) {
      composerSegmentsActions.setMain([{ id: `dsh-draft-${Date.now()}`, kind: 'text', text: options.prompt }]);
      return;
    }
    if (policy === 'keep') return;
    const separator = current.some((segment) => segment.kind === 'text' && segment.text.length > 0) ? '\n\n' : '';
    composerSegmentsActions.setMain([
      ...current,
      { id: `dsh-draft-${Date.now()}`, kind: 'text', text: `${separator}${options.prompt}` },
    ]);
  }

  async forkSession(
    sessionId: string,
    onCreated?: (childId: string) => void,
    options?: { readonly allowMigration?: boolean; readonly atSeq?: number },
  ): Promise<string> {
    const childId = await dshRetainedSessionService.fork({
      sessionId,
      ...(options?.atSeq === undefined ? {} : { atSeq: options.atSeq }),
      ...(options?.allowMigration === undefined ? {} : { allowMigration: options.allowMigration }),
    });
    onCreated?.(childId);
    const workspaces = getDshWorkspacesHostService();
    await workspaces.refresh();
    for (const workspace of workspaces.list.getSnapshot().items) {
      if (workspace.sessionIds.includes(sessionId)) {
        await workspaces.insertSessionBefore(workspace.workspaceId, childId, sessionId);
      }
    }
    return childId;
  }

  startSession(workspaceId?: string, options: DshStartSessionOptions = {}): void {
    const target = workspaceId ?? getDshWorkspaceNavigationSnapshot().getSnapshot().workspaceId;
    if (!target) {
      return;
    }
    void this.openWorkspace(target, undefined, options).catch((error: unknown) => {
      console.warn('uiWorkspace.startSession failed:', error);
    });
  }

  async archiveSession(sessionId: string, options: { readonly stopActivity?: boolean } = {}): Promise<void> {
    await getDshWorkspacesHostService().archiveSession(sessionId, options);
    if (this.current.getSnapshot().sessionId === sessionId) {
      clearDshWorkspaceSession(sessionId);
    }
  }

  unarchiveSession(sessionId: string): Promise<void> {
    return getDshWorkspacesHostService().unarchiveSession(sessionId);
  }

  async pinSession(sessionId: string): Promise<void> {
    const workspaces = getDshWorkspacesHostService();
    await workspaces.pinSession(sessionId);
    const shell = typeof window === 'undefined' ? undefined : window.yunaShell;
    await shell?.invoke('threads:setPinned', sessionId, true).catch(() => undefined);
    const owners = workspaces.list.getSnapshot().items.filter((item) => item.sessionIds.includes(sessionId));
    for (const workspace of owners) {
      const first = workspace.sessionIds.find((id) => id !== sessionId);
      if (first && workspace.sessionIds[0] !== sessionId) {
        await workspaces.insertSessionBefore(workspace.workspaceId, sessionId, first);
      }
    }
  }

  async unpinSession(sessionId: string): Promise<void> {
    await getDshWorkspacesHostService().unpinSession(sessionId);
    const shell = typeof window === 'undefined' ? undefined : window.yunaShell;
    await shell?.invoke('threads:setPinned', sessionId, false).catch(() => undefined);
  }

  archiveAllSessions(workspaceId: string): Promise<readonly string[]> {
    return getDshWorkspacesHostService().archiveAllSessions(workspaceId).then((archived) => {
      if (archived.includes(this.current.getSnapshot().sessionId ?? '')) {
        clearDshWorkspaceSession(this.current.getSnapshot().sessionId ?? '');
      }
      return archived;
    });
  }

  pickDirectory(): Promise<string | null> {
    return pickDshDirectory();
  }

  listDirectory(path?: string, signal?: AbortSignal): Promise<DshDirectoryListing> {
    return listDshDirectory(path, signal);
  }

  createDirectory(path: string, name: string): Promise<string> {
    return createDshDirectory(path, name);
  }

  whenAccess(
    _workspaceId: string,
    _action: string,
    callback: () => DshAccessEffect,
  ): () => void {
    // IDE 当前进程的 Peer 就是本机 owner；资源可访问时立即安装 guarded effects。
    return disposeAccessEffect(callback());
  }
}

const uiWorkspaceService = new IdeDshUiWorkspaceService();

export function getDshUiWorkspaceService(): IdeDshUiWorkspaceService {
  getDshWorkspacesHostService();
  return uiWorkspaceService;
}

export function getDshCurrentSessionSource(): ObservableSnapshot<DshCurrentSessionSnapshot> {
  return currentSessionSource;
}
