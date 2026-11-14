// info 会话空闲维护宿主单测：轻量索引清理不触碰落盘写链

import type { SessionEntry } from '../sessionEntriesCore';
import {
  cacheThreadSessionEntries,
  getCachedSessionEntries,
} from '../sessionStoreCore';
import { runSessionIndexCompaction } from '../sessionIdleMaintenanceHost';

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

    runSessionIndexCompaction('idle-t2', controller.signal);

    expect(getCachedSessionEntries('idle-t2')).toBeDefined();
  });
});
