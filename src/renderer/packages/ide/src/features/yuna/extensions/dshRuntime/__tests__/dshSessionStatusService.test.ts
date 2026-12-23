/**
 * @jest-environment jsdom
 */
/**
 * dshSessionStatusService 用例：本地未读标记与线程末轮失败态合并为 completionFailed；
 * uiSession.registerPendingInteraction 的待交互投影进入 sessionStatus.pendingInteraction。
 */
import { createDshPluginContext } from '../dshContextShim';
import { dshSessionStatusService } from '../dshSessionStatusService';
import { dshUiSessionPendingInteractions, syncIdePendingInteractions } from '../dshUiSessionPendingService';
import { dshRetainedSessionService } from '../../../../../../../agent-chat/src/extensions/dshRuntime/sessions/dshRetainedSessionService';

interface PendingInteraction {
  readonly key: string;
  readonly kind: string;
  readonly sessionId: string;
}

interface ScopedUiSession {
  readonly pendingInteractions: { getSnapshot: () => ReadonlyMap<string, PendingInteraction> };
  readonly registerPendingInteraction: (
    precedence: (interaction: PendingInteraction) => number,
  ) => (interaction: PendingInteraction, delegate?: () => void) => () => void;
}

afterEach(async () => {
  dshSessionStatusService.syncIdeUnread(new Set());
  dshUiSessionPendingInteractions.resetForTest();
  const list = dshRetainedSessionService.list.getSnapshot();
  for (const id of list.ids) {
    try {
      await dshSessionStatusService.mark(id, false);
    } catch {
      // 目录已变化时会话可能不存在，忽略清理失败
    }
  }
  dshRetainedSessionService.syncCatalog({ entries: [] });
});

describe('dshSessionStatusService ide unread', () => {
  it('IDE 后台未读集合并入 completionUnread，清空后回落', () => {
    dshRetainedSessionService.syncCatalog({ entries: [{ id: 's-ide', running: false, updatedAt: 1 }] });
    dshSessionStatusService.syncIdeUnread(new Set(['s-ide']));
    expect(dshSessionStatusService.getSnapshot().get('s-ide')?.completionUnread).toBe(true);
    dshSessionStatusService.syncIdeUnread(new Set());
    expect(dshSessionStatusService.getSnapshot().get('s-ide')?.completionUnread).toBe(false);
  });
});

describe('dshSessionStatusService completionFailed', () => {
  it('本地未读且末轮 error 时为真，非 error 时为假，取消未读后清除', async () => {
    dshRetainedSessionService.syncCatalog({
      entries: [
        { id: 's-error', running: false, turnStatus: 'error', updatedAt: 1 },
        { id: 's-aborted', running: false, turnStatus: 'aborted', updatedAt: 2 },
        { id: 's-ok', running: false, updatedAt: 3 },
      ],
    });
    expect(dshSessionStatusService.getSnapshot().get('s-error')?.completionFailed).toBe(false);
    await dshSessionStatusService.mark('s-error', true);
    await dshSessionStatusService.mark('s-aborted', true);
    await dshSessionStatusService.mark('s-ok', true);
    const snapshot = dshSessionStatusService.getSnapshot();
    expect(snapshot.get('s-error')).toMatchObject({ completionUnread: true, completionFailed: true });
    expect(snapshot.get('s-aborted')).toMatchObject({ completionUnread: true, completionFailed: false });
    expect(snapshot.get('s-ok')).toMatchObject({ completionUnread: true, completionFailed: false });
    await dshSessionStatusService.mark('s-error', false);
    expect(dshSessionStatusService.getSnapshot().get('s-error')?.completionFailed).toBe(false);
  });
});

describe('uiSession pendingInteractions', () => {
  it('按领域优先级投影到 sessionStatus.pendingInteraction，撤回后回落次优先级', () => {
    dshRetainedSessionService.syncCatalog({ entries: [{ id: 's-pending', running: false, updatedAt: 1 }] });
    const bundle = createDshPluginContext('test:pending-interaction');
    const uiSession = (bundle.ctx.get as (name: string) => unknown)('uiSession') as ScopedUiSession;
    const publishLow = uiSession.registerPendingInteraction(() => 1);
    const publishHigh = uiSession.registerPendingInteraction((interaction) =>
      interaction.kind === 'approval' ? 10 : 1);
    const low: PendingInteraction = { key: 'low-1', kind: 'question', sessionId: 's-pending' };
    const high: PendingInteraction = { key: 'high-1', kind: 'approval', sessionId: 's-pending' };
    const undoLow = publishLow(low);
    const undoHigh = publishHigh(high);
    expect(uiSession.pendingInteractions.getSnapshot().get('s-pending')).toBe(high);
    expect(dshSessionStatusService.getSnapshot().get('s-pending')?.pendingInteraction).toBe(high);
    expect(() => publishLow({ ...low })).toThrow("duplicate pending interaction key 'low-1'");
    undoHigh();
    expect(uiSession.pendingInteractions.getSnapshot().get('s-pending')).toBe(low);
    expect(dshSessionStatusService.getSnapshot().get('s-pending')?.pendingInteraction).toBe(low);
    undoLow();
    expect(uiSession.pendingInteractions.getSnapshot().get('s-pending')).toBeUndefined();
    expect(dshSessionStatusService.getSnapshot().get('s-pending')?.pendingInteraction).toBeUndefined();
  });

  it('插件上下文释放后其待交互域随之清理', () => {
    dshRetainedSessionService.syncCatalog({ entries: [{ id: 's-scope', running: false, updatedAt: 1 }] });
    const bundle = createDshPluginContext('test:pending-scope');
    const uiSession = (bundle.ctx.get as (name: string) => unknown)('uiSession') as ScopedUiSession;
    const publish = uiSession.registerPendingInteraction(() => 1);
    publish({ key: 'scope-1', kind: 'question', sessionId: 's-scope' });
    expect(dshSessionStatusService.getSnapshot().get('s-scope')?.pendingInteraction).toMatchObject({ key: 'scope-1' });
    for (const dispose of bundle.disposers) dispose();
    expect(dshSessionStatusService.getSnapshot().get('s-scope')?.pendingInteraction).toBeUndefined();
  });
});

describe('IDE 待交互同步', () => {
  it('IDE 待交互进入 pendingInteractions 与 sessionStatus，插件域可覆盖', () => {
    dshRetainedSessionService.syncCatalog({ entries: [{ id: 's-ide-pending', running: false, updatedAt: 1 }] });
    syncIdePendingInteractions([{ key: 'q1', kind: 'question', sessionId: 's-ide-pending' }]);
    expect(dshUiSessionPendingInteractions.getSnapshot().get('s-ide-pending')).toMatchObject({ key: 'q1', kind: 'question' });
    expect(dshSessionStatusService.getSnapshot().get('s-ide-pending')?.pendingInteraction).toMatchObject({ key: 'q1' });

    const bundle = createDshPluginContext('test:ide-pending-override');
    const uiSession = (bundle.ctx.get as (name: string) => unknown)('uiSession') as ScopedUiSession;
    const publish = uiSession.registerPendingInteraction(() => 1);
    publish({ key: 'p1', kind: 'question', sessionId: 's-ide-pending' });
    expect(dshSessionStatusService.getSnapshot().get('s-ide-pending')?.pendingInteraction).toMatchObject({ key: 'p1' });

    syncIdePendingInteractions([]);
    expect(dshUiSessionPendingInteractions.getSnapshot().get('s-ide-pending')).toMatchObject({ key: 'p1' });
    for (const dispose of bundle.disposers) dispose();
    expect(dshSessionStatusService.getSnapshot().get('s-ide-pending')?.pendingInteraction).toBeUndefined();
  });
});
describe('本地未读持久化与跨窗口同步', () => {
  const storageKey = 'yuan.dsh.sessionStatus.unread.v1';

  it('mark 写入同一源 localStorage，存储事件可跨窗口更新并按当前目录清理未知项', async () => {
    window.localStorage.clear();
    dshRetainedSessionService.syncCatalog({ entries: [{ id: 's-stored', running: false, updatedAt: 1 }] });
    await dshSessionStatusService.mark('s-stored', true);
    expect(JSON.parse(window.localStorage.getItem(storageKey) ?? '[]')).toEqual(['s-stored']);

    dshSessionStatusService.syncIdeUnread(new Set());
    window.dispatchEvent(new StorageEvent('storage', {
      key: storageKey,
      newValue: JSON.stringify(['s-stored', 'unknown']),
      storageArea: window.localStorage,
    }));
    expect(dshSessionStatusService.getSnapshot().get('s-stored')?.completionUnread).toBe(true);
    expect(JSON.parse(window.localStorage.getItem(storageKey) ?? '[]')).toEqual(['s-stored']);

    window.dispatchEvent(new StorageEvent('storage', {
      key: storageKey,
      newValue: null,
      storageArea: window.localStorage,
    }));
    expect(dshSessionStatusService.getSnapshot().get('s-stored')?.completionUnread).toBe(false);
  });
});