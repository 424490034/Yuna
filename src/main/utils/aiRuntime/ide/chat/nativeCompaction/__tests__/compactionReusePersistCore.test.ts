/** 压缩复用快照持久化核心（门禁判定 / 持久化规范化 / 回写补丁合并） */
import {
  applyCompactionReusePatch,
  buildCompactionToolsRevision,
  isCompactionAbortResumable,
  isCompactionPreserveReusable,
  normalizeCompactionReuseStateMap,
  normalizeThreadCompactionReuseState,
  type CompactionPreserveEntry,
} from '../compactionReusePersistCore';

/** 构造 preserve 条目基线（按需覆盖字段） */
function preserveEntry(overrides?: Partial<CompactionPreserveEntry>): CompactionPreserveEntry {
  return {
    cacheKey: 'fp-1',
    summary: '摘要内容',
    signature: 'sig-1',
    usage: { inputTokens: 100, outputTokens: 20 },
    modelId: 'claude-opus-4-6',
    toolsRevision: 'rev-1',
    at: 1000,
    ...overrides,
  };
}

describe('工具集修订指纹', () => {
  it('同工具序列产出同修订', () => {
    const tools = [{ name: 'read_file' }, { name: 'edit_file' }];
    expect(buildCompactionToolsRevision(tools)).toBe(buildCompactionToolsRevision([...tools]));
  });

  it('工具内容变化修订变化', () => {
    const before = buildCompactionToolsRevision([{ name: 'read_file' }]);
    const after = buildCompactionToolsRevision([{ name: 'read_file_v2' }]);
    expect(after).not.toBe(before);
  });

  it('顺序变化修订变化（线上形状一致语义）', () => {
    const before = buildCompactionToolsRevision([{ name: 'a' }, { name: 'b' }]);
    const after = buildCompactionToolsRevision([{ name: 'b' }, { name: 'a' }]);
    expect(after).not.toBe(before);
  });

  it('修订号为固定长度十六进制', () => {
    expect(buildCompactionToolsRevision([])).toMatch(/^[0-9a-f]{16}$/);
  });
});

describe('preserve 复用门禁', () => {
  const guard = { cacheKey: 'fp-1', modelId: 'claude-opus-4-6', toolsRevision: 'rev-1' };

  it('指纹/模型/工具修订全一致可复用', () => {
    expect(isCompactionPreserveReusable(preserveEntry(), guard)).toBe(true);
  });

  it('模型漂移不可复用（签名跨模型失效）', () => {
    expect(
      isCompactionPreserveReusable(preserveEntry(), { ...guard, modelId: 'claude-sonnet-4-6' }),
    ).toBe(false);
  });

  it('工具修订漂移不可复用', () => {
    expect(
      isCompactionPreserveReusable(preserveEntry(), { ...guard, toolsRevision: 'rev-2' }),
    ).toBe(false);
  });

  it('前缀指纹漂移不可复用', () => {
    expect(isCompactionPreserveReusable(preserveEntry(), { ...guard, cacheKey: 'fp-2' })).toBe(
      false,
    );
  });

  it('条目缺失不可复用', () => {
    expect(isCompactionPreserveReusable(undefined, guard)).toBe(false);
  });
});

describe('中止快照续压缩判定', () => {
  const entry = {
    cacheKey: 'fp-1',
    modelId: 'claude-opus-4-6',
    toolsRevision: 'rev-1',
    at: 1000,
  };
  const guard = { cacheKey: 'fp-1', modelId: 'claude-opus-4-6', toolsRevision: 'rev-1' };

  it('同指纹同模型同工具修订可续接', () => {
    expect(isCompactionAbortResumable(entry, guard)).toBe(true);
  });

  it('模型漂移不可续接', () => {
    expect(isCompactionAbortResumable(entry, { ...guard, modelId: 'other' })).toBe(false);
  });

  it('指纹漂移不可续接', () => {
    expect(isCompactionAbortResumable(entry, { ...guard, cacheKey: 'fp-9' })).toBe(false);
  });

  it('条目缺失不可续接', () => {
    expect(isCompactionAbortResumable(undefined, guard)).toBe(false);
  });
});

describe('持久化读取规范化', () => {
  it('完整条目保留（签名/用量可选）', () => {
    const state = normalizeThreadCompactionReuseState({
      preserve: preserveEntry(),
      abort: { cacheKey: 'fp-1', modelId: 'm', toolsRevision: 'rev-1', at: 1 },
    });
    expect(state.preserve).toEqual(preserveEntry());
    expect(state.abort).toEqual({ cacheKey: 'fp-1', modelId: 'm', toolsRevision: 'rev-1', at: 1 });
  });

  it('缺关键 preserve 字段丢弃', () => {
    expect(
      normalizeThreadCompactionReuseState({ preserve: { cacheKey: 'fp-1', summary: 'x' } }).preserve,
    ).toBeUndefined();
  });

  it('空签名/非法用量被剥离', () => {
    const state = normalizeThreadCompactionReuseState({
      preserve: preserveEntry({ signature: '', usage: { inputTokens: 'x' as unknown as number } }),
    });
    expect(state.preserve?.signature).toBeUndefined();
    expect(state.preserve?.usage).toBeUndefined();
  });

  it('缺关键字段的中止快照丢弃', () => {
    const state = normalizeThreadCompactionReuseState({ abort: { cacheKey: '' } });
    expect(state.abort).toBeUndefined();
  });

  it('非对象输入返回空态', () => {
    expect(normalizeThreadCompactionReuseState(undefined)).toEqual({});
    expect(normalizeThreadCompactionReuseState('x')).toEqual({});
  });

  it('映射规范化：非法值剔除且空态键不保留', () => {
    const map = normalizeCompactionReuseStateMap({
      t1: { preserve: preserveEntry() },
      t2: { preserve: { summary: 'broken' } },
      t3: 'garbage',
    });
    expect(map.t1?.preserve?.cacheKey).toBe('fp-1');
    expect(map.t2).toBeUndefined();
    expect('t3' in map).toBe(false);
  });

  it('非对象映射输入返回空映射', () => {
    expect(normalizeCompactionReuseStateMap(null)).toEqual({});
  });
});

describe('回写补丁合并', () => {
  it('写入 preserve 不触碰 abort', () => {
    const merged = applyCompactionReusePatch(
      { abort: { cacheKey: 'fp-1', modelId: 'm', toolsRevision: 'r', at: 1 } },
      { preserve: preserveEntry() },
    );
    expect(merged.preserve?.cacheKey).toBe('fp-1');
    expect(merged.abort?.cacheKey).toBe('fp-1');
  });

  it('写入 abort 保留既有 preserve', () => {
    const merged = applyCompactionReusePatch(
      { preserve: preserveEntry() },
      { abort: { cacheKey: 'fp-2', modelId: 'm', toolsRevision: 'r', at: 2 } },
    );
    expect(merged.preserve).toBeDefined();
    expect(merged.abort?.cacheKey).toBe('fp-2');
  });

  it('clearPreserve 仅清理 preserve', () => {
    const merged = applyCompactionReusePatch(
      { preserve: preserveEntry(), abort: { cacheKey: 'f', modelId: 'm', toolsRevision: 'r', at: 1 } },
      { clearPreserve: true },
    );
    expect(merged.preserve).toBeUndefined();
    expect(merged.abort).toBeDefined();
  });

  it('clearAbort 仅清理中止快照', () => {
    const merged = applyCompactionReusePatch({ preserve: preserveEntry() }, { clearAbort: true });
    expect(merged.preserve).toBeDefined();
    expect(merged.abort).toBeUndefined();
  });

  it('组合补丁：preserve 落库同时消费中止快照', () => {
    const merged = applyCompactionReusePatch(undefined, {
      preserve: preserveEntry(),
      clearAbort: true,
    });
    expect(merged.preserve?.summary).toBe('摘要内容');
    expect(merged.abort).toBeUndefined();
  });

  it('空态应用清理补丁保持空态', () => {
    expect(applyCompactionReusePatch(undefined, { clearPreserve: true })).toEqual({});
  });

  it('不改传入状态（纯函数）', () => {
    const state = { preserve: preserveEntry() };
    applyCompactionReusePatch(state, { clearPreserve: true });
    expect(state.preserve).toBeDefined();
  });
});
