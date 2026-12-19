/**
 * 会话续写链核心与存储接线测试
 *
 * 覆盖：仅 header 预筛解析、直接续写筛选、最新副本链选择（含环保护）、
 * 以及 loadSession 跟随续写副本后读写同口径。
 */
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { randomUUID } from 'node:crypto';

import {
  parseContinuationHead,
  resolveContinuationChain,
  selectDirectContinuations,
  type ContinuationHeadCandidate,
} from './sessionContinuationCore';
import {
  appendMessageEntry,
  loadSession,
  readSessionEntries,
  registerSessionContinuation,
  sessionFilePath,
  type SessionThreadMeta,
} from './sessionStoreCore';
import { writeSessionFile } from './sessionJsonlCore';

/** 建临时目录 */
async function makeTempDir(): Promise<string> {
  const dir = path.join(os.tmpdir(), `yuna-continuation-${randomUUID()}`);
  await fs.mkdir(dir, { recursive: true });
  return dir;
}

/** 候选构造 */
function candidate(input: {
  file: string;
  threadId: string;
  continuationOf?: string;
  createdAt?: number;
}): ContinuationHeadCandidate {
  return {
    file: input.file,
    threadId: input.threadId,
    createdAt: input.createdAt ?? 0,
    ...(input.continuationOf ? { continuationOf: input.continuationOf } : {}),
  };
}

describe('sessionContinuationCore · 头部预筛', () => {
  it('只消费首行 header，忽略后续 entry 行', () => {
    const prefix = `${JSON.stringify({
      threadId: 't1',
      createdAt: 100,
      continuationOf: 'root',
      title: '标题',
    })}\n${JSON.stringify({ id: 'e1', kind: 'message', content: '正文' })}\n`;
    expect(parseContinuationHead(prefix)).toEqual({
      threadId: 't1',
      createdAt: 100,
      continuationOf: 'root',
    });
  });

  it('缺 threadId 或首行损坏时返回 undefined', () => {
    expect(parseContinuationHead('')).toBeUndefined();
    expect(parseContinuationHead('not-json\n')).toBeUndefined();
    expect(parseContinuationHead(`${JSON.stringify({ createdAt: 1 })}\n`)).toBeUndefined();
  });
});

describe('sessionContinuationCore · 链选择', () => {
  it('按创建时间取最新直接续写副本', () => {
    const candidates = [
      candidate({ file: 'a.jsonl', threadId: 'c1', continuationOf: 'root', createdAt: 1 }),
      candidate({ file: 'b.jsonl', threadId: 'c2', continuationOf: 'root', createdAt: 2 }),
      candidate({ file: 'c.jsonl', threadId: 'other', continuationOf: 'root', createdAt: 3 }),
    ];
    expect(selectDirectContinuations(candidates, 'root').map((item) => item.threadId)).toEqual([
      'c1',
      'c2',
      'other',
    ]);
    expect(resolveContinuationChain({ threadId: 'root', candidates })).toMatchObject({
      file: 'c.jsonl',
      threadId: 'other',
    });
  });

  it('沿链继续跟随并保留完整路径', () => {
    const candidates = [
      candidate({ file: 'a.jsonl', threadId: 'c1', continuationOf: 'root', createdAt: 1 }),
      candidate({ file: 'b.jsonl', threadId: 'c2', continuationOf: 'c1', createdAt: 2 }),
    ];
    const resolved = resolveContinuationChain({ threadId: 'root', candidates });
    expect(resolved).toEqual({ file: 'b.jsonl', threadId: 'c2', chain: ['a.jsonl', 'b.jsonl'] });
  });

  it('环引用不导致死循环，且按 since 过滤过早副本', () => {
    const candidates = [
      candidate({ file: 'a.jsonl', threadId: 'c1', continuationOf: 'root', createdAt: 1 }),
      candidate({ file: 'b.jsonl', threadId: 'root', continuationOf: 'c1', createdAt: 2 }),
      candidate({ file: 'old.jsonl', threadId: 'c2', continuationOf: 'root', createdAt: 5 }),
    ];
    expect(
      resolveContinuationChain({ threadId: 'root', candidates, since: 10 }),
    ).toBeUndefined();
    expect(
      resolveContinuationChain({ threadId: 'root', candidates })?.threadId,
    ).toBe('c2');
  });
});

describe('sessionStoreCore · 续写副本读写同源', () => {
  it('loadSession 跟随最新副本，后续写入落到副本文件', async () => {
    const root = await makeTempDir();
    const workspaceKey = 'ws';
    const threadId = 'thread-continuation';
    const meta: SessionThreadMeta = { workspaceKey, title: '续写会话', createdAt: 1 };
    const baseFile = path.join(root, workspaceKey, `${threadId}.jsonl`);
    const copyFile = path.join(root, workspaceKey, `${threadId}-copy.jsonl`);
    await fs.mkdir(path.dirname(baseFile), { recursive: true });
    await writeSessionFile(baseFile, { threadId, workspaceKey, title: '续写会话', createdAt: 1 }, [
      { id: 'base-1', parentId: null, timestamp: 1, kind: 'message', role: 'user', content: '源消息' },
    ]);
    await writeSessionFile(
      copyFile,
      { threadId: 'thread-continuation-copy', workspaceKey, title: '续写副本', createdAt: 10, continuationOf: threadId },
      [
        { id: 'copy-1', parentId: null, timestamp: 10, kind: 'message', role: 'user', content: '副本消息' },
      ],
    );
    // info 清理进程内路由，避免其它用例影响
    registerSessionContinuation(baseFile, baseFile);
    const loaded = await loadSession({ root, meta, threadId });
    expect(loaded.source).toBe('jsonl');
    expect(loaded.messages.map((message) => message.content)).toEqual(['副本消息']);
    // info 路由登记后写入跟随副本文件
    expect(sessionFilePath({ root, workspaceKey, threadId })).toBe(copyFile);
    const appended = await appendMessageEntry({
      root,
      meta,
      threadId,
      message: { id: 'copy-2', role: 'assistant', content: '后续回复' },
    });
    expect(appended.ok).toBe(true);
    const entries = await readSessionEntries(copyFile);
    expect(entries.map((entry) => entry.id)).toContain('copy-2');
    const baseEntries = await readSessionEntries(baseFile);
    expect(baseEntries.map((entry) => entry.id)).toEqual(['base-1']);
  });
});
