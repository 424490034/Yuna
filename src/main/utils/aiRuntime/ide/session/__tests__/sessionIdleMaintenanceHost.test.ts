// info 会话空闲维护宿主单测：轻量索引清理不触碰落盘写链；切换/删除作废旧代际；并发切换串行

import type { SessionEntry } from '../sessionEntriesCore';
import {
  cacheThreadSessionEntries,
  getCachedSessionEntries,
} from '../sessionStoreCore';
import {
  applySessionIdleFocusChange,
  cancelSessionIdleMaintenance,
  disposeAllSessionIdleMaintenance,
  disposeSessionIdleMaintenance,
  isSessionIdleMaintenanceActive,
  noteSessionIdleActivity,
  noteSessionIdleSettled,
  readSessionIdleMaintenanceEpoch,
  runSessionIndexCompaction,
} from '../sessionIdleMaintenanceHost';

// info 构造最小消息 entry（仅用于占位缓存）
function messageEntry(id: string): SessionEntry {
  return {
    id,
    parentId: null,
    timestamp: 1,
    kind: 'message',
    role: 'user',
    content: id,
  };
}

describe('会话空闲维护宿主', () => {
  beforeEach(() => {
    disposeAllSessionIdleMaintenance();
  });

  afterEach(() => {
    disposeAllSessionIdleMaintenance();
    jest.useRealTimers();
  });

  it('清理线程内存索引缓存', () => {
    cacheThreadSessionEntries('idle-t1', [messageEntry('m1')]);
    expect(getCachedSessionEntries('idle-t1')).toBeDefined();

    runSessionIndexCompaction('idle-t1');

    expect(getCachedSessionEntries('idle-t1')).toBeUndefined();
  });

  it('已取消信号下不执行清理', () => {
    cacheThreadSessionEntries('idle-t2', [messageEntry('m1')]);
    const controller = new AbortController();
    controller.abort();

    runSessionIndexCompaction('idle-t2', { signal: controller.signal, isCurrent: () => true });

    expect(getCachedSessionEntries('idle-t2')).toBeDefined();
  });

  it('代际失效时即使未中止也不清理（防旧会话维护落到新状态）', () => {
    cacheThreadSessionEntries('idle-t3', [messageEntry('m1')]);

    runSessionIndexCompaction('idle-t3', {
      signal: new AbortController().signal,
      isCurrent: () => false,
    });

    expect(getCachedSessionEntries('idle-t3')).toBeDefined();
  });

  it('切换焦点作废切出线程待执行维护，迟到计时不再清理', async () => {
    jest.useFakeTimers();
    cacheThreadSessionEntries('idle-a', [messageEntry('m1')]);
    noteSessionIdleSettled('idle-a', { config: { enabled: true, idleMs: 5000 } });
    expect(isSessionIdleMaintenanceActive('idle-a')).toBe(true);

    await applySessionIdleFocusChange('idle-a', 'idle-b');
    expect(isSessionIdleMaintenanceActive('idle-a')).toBe(false);

    await jest.advanceTimersByTimeAsync(10_000);
    expect(getCachedSessionEntries('idle-a')).toBeDefined();
  });

  it('切入线程残留调度器被清理（id 复用防护）', async () => {
    jest.useFakeTimers();
    cacheThreadSessionEntries('idle-reused', [messageEntry('m1')]);
    noteSessionIdleSettled('idle-reused', { config: { enabled: true, idleMs: 5000 } });

    await applySessionIdleFocusChange('idle-other', 'idle-reused');

    expect(isSessionIdleMaintenanceActive('idle-reused')).toBe(false);
    await jest.advanceTimersByTimeAsync(10_000);
    expect(getCachedSessionEntries('idle-reused')).toBeDefined();
  });

  it('新活动换代作废在途维护且不误清理', async () => {
    jest.useFakeTimers();
    cacheThreadSessionEntries('idle-live', [messageEntry('m1')]);
    noteSessionIdleSettled('idle-live', { config: { enabled: true, idleMs: 5000 } });
    const armedEpoch = readSessionIdleMaintenanceEpoch('idle-live');
    expect(armedEpoch).not.toBeNull();

    noteSessionIdleActivity('idle-live');

    expect(readSessionIdleMaintenanceEpoch('idle-live')).toBe((armedEpoch ?? 0) + 1);
    await jest.advanceTimersByTimeAsync(10_000);
    expect(getCachedSessionEntries('idle-live')).toBeDefined();
  });

  it('并发切换按调用顺序串行生效', async () => {
    jest.useFakeTimers();
    cacheThreadSessionEntries('idle-s1', [messageEntry('m1')]);
    cacheThreadSessionEntries('idle-s2', [messageEntry('m2')]);
    noteSessionIdleSettled('idle-s1', { config: { enabled: true, idleMs: 5000 } });
    noteSessionIdleSettled('idle-s2', { config: { enabled: true, idleMs: 5000 } });

    const first = applySessionIdleFocusChange('idle-s1', 'idle-s2');
    const second = applySessionIdleFocusChange('idle-s2', 'idle-s3');
    await Promise.all([first, second]);

    expect(isSessionIdleMaintenanceActive('idle-s1')).toBe(false);
    expect(isSessionIdleMaintenanceActive('idle-s2')).toBe(false);
    await jest.advanceTimersByTimeAsync(10_000);
    expect(getCachedSessionEntries('idle-s1')).toBeDefined();
    expect(getCachedSessionEntries('idle-s2')).toBeDefined();
  });

  it('取消保留调度器，后续静默可重新排程', () => {
    jest.useFakeTimers();
    noteSessionIdleSettled('idle-c', { config: { enabled: true, idleMs: 5000 } });
    const epoch = readSessionIdleMaintenanceEpoch('idle-c');

    cancelSessionIdleMaintenance('idle-c');

    expect(readSessionIdleMaintenanceEpoch('idle-c')).toBe((epoch ?? 0) + 1);
    noteSessionIdleSettled('idle-c', { config: { enabled: true, idleMs: 5000 } });
    expect(isSessionIdleMaintenanceActive('idle-c')).toBe(true);
  });

  it('删除线程销毁调度器', () => {
    jest.useFakeTimers();
    noteSessionIdleSettled('idle-del', { config: { enabled: true, idleMs: 5000 } });
    disposeSessionIdleMaintenance('idle-del');

    expect(readSessionIdleMaintenanceEpoch('idle-del')).toBeNull();
    expect(isSessionIdleMaintenanceActive('idle-del')).toBe(false);
  });
});
