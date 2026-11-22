/**
 * 归档检索 RPC 单测
 *
 * 覆盖：经 nodeServer 会话包路由检索转录、空检索词短路、无命中空态、工作区范围。
 */

import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

jest.mock('../../../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import { writeSessionFile } from '../sessionJsonlCore';
import { sessionFilePath } from '../sessionStoreCore';
import { defaultTranscriptIndexDbPath } from '../sessionTranscriptIndexCore';
import { closeTranscriptIndex } from '../sessionTranscriptIndexDb';
import { createFsSessionPackStorage } from '../sessionPackStorage';
import {
  handleSessionPackRpc,
  type SessionPackRpcDeps,
} from '../../../../nodeServer/server/ideAsync/sessionPackRpc';

/** 一条消息 entry */
function messageEntry(id: string, role: 'user' | 'assistant', content: string, at: number): object {
  return { id, parentId: null, timestamp: at, kind: 'message', role, content };
}

/** 写入一个会话文件 */
async function writeSession(
  root: string,
  workspaceKey: string,
  threadId: string,
  title: string,
  entries: readonly object[],
): Promise<void> {
  const file = sessionFilePath({ root, workspaceKey, threadId });
  await fs.mkdir(path.dirname(file), { recursive: true });
  await writeSessionFile(
    file,
    { threadId, workspaceKey, title, createdAt: 1_700_000_000_000 },
    entries,
  );
}

/** 构造测试依赖与临时会话根 */
async function prepareDeps(): Promise<{ tempRoot: string; deps: SessionPackRpcDeps }> {
  const tempRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'session-pack-search-'));
  const sessionRoot = path.join(tempRoot, 'sessions');
  await fs.mkdir(sessionRoot, { recursive: true });
  return {
    tempRoot,
    deps: {
      storage: createFsSessionPackStorage({ sessionRoot }),
      packsDirectory: path.join(tempRoot, 'packs'),
      sessionRoot,
      foreignClaudeRoot: path.join(tempRoot, 'claude'),
      foreignCodexRoot: path.join(tempRoot, 'codex'),
      transcriptsRoot: path.join(tempRoot, 'subagent_transcripts'),
    },
  };
}

describe('sessionPackRpc archive-search', () => {
  let tempRoot = '';
  let deps: SessionPackRpcDeps;

  beforeEach(async () => {
    ({ tempRoot, deps } = await prepareDeps());
  });

  afterEach(async () => {
    closeTranscriptIndex(defaultTranscriptIndexDbPath(deps.sessionRoot));
    await fs.rm(tempRoot, { recursive: true, force: true });
  });

  it('按转录内容检索并返回命中片段与标题', async () => {
    await writeSession(deps.sessionRoot, 'ws-a', 't1', '发布记录', [
      messageEntry('a1', 'user', 'please review the release checklist', 10),
      messageEntry('a2', 'assistant', 'release checklist looks good', 20),
    ]);

    const result = await handleSessionPackRpc({ action: 'archive-search', query: 'release checklist' }, deps);
    expect(result.ok).toBe(true);
    expect(result.caughtUp).toBe(true);
    expect(result.records).toHaveLength(1);
    const hit = result.records?.[0];
    expect(hit?.threadId).toBe('t1');
    expect(hit?.title).toBe('发布记录');
    expect(hit?.matches.every((match) => match.text.includes('release checklist'))).toBe(true);
    expect(result.text).toContain('发布记录');
  });

  it('空检索词短路返回空结果', async () => {
    const result = await handleSessionPackRpc({ action: 'archive-search', query: '   ' }, deps);
    expect(result.ok).toBe(true);
    expect(result.records).toEqual([]);
    expect(result.caughtUp).toBe(true);
  });

  it('无命中时返回空结果与说明文本', async () => {
    await writeSession(deps.sessionRoot, 'ws-a', 't1', 'Title', [
      messageEntry('a1', 'user', 'hello world', 10),
    ]);
    const result = await handleSessionPackRpc({ action: 'archive-search', query: 'missingterm' }, deps);
    expect(result.ok).toBe(true);
    expect(result.records).toEqual([]);
    expect(result.text).toContain('没有');
  });

  it('按工作区范围限定命中', async () => {
    await writeSession(deps.sessionRoot, 'ws-a', 't1', 'Alpha', [
      messageEntry('a1', 'user', 'shared keyword', 10),
    ]);
    await writeSession(deps.sessionRoot, 'ws-b', 't2', 'Beta', [
      messageEntry('b1', 'user', 'shared keyword', 20),
    ]);

    const all = await handleSessionPackRpc({ action: 'archive-search', query: 'shared' }, deps);
    expect(all.records?.map((hit) => hit.threadId).sort()).toEqual(['t1', 't2']);

    const scoped = await handleSessionPackRpc(
      { action: 'archive-search', query: 'shared', workspaceKey: 'ws-b' },
      deps,
    );
    expect(scoped.records?.map((hit) => hit.threadId)).toEqual(['t2']);
  });
});
