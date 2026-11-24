// info 终端标签窗口级存储单测：同键多窗分桶、空快照只清当前窗、旧版平铺兼容、mtime 增量
import {
  loadTerminalTabsSnapshot,
  loadTerminalTabsSnapshotIfNewer,
  serializeTerminalTabsSnapshot,
  type TerminalRestorableSnapshot,
} from '../terminalTabsWindowStorage';

/** 构造单标签快照 */
function snapshotOf(profileId: string): TerminalRestorableSnapshot {
  return { tabs: [{ profileId }], activeIndex: 0 };
}

describe('terminalTabsWindowStorage', () => {
  it('两个终端窗口各自保存，读取互不覆盖', () => {
    const w1 = serializeTerminalTabsSnapshot({
      raw: undefined,
      snapshot: snapshotOf('p1'),
      windowId: 'w1',
      mtime: 1000,
    });
    const w2 = serializeTerminalTabsSnapshot({
      raw: w1,
      snapshot: snapshotOf('p2'),
      windowId: 'w2',
      mtime: 2000,
    });
    expect(w2).not.toBeNull();
    expect(loadTerminalTabsSnapshot(w2, 'w1').tabs[0]).toEqual({ profileId: 'p1' });
    expect(loadTerminalTabsSnapshot(w2, 'w2').tabs[0]).toEqual({ profileId: 'p2' });
    // info 新窗口无条目回落最近写入窗口
    expect(loadTerminalTabsSnapshot(w2, 'w3').tabs[0]).toEqual({ profileId: 'p2' });
  });

  it('空快照只移除当前窗口条目，其他终端窗口保留', () => {
    const w1 = serializeTerminalTabsSnapshot({
      raw: undefined,
      snapshot: snapshotOf('p1'),
      windowId: 'w1',
      mtime: 1000,
    });
    const both = serializeTerminalTabsSnapshot({
      raw: w1,
      snapshot: snapshotOf('p2'),
      windowId: 'w2',
      mtime: 2000,
    });
    const afterEmpty = serializeTerminalTabsSnapshot({
      raw: both,
      snapshot: { tabs: [] },
      windowId: 'w1',
      mtime: 3000,
    });
    expect(afterEmpty).not.toBeNull();
    expect(loadTerminalTabsSnapshot(afterEmpty, 'w1').tabs).toEqual([]);
    expect(loadTerminalTabsSnapshot(afterEmpty, 'w2').tabs[0]).toEqual({ profileId: 'p2' });
  });

  it('旧版平铺快照兼容读取', () => {
    const legacy = JSON.stringify({
      tabs: [{ profileId: 'legacy' }],
      activeIndex: 0,
      split: { enabled: true, orientation: 'vertical', secondaryIndex: 0, ratio: 0.4 },
    });
    const loaded = loadTerminalTabsSnapshot(legacy, 'w1');
    expect(loaded.tabs[0]).toEqual({ profileId: 'legacy' });
    expect(loaded.split).toEqual({
      enabled: true,
      orientation: 'vertical',
      secondaryIndex: 0,
      ratio: 0.4,
    });
  });

  it('聚焦对账仅在 mtime 增量时返回快照', () => {
    const raw = serializeTerminalTabsSnapshot({
      raw: undefined,
      snapshot: snapshotOf('p1'),
      windowId: 'w1',
      mtime: 1000,
    });
    expect(loadTerminalTabsSnapshotIfNewer({ raw, lastMtime: 0, windowId: 'w1' })?.mtime).toBe(1000);
    expect(loadTerminalTabsSnapshotIfNewer({ raw, lastMtime: 1000, windowId: 'w1' })).toBeNull();
    const next = serializeTerminalTabsSnapshot({
      raw,
      snapshot: snapshotOf('p2'),
      windowId: 'w1',
      mtime: 2000,
    });
    const delta = loadTerminalTabsSnapshotIfNewer({ raw: next, lastMtime: 1000, windowId: 'w1' });
    expect(delta?.mtime).toBe(2000);
    expect(delta?.snapshot.tabs[0]).toEqual({ profileId: 'p2' });
  });
});
