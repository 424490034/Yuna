/**
 * 会话转录索引测试
 *
 * 覆盖：构建、标题/转录查询、增量追加、文件缩短重建、删除清理、
 * 旧版会话兼容、子会话/顾问转录排除、未变更跳过。
 */

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

jest.mock('../../../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import { appendEntries, writeSessionFile } from '../sessionJsonlCore';
import { closeTranscriptIndex } from '../sessionTranscriptIndexDb';
import {
  defaultTranscriptIndexDbPath,
  listIndexedSessions,
  queryTranscriptMessages,
  queryTranscriptSessionIds,
  syncTranscriptIndex,
} from '../sessionTranscriptIndexCore';
import { wordQuery } from '../sessionSearchQueryCore';

/** 消息 entry */
function messageEntry(id: string, role: 'user' | 'assistant', content: string, timestamp: number): object {
  return { id, parentId: null, timestamp, kind: 'message', role, content };
}

/** 写入会话文件 */
async function writeSession(
  root: string,
  workspaceKey: string,
  threadId: string,
  title: string,
  entries: readonly object[],
): Promise<string> {
  const dir = path.join(root, workspaceKey);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${threadId}.jsonl`);
  await writeSessionFile(file, { threadId, workspaceKey, title, createdAt: 1 }, entries);
  return file;
}

/** 直接写入原始行（模拟旧版/异常文件） */
function writeRaw(file: string, lines: readonly string[]): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${lines.join('\n')}\n`, 'utf8');
}

describe('sessionTranscriptIndexCore', () => {
  let root = '';
  let dbPath = '';

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'session-index-'));
    dbPath = path.join(root, 'index', 'transcripts.db');
  });

  afterEach(() => {
    closeTranscriptIndex(dbPath);
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('构建索引并按转录词检索会话', async () => {
    await writeSession(root, 'ws-a', 't1', 'Git 工作流', [
      messageEntry('a1', 'user', 'git commit guide', 10),
      messageEntry('a2', 'assistant', 'then run git commit rebase', 20),
    ]);
    await writeSession(root, 'ws-b', 't2', 'Notes', [
      messageEntry('b1', 'user', 'unrelated words', 30),
    ]);

    const result = await syncTranscriptIndex({ sessionsRoot: root, dbPath });
    expect(result).toEqual({ outcome: 'synced', files: 2, messages: 3 });
    expect(listIndexedSessions(dbPath).map((file) => file.threadId).sort()).toEqual(['t1', 't2']);

    const words = wordQuery('git commit');
    expect(queryTranscriptSessionIds(words!.match, dbPath)).toEqual(['t1']);
    expect(queryTranscriptSessionIds(words!.match, dbPath, 'ws-b')).toEqual([]);

    const hits = queryTranscriptMessages({
      match: words!.match,
      sessionIds: ['t1'],
      perSession: 5,
      dbPath,
    });
    expect(hits.length).toBe(2);
    expect(hits[0].text).toContain('git');
  });

  it('增量追加只读取新增行，旧命中保留', async () => {
    const file = await writeSession(root, 'ws-a', 't1', 'Conversation', [
      messageEntry('a1', 'user', 'original git topic', 10),
    ]);
    await syncTranscriptIndex({ sessionsRoot: root, dbPath });

    await appendEntries(file, [messageEntry('a2', 'assistant', 'incremental keyword', 20)]);
    const second = await syncTranscriptIndex({ sessionsRoot: root, dbPath });
    expect(second).toEqual({ outcome: 'synced', files: 1, messages: 1 });
    expect(queryTranscriptSessionIds(wordQuery('incremental')!.match, dbPath)).toEqual(['t1']);
    expect(queryTranscriptSessionIds(wordQuery('git')!.match, dbPath)).toEqual(['t1']);

    const third = await syncTranscriptIndex({ sessionsRoot: root, dbPath });
    expect(third).toEqual({ outcome: 'synced', files: 0, messages: 0 });
  });

  it('增量追加标题变更后更新索引标题', async () => {
    const file = await writeSession(root, 'ws-a', 't1', 'Old title', [
      messageEntry('a1', 'user', 'body', 10),
    ]);
    await syncTranscriptIndex({ sessionsRoot: root, dbPath });

    await appendEntries(file, [{ id: 't-1', parentId: null, timestamp: 20, kind: 'title_change', title: 'New title' }]);
    await syncTranscriptIndex({ sessionsRoot: root, dbPath });
    expect(listIndexedSessions(dbPath)[0]?.title).toBe('New title');
  });

  it('文件缩短时重建索引，旧词失效', async () => {
    const file = await writeSession(root, 'ws-a', 't1', 'Rewrite', [
      messageEntry('a1', 'user', 'a very long original body mentioning git commit history', 10),
      messageEntry('a2', 'assistant', 'more original content to keep the file large enough', 20),
    ]);
    await syncTranscriptIndex({ sessionsRoot: root, dbPath });
    expect(queryTranscriptSessionIds(wordQuery('git')!.match, dbPath)).toEqual(['t1']);

    await writeSessionFile(file, { threadId: 't1', workspaceKey: 'ws-a', title: 'Rewrite', createdAt: 1 }, [
      messageEntry('n1', 'user', 'short fresh', 30),
    ]);
    await syncTranscriptIndex({ sessionsRoot: root, dbPath });

    expect(queryTranscriptSessionIds(wordQuery('git')!.match, dbPath)).toEqual([]);
    expect(queryTranscriptSessionIds(wordQuery('fresh')!.match, dbPath)).toEqual(['t1']);
  });

  it('删除文件后清理索引', async () => {
    await writeSession(root, 'ws-a', 't1', 'Keep', [messageEntry('a1', 'user', 'keep me', 10)]);
    const removed = await writeSession(root, 'ws-b', 't2', 'Remove', [
      messageEntry('b1', 'user', 'vanish topic', 20),
    ]);
    await syncTranscriptIndex({ sessionsRoot: root, dbPath });

    fs.rmSync(removed, { force: true });
    await syncTranscriptIndex({ sessionsRoot: root, dbPath });

    expect(listIndexedSessions(dbPath).map((file) => file.threadId)).toEqual(['t1']);
    expect(queryTranscriptSessionIds(wordQuery('vanish')!.match, dbPath)).toEqual([]);
  });

  it('旧版会话（无 v、type 字段、ISO 时间戳）可被索引', async () => {
    const file = path.join(root, 'ws-legacy', 't-legacy.jsonl');
    writeRaw(file, [
      JSON.stringify({ threadId: 't-legacy', workspaceKey: 'ws-legacy', createdAt: 1, title: '旧会话' }),
      JSON.stringify({
        id: 'l1',
        parentId: null,
        timestamp: new Date(1_700_000_000_000).toISOString(),
        type: 'message',
        role: 'user',
        content: 'legacy searchable topic',
      }),
    ]);

    await syncTranscriptIndex({ sessionsRoot: root, dbPath });
    expect(queryTranscriptSessionIds(wordQuery('legacy')!.match, dbPath)).toEqual(['t-legacy']);
    const hits = queryTranscriptMessages({
      match: wordQuery('legacy')!.match,
      sessionIds: ['t-legacy'],
      perSession: 5,
      dbPath,
    });
    expect(hits[0]?.at).toBe(1_700_000_000_000);
  });

  it('排除子会话与顾问转录', async () => {
    await writeSession(root, 'ws-a', 't1', 'Top', [messageEntry('a1', 'user', 'top level topic', 10)]);
    await writeSession(root, 'ws-a', '__advisor.reviewer', 'Adv', [
      messageEntry('c1', 'user', 'advisor secret topic', 20),
    ]);
    await writeSession(root, 'subagent_transcripts', 'child', 'Child', [
      messageEntry('d1', 'user', 'subagent secret topic', 30),
    ]);

    await syncTranscriptIndex({ sessionsRoot: root, dbPath });
    expect(queryTranscriptSessionIds(wordQuery('advisor')!.match, dbPath)).toEqual([]);
    expect(queryTranscriptSessionIds(wordQuery('subagent')!.match, dbPath)).toEqual([]);
    expect(listIndexedSessions(dbPath).map((file) => file.threadId)).toEqual(['t1']);
  });

  it('默认索引库路径位于会话根同级目录', () => {
    expect(defaultTranscriptIndexDbPath(root)).toBe(path.join(path.dirname(root), 'session-index', 'transcripts.db'));
  });
});
