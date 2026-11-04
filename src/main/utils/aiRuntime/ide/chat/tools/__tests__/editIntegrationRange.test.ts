import { editStoreFor, registerReadSeen, resolveEditAnchor } from '../editIntegration';

describe('resolveEditAnchor — PUT N.=M: 范围编辑计划', () => {
  const fileText = 'alpha\nbeta\ngamma\ndelta\n';
  let store: ReturnType<typeof editStoreFor>;

  beforeEach(() => {
    // info 每用例独立分桶，避免 seen-lines 与标签互相污染
    store = editStoreFor(`range-test-${Math.random().toString(36).slice(2)}`);
  });

  it('范围编辑解析为区间替换计划（regionText=区间原文，bodyLines=替换体）', () => {
    const tag = registerReadSeen(store, 't.txt', fileText, [2, 3]);
    const resolution = resolveEditAnchor({
      oldString: `[t.txt#${tag}]\nPUT 2.=3:\n+BETA\n+GAMMA-X`,
      fileText,
      path: 't.txt',
      store,
    });
    expect(resolution.ok).toBe(true);
    if (resolution.ok && 'rangeEdit' in resolution) {
      expect(resolution.rangeEdit.start).toBe(2);
      expect(resolution.rangeEdit.end).toBe(3);
      expect(resolution.rangeEdit.bodyLines).toEqual(['BETA', 'GAMMA-X']);
      expect(resolution.rangeEdit.regionText).toBe('beta\ngamma');
    } else {
      throw new Error('expected rangeEdit resolution');
    }
  });

  it('空体范围（PUT N.=N: 无载荷）解析为删除该行（bodyLines 为空数组）', () => {
    const tag = registerReadSeen(store, 't.txt', fileText, [2]);
    const resolution = resolveEditAnchor({
      oldString: `[t.txt#${tag}]\nPUT 2.=2:`,
      fileText,
      path: 't.txt',
      store,
    });
    expect(resolution.ok).toBe(true);
    if (resolution.ok && 'rangeEdit' in resolution) {
      expect(resolution.rangeEdit.bodyLines).toEqual([]);
    } else {
      throw new Error('expected rangeEdit resolution');
    }
  });

  it('范围越界（end 超文件行数）拒绝并携带 errorKind=out_of_range', () => {
    const tag = registerReadSeen(store, 't.txt', fileText, [2]);
    const resolution = resolveEditAnchor({
      oldString: `[t.txt#${tag}]\nPUT 2.=9:\n+x`,
      fileText,
      path: 't.txt',
      store,
    });
    expect(resolution.ok).toBe(false);
    if (!resolution.ok) {
      expect(resolution.message).toContain('[errorKind=out_of_range]');
    }
  });

  it('乱序范围拒绝并携带 errorKind=out_of_order', () => {
    const tag = registerReadSeen(store, 't.txt', fileText, [3, 5]);
    const resolution = resolveEditAnchor({
      oldString: `[t.txt#${tag}]\nPUT 5.=3:\n+x`,
      fileText,
      path: 't.txt',
      store,
    });
    expect(resolution.ok).toBe(false);
    if (!resolution.ok) {
      expect(resolution.message).toContain('[errorKind=out_of_order]');
    }
  });

  it('段头标签与当前文件不符拒绝并携带 errorKind=stale_tag', () => {
    const resolution = resolveEditAnchor({
      oldString: '[t.txt#DEAD]\nPUT 2.=3:\n+x',
      fileText,
      path: 't.txt',
      store,
    });
    expect(resolution.ok).toBe(false);
    if (!resolution.ok) {
      expect(resolution.message).toContain('[errorKind=stale_tag]');
    }
  });

  it('范围操作缺段头拒绝并携带 errorKind=missing_tag', () => {
    const resolution = resolveEditAnchor({
      oldString: 'PUT 2.=3:\n+x',
      fileText,
      path: 't.txt',
      store,
    });
    expect(resolution.ok).toBe(false);
    if (!resolution.ok) {
      expect(resolution.message).toContain('[errorKind=missing_tag]');
    }
  });

  it('范围锚行未展示过拒绝（seen-lines 溯源沿用）', () => {
    const tag = registerReadSeen(store, 't.txt', fileText, [2]);
    const resolution = resolveEditAnchor({
      oldString: `[t.txt#${tag}]\nPUT 2.=3:\n+x`,
      fileText,
      path: 't.txt',
      store,
    });
    expect(resolution.ok).toBe(false);
    if (!resolution.ok) {
      expect(resolution.message).toContain('was never shown');
    }
  });

  it('非范围载荷不受影响（既有单行锚/文本匹配路径回归）', () => {
    const tag = registerReadSeen(store, 't.txt', fileText, [2]);
    const resolution = resolveEditAnchor({
      oldString: `[t.txt#${tag}]\nbeta`,
      fileText,
      path: 't.txt',
      store,
    });
    expect(resolution.ok).toBe(true);
    if (resolution.ok && 'oldString' in resolution) {
      expect(resolution.oldString).toBe('beta');
    } else {
      throw new Error('expected plain oldString resolution');
    }
  });
});
