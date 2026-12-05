/**
 * fork 计费基线测试：spendSinceFork 减基线不为负、旧 fork 零漂移、
 * (entryId,timestamp) 父前缀去重、header 可选字段往返。
 */

import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  createForkSession,
  planForkSession,
  type ForkSessionPlan,
} from '../forkSessionCore';
import {
  dedupeInheritedEntries,
  spendSinceFork,
  type SessionEntry,
} from '../sessionEntriesCore';
import {
  encodeHeaderLine,
  parseHeaderLineSafe,
  readSessionHeader,
  writeSessionFile,
} from '../sessionJsonlCore';

// info 构造最小来源会话链：user → assistant
function sourceEntries(): SessionEntry[] {
  return [
    { id: 'e-u0', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: '问' },
    { id: 'e-a0', parentId: 'e-u0', timestamp: 2, kind: 'message', role: 'assistant', content: '答' },
  ];
}

describe('spendSinceFork', () => {
  it('减去基线且不为负', () => {
    const result = spendSinceFork(
      { own: 3, subagents: 2, aiuNano: 100 },
      { own: 1, subagents: 2.5, aiuNano: 40 },
    );
    expect(result).toEqual({ own: 2, subagents: 0, aiuNano: 60 });
  });

  it('旧 fork 无基线时保持原值零漂移', () => {
    const total = { own: 3.5, subagents: 1.25, aiuNano: 12 };
    expect(spendSinceFork(total)).toEqual(total);
  });

  it('基线缺失 AI credits 时保留当前已知值', () => {
    expect(spendSinceFork({ own: 1, subagents: 0, aiuNano: 9 }, { own: 0, subagents: 0 })).toEqual({
      own: 1,
      subagents: 0,
      aiuNano: 9,
    });
  });
});

describe('dedupeInheritedEntries', () => {
  it('按 (entryId,timestamp) 去重父前缀，父子各算一次', () => {
    const parent: SessionEntry[] = sourceEntries();
    // info 子会话复制父前缀，再追加自己的消息
    const child: SessionEntry[] = [
      ...sourceEntries(),
      { id: 'e-u1', parentId: 'e-a0', timestamp: 3, kind: 'message', role: 'user', content: '追问' },
    ];
    const combined = dedupeInheritedEntries([...parent, ...child]);
    expect(combined.map((entry) => entry.id)).toEqual(['e-u0', 'e-a0', 'e-u1']);
  });

  it('同 id 不同时间戳视为不同 entry', () => {
    const deduped = dedupeInheritedEntries([
      { id: 'e1', timestamp: 1 },
      { id: 'e1', timestamp: 2 },
    ]);
    expect(deduped).toHaveLength(2);
  });
});

describe('会话 header 可选基线字段', () => {
  it('含继承前缀与花费基线时可往返解析', () => {
    const line = encodeHeaderLine({
      threadId: 'thread-new',
      workspaceKey: 'folder:demo',
      title: '分叉',
      createdAt: 10,
      forkedFrom: { sessionId: 'thread-src', entryId: 'e-a0' },
      inheritedThroughEntryId: 'e-a0',
      forkBaseline: { own: 1.5, subagents: 0.5, aiuNano: 7 },
    });
    const header = parseHeaderLineSafe(line);
    expect(header.inheritedThroughEntryId).toBe('e-a0');
    expect(header.forkBaseline).toEqual({ own: 1.5, subagents: 0.5, aiuNano: 7 });
  });

  it('旧 header 无基线字段时保持缺省', () => {
    const line = encodeHeaderLine({
      threadId: 'thread-old',
      workspaceKey: 'folder:demo',
      title: '旧会话',
      createdAt: 1,
    });
    const header = parseHeaderLineSafe(line);
    expect(header.inheritedThroughEntryId).toBeUndefined();
    expect(header.forkBaseline).toBeUndefined();
  });
});

describe('fork 规划与落盘携带基线', () => {
  const fixedInput = {
    source: { threadId: 'thread-src', workspaceKey: 'folder:demo', title: '来源' },
    mintSessionId: () => 'thread-new',
    now: () => 1000,
  };

  it('规划结果记录继承前缀与基线', () => {
    const result = planForkSession({
      ...fixedInput,
      entries: sourceEntries(),
      targetEntryId: 'e-a0',
      forkBaseline: { own: 2, subagents: 1 },
    });
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.plan.inheritedThroughEntryId).toBe('e-a0');
    expect(result.plan.forkBaseline).toEqual({ own: 2, subagents: 1 });
  });

  it('落盘 header 写入继承前缀与基线', async () => {
    const plan: ForkSessionPlan = {
      sessionId: 'thread-new',
      workspaceKey: 'folder:demo',
      title: '来源',
      createdAt: 1000,
      anchorEntryId: 'e-a0',
      origin: { sessionId: 'thread-src', entryId: 'e-a0', forkedAt: 1000 },
      inheritedThroughEntryId: 'e-a0',
      forkBaseline: { own: 2, subagents: 1 },
      entries: sourceEntries(),
    };
    const headers: unknown[] = [];
    const result = await createForkSession({
      filePath: '/tmp/new.jsonl',
      plan,
      io: {
        write: async (input) => {
          headers.push(input.header);
        },
        remove: async () => undefined,
      },
    });
    expect(result).toEqual({ ok: true });
    expect(headers[0]).toMatchObject({
      inheritedThroughEntryId: 'e-a0',
      forkBaseline: { own: 2, subagents: 1 },
    });
  });
});

describe('readSessionHeader', () => {
  it('轻读首行并透传 fork 基线', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'session-header-'));
    const file = path.join(dir, 'thread.jsonl');
    try {
      await writeSessionFile(
        file,
        {
          threadId: 'thread-new',
          workspaceKey: 'folder:demo',
          title: '分叉',
          createdAt: 10,
          forkBaseline: { own: 1, subagents: 0.5 },
        },
        [],
      );
      const header = await readSessionHeader(file);
      expect(header?.forkBaseline).toEqual({ own: 1, subagents: 0.5 });
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });

  it('文件缺失时返回 undefined', async () => {
    await expect(
      readSessionHeader(path.join(os.tmpdir(), 'missing-session-header.jsonl')),
    ).resolves.toBeUndefined();
  });
});
