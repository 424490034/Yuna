/**
 * @jest-environment node
 */
// info memoryDeveloperInjectCore 测试：K6 developer 块共享预算渲染 + K7 legacy bank 救援钩子
// info 对应验收：合并块不超预算；空 summary 时 lessons 独占；救援仅召回、上限 64、损坏跳过

import {
  LEGACY_BANK_SCAN_LIMIT,
  createMemoryDeveloperInstructionsCache,
  extendRecallWithLegacyBanks,
  readLearnedSnapshotFromRoot,
  renderMemoryDeveloperBlock,
} from '../memoryDeveloperInjectCore';

describe('renderMemoryDeveloperBlock（summary+lessons 共享单一预算）', () => {
  it('合并块渲染包含摘要与教训两段', () => {
    const block = renderMemoryDeveloperBlock(
      { summary: '长期记忆摘要', learned: '先读后写' },
      { tokenLimit: 1000 },
    );
    expect(block).toContain('长期记忆摘要');
    expect(block).toContain('先读后写');
  });

  it('summary 耗尽预算时 lessons 先弃（合并块只含摘要段）', () => {
    const summary = 's'.repeat(4000);
    const block = renderMemoryDeveloperBlock(
      { summary, learned: '这一段应当被弃置' },
      { tokenLimit: 1000 },
    );
    // info 摘要占满 1000 token 预算 → 教训预算为 0 → 教训段整体弃置
    expect(block).toContain(summary);
    expect(block).not.toContain('这一段应当被弃置');
    expect(block).not.toContain('沉淀教训');
  });

  it('空 summary 时 lessons 独占预算', () => {
    const learned = 'l'.repeat(100);
    const block = renderMemoryDeveloperBlock({ learned }, { tokenLimit: 1000 });
    expect(block).toContain(learned);
    expect(block).not.toContain('记忆上下文');
  });

  it('双空输入返回 undefined（零注入）', () => {
    expect(renderMemoryDeveloperBlock({}, { tokenLimit: 1000 })).toBeUndefined();
    expect(
      renderMemoryDeveloperBlock({ summary: '   ', learned: '' }, { tokenLimit: 1000 }),
    ).toBeUndefined();
  });

  it('未传 tokenLimit 时使用缺省预算（5000 token）', () => {
    const summary = 'a'.repeat(25000);
    const block = renderMemoryDeveloperBlock({ summary, learned: '被弃置的教训' });
    // info 5000 token = 20000 chars，摘要截断占满预算 → 教训弃置
    expect(block).toContain('…');
    expect(block).not.toContain('被弃置的教训');
  });
});

describe('createMemoryDeveloperInstructionsCache（按会话/按根双缓存）', () => {
  it('会话缓存命中同一值；会话键变化视为新会话', () => {
    const cache = createMemoryDeveloperInstructionsCache();
    cache.setSession('thread-1', { sessionKey: 'thread-1', value: 'block-v1' });
    expect(cache.getSession('thread-1')?.value).toBe('block-v1');
    expect(cache.getSession('thread-2')).toBeUndefined();
    cache.clearSession('thread-1');
    expect(cache.getSession('thread-1')).toBeUndefined();
  });

  it('根快照缓存读写一致', () => {
    const cache = createMemoryDeveloperInstructionsCache();
    cache.setRootSnapshot('root-a', { summary: 's', learned: 'l' });
    expect(cache.getRootSnapshot('root-a')).toEqual({ summary: 's', learned: 'l' });
    expect(cache.getRootSnapshot('root-b')).toBeUndefined();
  });
});

describe('extendRecallWithLegacyBanks（K7 救援钩子）', () => {
  it('候选为空（目录缺失/无 bank）原集返回', async () => {
    const out = await extendRecallWithLegacyBanks({
      resolvedBanks: ['proj-a'],
      listBanks: async () => [],
      probeBank: async () => true,
    });
    expect(out).toEqual(['proj-a']);
  });

  it('全部行 cwd 匹配的旧 bank 追加进召回集（仅召回，不改入参）', async () => {
    const resolved = ['proj-a'];
    const out = await extendRecallWithLegacyBanks({
      resolvedBanks: resolved,
      listBanks: async () => ['legacy-1', 'legacy-2'],
      probeBank: async (bank) => bank === 'legacy-1',
    });
    expect(out).toEqual(['proj-a', 'legacy-1']);
    // info 入参集合不被改写（救援仅扩召回，不触碰写入 bank）
    expect(resolved).toEqual(['proj-a']);
  });

  it('损坏 bank（probe 抛错）静默跳过，其余照常救援', async () => {
    const out = await extendRecallWithLegacyBanks({
      resolvedBanks: [],
      listBanks: async () => ['corrupt', 'healthy'],
      probeBank: async (bank) => {
        if (bank === 'corrupt') {
          throw new Error('broken db');
        }
        return true;
      },
    });
    expect(out).toEqual(['healthy']);
  });

  it('扫描上限 64：超量候选仅扫描前 64 个', async () => {
    const candidates = Array.from({ length: LEGACY_BANK_SCAN_LIMIT + 10 }, (_, i) => `bank-${i}`);
    let probed = 0;
    const out = await extendRecallWithLegacyBanks({
      resolvedBanks: [],
      listBanks: async () => candidates,
      probeBank: async () => {
        probed += 1;
        return true;
      },
    });
    expect(probed).toBe(LEGACY_BANK_SCAN_LIMIT);
    expect(out).toHaveLength(LEGACY_BANK_SCAN_LIMIT);
  });

  it('已在召回集内的候选不重复扫描', async () => {
    let probed = 0;
    const out = await extendRecallWithLegacyBanks({
      resolvedBanks: ['known'],
      listBanks: async () => ['known', 'fresh'],
      probeBank: async () => {
        probed += 1;
        return true;
      },
    });
    expect(probed).toBe(1);
    expect(out).toEqual(['known', 'fresh']);
  });
});

describe('readLearnedSnapshotFromRoot（K6 偏差② learned 独立数据源接线）', () => {
  it('learned.md 沉淀教训作为 learned 槽位数据；经中立化与共享预算渲染', async () => {
    const os = await import('node:os');
    const fs = await import('node:fs/promises');
    const path = await import('node:path');
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'learned-snapshot-'));
    try {
      // info 手改形态文件（含注入向量）：读取侧二次中立化保证安全注入
      await fs.writeFile(path.join(root, 'learned.md'), '- `沉淀`教训A\n- 教训B\n', 'utf-8');
      const snapshot = await readLearnedSnapshotFromRoot(root);
      expect(snapshot.learned).toBeDefined();
      expect(snapshot.learned).not.toContain('`');
      expect(snapshot.learned).toContain('沉淀教训A');
      // info 快照经共享预算渲染管线产出 developer 块（教训独占预算形态）
      const block = renderMemoryDeveloperBlock(snapshot, { tokenLimit: 1000 });
      expect(block).toContain('沉淀教训A');
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });

  it('无 learned.md 时 learned 槽位缺省（零注入由渲染层判定）', async () => {
    const os = await import('node:os');
    const fs = await import('node:fs/promises');
    const path = await import('node:path');
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'learned-empty-'));
    try {
      const snapshot = await readLearnedSnapshotFromRoot(root);
      expect(snapshot.learned).toBeUndefined();
      expect(renderMemoryDeveloperBlock(snapshot, { tokenLimit: 1000 })).toBeUndefined();
    } finally {
      await fs.rm(root, { recursive: true, force: true });
    }
  });
});
