/**
 * turnContextCore 测试 — 轮次上下文注入纯核心
 * 覆盖：上下文块拼接 / 最后一条 user 消息注入 / 线程级快照缓存复用与容量清理
 */
import {
  appendTurnContextToLastUser,
  buildTurnContextSection,
  createThreadScopedSnapshotCache,
} from '../turnContextCore';

describe('buildTurnContextSection', () => {
  it('空块列表返回 null', () => {
    expect(buildTurnContextSection([])).toBeNull();
  });

  it('全空白块返回 null', () => {
    expect(buildTurnContextSection(['  ', '\n'])).toBeNull();
  });

  it('单块拼接固定标题并去除首尾空白', () => {
    const section = buildTurnContextSection(['  git 快照内容  ']);
    expect(section).toContain('【本轮上下文快照】');
    expect(section).toContain('git 快照内容');
    expect(section?.startsWith('【本轮上下文快照】')).toBe(true);
  });

  it('多块按空行分隔拼接', () => {
    const section = buildTurnContextSection(['块A', '块B']);
    expect(section).toContain('块A');
    expect(section).toContain('块B');
    expect(section?.indexOf('块A')).toBeLessThan(section?.indexOf('块B') ?? 0);
  });
});

describe('appendTurnContextToLastUser', () => {
  it('追加到最后一条 user 消息尾部（含分隔符）', () => {
    const history = [
      { role: 'user', content: '第一条' },
      { role: 'assistant', content: '回复' },
      { role: 'user', content: '第二条' },
    ];
    const next = appendTurnContextToLastUser(history, '【本轮上下文快照】\n\nGIT');
    expect(next[2].content).toBe('第二条\n\n---\n\n【本轮上下文快照】\n\nGIT');
    // info 前缀消息不受影响
    expect(next[0].content).toBe('第一条');
    expect(next[1].content).toBe('回复');
  });

  it('最后一条是 assistant 时注入到历史中最后一条 user 消息', () => {
    const history = [
      { role: 'user', content: '用户消息' },
      { role: 'assistant', content: '助手消息' },
    ];
    const next = appendTurnContextToLastUser(history, 'CTX');
    expect(next[0].content).toContain('CTX');
    expect(next[1].content).toBe('助手消息');
  });

  it('无 user 消息时原样返回', () => {
    const history = [{ role: 'assistant', content: '仅助手' }];
    const next = appendTurnContextToLastUser(history, 'CTX');
    expect(next).toBe(history);
  });

  it('不修改原数组（纯函数）', () => {
    const history = [{ role: 'user', content: '原始' }];
    const next = appendTurnContextToLastUser(history, 'CTX');
    expect(history[0].content).toBe('原始');
    expect(next[0].content).not.toBe(history[0].content);
  });

  it('section 为空时原样返回', () => {
    const history = [{ role: 'user', content: '原始' }];
    expect(appendTurnContextToLastUser(history, '')).toBe(history);
    expect(appendTurnContextToLastUser(history, '   ')).toBe(history);
  });
});

describe('createThreadScopedSnapshotCache', () => {
  it('同 key 只计算一次（跨轮字节稳定）', async () => {
    const cache = createThreadScopedSnapshotCache<string>();
    let calls = 0;
    const compute = async () => {
      calls += 1;
      return `snapshot-${calls}`;
    };
    const first = await cache.get('t1', compute);
    const second = await cache.get('t1', compute);
    expect(first).toBe('snapshot-1');
    expect(second).toBe('snapshot-1');
    expect(calls).toBe(1);
  });

  it('不同 key 相互隔离', async () => {
    const cache = createThreadScopedSnapshotCache<string>();
    const a = await cache.get('t1', async () => 'A');
    const b = await cache.get('t2', async () => 'B');
    expect(a).toBe('A');
    expect(b).toBe('B');
  });

  it('超过容量上限时淘汰最早条目', async () => {
    const cache = createThreadScopedSnapshotCache<string>(2);
    let calls = 0;
    const compute = async () => {
      calls += 1;
      return `v${calls}`;
    };
    await cache.get('t1', compute);
    await cache.get('t2', compute);
    // info 容量 2：写入 t3 后 t1 被淘汰，再次读取 t1 触发重算
    await cache.get('t3', compute);
    await cache.get('t1', compute);
    expect(calls).toBe(4);
  });

  it('falsy 值（空串）视为有效快照命中，不再重算', async () => {
    const cache = createThreadScopedSnapshotCache<string>();
    let calls = 0;
    const compute = async () => {
      calls += 1;
      return '';
    };
    const first = await cache.get('t1', compute);
    const second = await cache.get('t1', compute);
    expect(first).toBe('');
    expect(second).toBe('');
    expect(calls).toBe(1);
  });
});
