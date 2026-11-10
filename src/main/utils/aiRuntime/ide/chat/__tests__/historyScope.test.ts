/**
 * @jest-environment node
 */
// info 子代理历史边界：索引/消息/磁盘定位仅允许所属线程
import { scopeHistoryProviderToThread, type HistoryRecordProvider } from '../ideHistoryUrlCore';

describe('scopeHistoryProviderToThread', () => {
  const provider: HistoryRecordProvider = {
    listThreads: () => [
      { id: 't1', title: 'self', createdAt: 1, updatedAt: 2 },
      { id: 't2', title: 'other', createdAt: 1, updatedAt: 2 },
    ],
    getMessages: (id) => (id === 't1' || id === 't2' ? [{ role: 'user', content: id }] : undefined),
    getCurrentThreadId: () => 't2',
    getSessionFile: (id) => `C:/sessions/${id}.jsonl`,
    getTranscriptEntries: (id) => (id === 't1' ? [] : undefined),
  };

  it('索引只暴露所属线程', () => {
    const scoped = scopeHistoryProviderToThread(provider, 't1');
    expect(scoped.listThreads().map((thread) => thread.id)).toEqual(['t1']);
    expect(scoped.getCurrentThreadId?.()).toBe('t1');
  });

  it('消息/磁盘定位/entries 对其他线程不可见', () => {
    const scoped = scopeHistoryProviderToThread(provider, 't1');
    expect(scoped.getMessages('t1')).toHaveLength(1);
    expect(scoped.getMessages('t2')).toBeUndefined();
    expect(scoped.getSessionFile?.('t1')).toContain('t1');
    expect(scoped.getSessionFile?.('t2')).toBeUndefined();
    expect(scoped.getTranscriptEntries?.('t1')).toEqual([]);
    expect(scoped.getTranscriptEntries?.('t2')).toBeUndefined();
    expect(scoped.allowsDiskThread?.('t1')).toBe(true);
    expect(scoped.allowsDiskThread?.('t2')).toBe(false);
  });

  it('空线程 id 时全部拒绝', () => {
    const scoped = scopeHistoryProviderToThread(provider, ' ');
    expect(scoped.listThreads()).toEqual([]);
    expect(scoped.getMessages('t1')).toBeUndefined();
    expect(scoped.getCurrentThreadId?.()).toBeUndefined();
  });
});
