/**
 * 压缩救援分隔线核心测试（WS-AC AC1）
 */
import {
  COMPACTION_DIVIDER_KIND,
  COMPACTION_DIVIDER_METHODS,
  buildCompactionDivider,
  buildCompactionDividerMessage,
  isCompactionDividerMessage,
  isCompactionDividerMethod,
  isSameCompactionBoundary,
  normalizeCompactionDividerMethod,
  suppressDuplicateDividers,
} from '../compactionDividerCore';

/** 构造分隔线入参（最小合法形状） */
function dividerInput(overrides?: Partial<Parameters<typeof buildCompactionDivider>[0]>) {
  return {
    level: 'summary' as const,
    trigger: 'manual' as const,
    tokensBefore: 1000,
    tokensAfter: 400,
    compressedCount: 10,
    keptCount: 4,
    at: 111,
    ...overrides,
  };
}

describe('buildCompactionDivider', () => {
  it('分隔线结构完整：类型标记 + 压缩前后 token 数 + 节省值', () => {
    const divider = buildCompactionDivider(dividerInput());
    expect(divider.kind).toBe(COMPACTION_DIVIDER_KIND);
    expect(divider.tokensBefore).toBe(1000);
    expect(divider.tokensAfter).toBe(400);
    expect(divider.freedTokens).toBe(600);
    expect(divider.level).toBe('summary');
    expect(divider.trigger).toBe('manual');
    expect(divider.compressedCount).toBe(10);
    expect(divider.keptCount).toBe(4);
    expect(divider.at).toBe(111);
  });

  it('压缩后反超时节省值钳为 0', () => {
    const divider = buildCompactionDivider(dividerInput({ tokensBefore: 100, tokensAfter: 150 }));
    expect(divider.freedTokens).toBe(0);
  });

  it('首个保留 entry id 可选携带（压缩边界标识）', () => {
    const withBoundary = buildCompactionDivider(dividerInput({ firstKeptEntryId: 'm3' }));
    expect(withBoundary.firstKeptEntryId).toBe('m3');
    expect(buildCompactionDivider(dividerInput()).firstKeptEntryId).toBeUndefined();
  });

  it('节省展示关闭时省略 freedTokens 节省数字段（AC5 主进程侧）', () => {
    const divider = buildCompactionDivider(dividerInput(), { includeSavings: false });
    expect('freedTokens' in divider).toBe(false);
    // info 前后 token 数保留（徽标「前→后」展示字段，非节省数字段）
    expect(divider.tokensBefore).toBe(1000);
    expect(divider.tokensAfter).toBe(400);
  });

  it('节省展示缺省开启：结构含 freedTokens', () => {
    expect(buildCompactionDivider(dividerInput()).freedTokens).toBe(600);
    expect(buildCompactionDivider(dividerInput(), {}).freedTokens).toBe(600);
  });
});

describe('压缩方法归一', () => {
  it('值域覆盖软压缩/交接/快照/抖动/远程/已压缩', () => {
    expect([...COMPACTION_DIVIDER_METHODS]).toEqual([
      'soft',
      'handoff',
      'snapcompact',
      'shake',
      'remote',
      'compacted',
    ]);
  });

  it('已知方法原样保留', () => {
    for (const method of COMPACTION_DIVIDER_METHODS) {
      expect(isCompactionDividerMethod(method)).toBe(true);
      expect(normalizeCompactionDividerMethod(method)).toBe(method);
    }
  });

  it('未知方法与非法值回落 compacted', () => {
    expect(normalizeCompactionDividerMethod('unknown')).toBe('compacted');
    expect(normalizeCompactionDividerMethod(undefined)).toBe('compacted');
    expect(normalizeCompactionDividerMethod(null)).toBe('compacted');
    expect(normalizeCompactionDividerMethod(42)).toBe('compacted');
    expect(isCompactionDividerMethod('unknown')).toBe(false);
  });

  it('构建时写入归一后的方法', () => {
    expect(buildCompactionDivider(dividerInput({ method: 'soft' })).method).toBe('soft');
    expect(buildCompactionDivider(dividerInput({ method: 'remote' })).method).toBe('remote');
  });

  it('旧入参无 method 时回落 compacted', () => {
    expect(buildCompactionDivider(dividerInput()).method).toBe('compacted');
  });
});

describe('buildCompactionDividerMessage', () => {
  it('产出 role=user 的分隔线消息，meta 携带结构化数据', () => {
    const message = buildCompactionDividerMessage(dividerInput(), (role) => `id-${role}`);
    expect(message.id).toBe('id-assistant');
    expect(message.role).toBe('user');
    const divider = message.meta?.compactionDivider;
    expect(divider?.kind).toBe(COMPACTION_DIVIDER_KIND);
    expect(divider?.tokensBefore).toBe(1000);
    expect(divider?.tokensAfter).toBe(400);
  });

  it('正文为可读文案（渲染层优先读结构化 meta）', () => {
    const message = buildCompactionDividerMessage(dividerInput(), (role) => `id-${role}`);
    expect(message.content).toContain('10');
    expect(message.content).toContain('600');
  });

  it('节省展示关闭时正文不含节省数且 meta 无 freedTokens（AC5）', () => {
    const message = buildCompactionDividerMessage(dividerInput(), (role) => `id-${role}`, {
      includeSavings: false,
    });
    expect(message.content).not.toContain('600');
    expect(message.content).toContain('10');
    expect('freedTokens' in (message.meta?.compactionDivider ?? {})).toBe(false);
    // info 压缩边界标识不受节省开关影响（跳回压缩前入口依赖）
    expect(message.meta?.compactionDivider?.firstKeptEntryId).toBeUndefined();
    const withBoundary = buildCompactionDividerMessage(
      dividerInput({ firstKeptEntryId: 'm3' }),
      (role) => `id-${role}`,
      { includeSavings: false },
    );
    expect(withBoundary.meta?.compactionDivider?.firstKeptEntryId).toBe('m3');
  });
});

describe('isCompactionDividerMessage', () => {
  it('分隔线消息识别为真', () => {
    const message = buildCompactionDividerMessage(dividerInput(), () => 'd1');
    expect(isCompactionDividerMessage(message)).toBe(true);
  });

  it('普通消息与既有压缩卡不误判为分隔线', () => {
    expect(isCompactionDividerMessage({ role: 'user', content: 'hi' })).toBe(false);
    expect(
      isCompactionDividerMessage({
        role: 'user',
        content: '卡',
        meta: { compaction: { level: 'summary', compressedCount: 1, keptCount: 1, at: 1 } },
      }),
    ).toBe(false);
    expect(isCompactionDividerMessage({ role: 'user', meta: null })).toBe(false);
  });
});

describe('isSameCompactionBoundary', () => {
  it('同首个保留 entry 且同压缩前 token 数视为同一压缩点', () => {
    const a = buildCompactionDivider(dividerInput({ firstKeptEntryId: 'm3' }));
    const b = buildCompactionDivider(
      dividerInput({ firstKeptEntryId: 'm3', tokensAfter: 300 }),
    );
    expect(isSameCompactionBoundary(a, b)).toBe(true);
  });

  it('边界不同或压缩前 token 数不同视为不同压缩点', () => {
    const a = buildCompactionDivider(dividerInput({ firstKeptEntryId: 'm3' }));
    const b = buildCompactionDivider(dividerInput({ firstKeptEntryId: 'm5' }));
    const c = buildCompactionDivider(
      dividerInput({ firstKeptEntryId: 'm3', tokensBefore: 2000 }),
    );
    expect(isSameCompactionBoundary(a, b)).toBe(false);
    expect(isSameCompactionBoundary(a, c)).toBe(false);
  });
});

describe('suppressDuplicateDividers', () => {
  it('紧邻等价分隔线只保留最新一条（替换语义）', () => {
    const stale = buildCompactionDividerMessage(
      dividerInput({ firstKeptEntryId: 'm3', tokensAfter: 400 }),
      () => 'd1',
    );
    const rebuilt = buildCompactionDividerMessage(
      dividerInput({ firstKeptEntryId: 'm3', tokensAfter: 300, at: 222 }),
      () => 'd2',
    );
    const out = suppressDuplicateDividers([stale, rebuilt]);
    expect(out).toHaveLength(1);
    const kept = out[0];
    if (!kept || !isCompactionDividerMessage(kept)) {
      throw new Error('应保留最新分隔线');
    }
    expect(kept.id).toBe('d2');
    const meta = kept.meta?.compactionDivider;
    expect(meta?.at).toBe(222);
  });

  it('边界不同的紧邻分隔线全部保留（不同压缩点不抑制）', () => {
    const first = buildCompactionDividerMessage(dividerInput({ firstKeptEntryId: 'm3' }), () => 'd1');
    const second = buildCompactionDividerMessage(dividerInput({ firstKeptEntryId: 'm7' }), () => 'd2');
    expect(suppressDuplicateDividers([first, second])).toHaveLength(2);
  });

  it('中间隔有真实消息的分隔线全部保留', () => {
    const first = buildCompactionDividerMessage(dividerInput({ firstKeptEntryId: 'm3' }), () => 'd1');
    const real = { id: 'm8', role: 'user', content: '新消息' };
    const second = buildCompactionDividerMessage(
      dividerInput({ firstKeptEntryId: 'm3', at: 333 }),
      () => 'd2',
    );
    const out = suppressDuplicateDividers([first, real, second]);
    expect(out).toHaveLength(3);
  });

  it('单条分隔线与非分隔线序列原样保留', () => {
    const single = buildCompactionDividerMessage(dividerInput(), () => 'd1');
    expect(suppressDuplicateDividers([single])).toHaveLength(1);
    const plain = [
      { id: 'm1', role: 'user', content: 'a' },
      { id: 'm2', role: 'assistant', content: 'b' },
    ];
    expect(suppressDuplicateDividers(plain)).toEqual(plain);
    expect(suppressDuplicateDividers([])).toEqual([]);
  });

  it('抑制操作幂等：重复执行结果一致', () => {
    const stale = buildCompactionDividerMessage(dividerInput({ firstKeptEntryId: 'm3' }), () => 'd1');
    const rebuilt = buildCompactionDividerMessage(dividerInput({ firstKeptEntryId: 'm3' }), () => 'd2');
    const once = suppressDuplicateDividers([stale, rebuilt]);
    expect(suppressDuplicateDividers(once)).toEqual(once);
  });
});
