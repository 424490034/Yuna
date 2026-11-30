/**
 * forkSessionCore 单测：新会话 id、分支锚点与父指针保留、写失败回退、来源会话不变。
 */

import { createForkSession, planForkSession, type ForkSessionPlan } from '../forkSessionCore';
import type { SessionEntry } from '../sessionEntriesCore';

// info 构造来源会话 entry 链：user → assistant → user → assistant
function buildSourceEntries(): SessionEntry[] {
  return [
    { id: 'e-u0', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: '第一问' },
    { id: 'e-a0', parentId: 'e-u0', timestamp: 2, kind: 'message', role: 'assistant', content: '第一答' },
    // info 用量 entry 带污染 activeLeafId：fork 时必须剥离，避免新会话 leaf 漂移
    { id: 'e-m0', parentId: 'e-a0', timestamp: 3, kind: 'model_usage', activeLeafId: 'e-u1' },
    { id: 'e-u1', parentId: 'e-m0', timestamp: 4, kind: 'message', role: 'user', content: '第二问' },
    { id: 'e-a1', parentId: 'e-u1', timestamp: 5, kind: 'message', role: 'assistant', content: '第二答' },
  ];
}

// info 固定入参：新会话 id 与时间可预期
const fixedInput = {
  source: { threadId: 'thread-src', workspaceKey: 'folder:demo', title: '来源会话' },
  mintSessionId: () => 'thread-new',
  now: () => 1000,
};

describe('planForkSession 规划', () => {
  it('生成独立新会话 id 并保留 root → 锚点的父指针链', () => {
    const entries = buildSourceEntries();
    const result = planForkSession({
      ...fixedInput,
      entries,
      targetEntryId: 'e-a0',
    });
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    const plan = result.plan;
    expect(plan.sessionId).toBe('thread-new');
    expect(plan.sessionId).not.toBe(fixedInput.source.threadId);
    expect(plan.anchorEntryId).toBe('e-a0');
    expect(plan.entries.map((entry) => entry.id)).toEqual(['e-u0', 'e-a0']);
    expect(plan.entries[0].parentId ?? null).toBeNull();
    expect(plan.entries[1].parentId).toBe('e-u0');
    expect(plan.origin).toEqual({ sessionId: 'thread-src', entryId: 'e-a0', forkedAt: 1000 });
  });

  it('复制时剥离 model_usage.activeLeafId 且不修改来源 entry', () => {
    const entries = buildSourceEntries();
    const result = planForkSession({
      ...fixedInput,
      entries,
      targetEntryId: 'e-u1',
    });
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    const usage = result.plan.entries.find((entry) => entry.kind === 'model_usage');
    expect(usage).toBeDefined();
    expect(usage && 'activeLeafId' in usage).toBe(false);
    // info 来源会话 entry 原样保留
    const sourceUsage = entries.find((entry) => entry.kind === 'model_usage');
    expect(sourceUsage && 'activeLeafId' in sourceUsage ? sourceUsage.activeLeafId : undefined).toBe('e-u1');
  });

  it('锚点不存在返回明确错误', () => {
    const result = planForkSession({
      ...fixedInput,
      entries: buildSourceEntries(),
      targetEntryId: 'e-missing',
    });
    expect(result).toEqual({ ok: false, error: 'fork-target-not-found' });
  });

  it('锚点非消息 entry 拒绝分叉', () => {
    const result = planForkSession({
      ...fixedInput,
      entries: buildSourceEntries(),
      targetEntryId: 'e-m0',
    });
    expect(result).toEqual({ ok: false, error: 'fork-target-not-message' });
  });

  it('父链断裂返回明确错误且不产出半成品规划', () => {
    const entries: SessionEntry[] = [
      { id: 'e-u0', parentId: 'e-orphan', timestamp: 1, kind: 'message', role: 'user', content: '孤立' },
    ];
    const result = planForkSession({
      ...fixedInput,
      entries,
      targetEntryId: 'e-u0',
    });
    expect(result).toEqual({ ok: false, error: 'fork-anchor-broken' });
  });
});

// info 构造可直接落盘的规划
function buildPlan(): ForkSessionPlan {
  return {
    sessionId: 'thread-new',
    workspaceKey: 'folder:demo',
    title: '来源会话',
    createdAt: 1000,
    anchorEntryId: 'e-a0',
    origin: { sessionId: 'thread-src', entryId: 'e-a0', forkedAt: 1000 },
    entries: buildSourceEntries(),
  };
}

describe('createForkSession 落盘与回退', () => {
  it('写入 header 携带来源元数据并返回成功', async () => {
    const writes: Array<{ file: string; header: unknown; entries: readonly SessionEntry[] }> = [];
    const result = await createForkSession({
      filePath: '/tmp/new.jsonl',
      plan: buildPlan(),
      io: {
        write: async (input) => {
          writes.push(input);
        },
        remove: async () => undefined,
      },
    });
    expect(result).toEqual({ ok: true });
    expect(writes).toHaveLength(1);
    expect(writes[0].file).toBe('/tmp/new.jsonl');
    expect(writes[0].header).toMatchObject({
      threadId: 'thread-new',
      workspaceKey: 'folder:demo',
      forkedFrom: { sessionId: 'thread-src', entryId: 'e-a0' },
    });
    expect(writes[0].entries).toHaveLength(5);
  });

  it('写失败清理半成品并返回明确错误，来源会话不变', async () => {
    const source = buildSourceEntries();
    const sourceSnapshot = JSON.parse(JSON.stringify(source)) as SessionEntry[];
    const removed: string[] = [];
    const plan: ForkSessionPlan = { ...buildPlan(), entries: source };
    const result = await createForkSession({
      filePath: '/tmp/new.jsonl',
      plan,
      io: {
        write: async () => {
          throw new Error('disk full');
        },
        remove: async (file) => {
          removed.push(file);
        },
      },
    });
    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    expect(result.error).toContain('fork-write-failed');
    expect(result.error).toContain('disk full');
    expect(removed).toEqual(['/tmp/new.jsonl']);
    // info 来源会话 entry 未被改写
    expect(source).toEqual(sourceSnapshot);
  });
});
