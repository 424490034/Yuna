/**
 * archive 会话检索测试
 *
 * 覆盖：转录命中片段、标题命中、工作区范围、结果上限、空结果与文本渲染。
 */

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

jest.mock('../../../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import { writeSessionFile } from '../sessionJsonlCore';
import { searchArchiveSessions } from '../sessionArchiveSearchCore';
import { closeTranscriptIndex } from '../sessionTranscriptIndexDb';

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

describe('sessionArchiveSearchCore', () => {
  let root = '';
  let dbPath = '';

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'session-archive-'));
    dbPath = path.join(root, 'index', 'transcripts.db');
  });

  afterEach(() => {
    closeTranscriptIndex(dbPath);
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('按转录内容命中并整形片段', async () => {
    await writeSession(root, 'ws-a', 't1', '工作记录', [
      messageEntry('a1', 'user', 'please review the git commit history', 10),
      messageEntry('a2', 'assistant', 'the git commit message is clear', 20),
    ]);

    const result = await searchArchiveSessions({ query: 'git commit', sessionsRoot: root, dbPath });
    expect(result.caughtUp).toBe(true);
    expect(result.records).toHaveLength(1);
    const hit = result.records[0];
    expect(hit.threadId).toBe('t1');
    expect(hit.title).toBe('工作记录');
    expect(hit.messages).toBe(2);
    expect(hit.matches.map((match) => match.source).sort()).toEqual(['assistant', 'user']);
    expect(hit.matches.every((match) => match.text.includes('git commit'))).toBe(true);
    expect(result.text).toContain('工作记录');
  });

  it('标题命中并附标题来源', async () => {
    await writeSession(root, 'ws-a', 't1', 'Release checklist', [
      messageEntry('a1', 'user', 'no matching body here', 10),
    ]);

    const result = await searchArchiveSessions({ query: 'checklist', sessionsRoot: root, dbPath });
    expect(result.records).toHaveLength(1);
    expect(result.records[0].matches).toEqual([{ source: 'title', text: 'Release checklist', at: null }]);
  });

  it('工作区范围限定结果', async () => {
    await writeSession(root, 'ws-a', 't1', 'Alpha', [messageEntry('a1', 'user', 'shared keyword', 10)]);
    await writeSession(root, 'ws-b', 't2', 'Beta', [messageEntry('b1', 'user', 'shared keyword', 20)]);

    const all = await searchArchiveSessions({ query: 'shared', sessionsRoot: root, dbPath });
    expect(all.records.map((hit) => hit.threadId).sort()).toEqual(['t1', 't2']);

    const scoped = await searchArchiveSessions({ query: 'shared', sessionsRoot: root, dbPath, workspaceKey: 'ws-b' });
    expect(scoped.records.map((hit) => hit.threadId)).toEqual(['t2']);
  });

  it('结果上限按最近活动倒序截取', async () => {
    const older = await writeSession(root, 'ws-a', 't1', 'Older', [
      messageEntry('a1', 'user', 'common topic', 10),
    ]);
    const newer = await writeSession(root, 'ws-b', 't2', 'Newer', [
      messageEntry('b1', 'user', 'common topic', 20),
    ]);
    fs.utimesSync(older, new Date(1_000), new Date(1_000));
    fs.utimesSync(newer, new Date(2_000), new Date(2_000));

    const result = await searchArchiveSessions({ query: 'common', sessionsRoot: root, dbPath, limit: 1 });
    expect(result.records.map((hit) => hit.threadId)).toEqual(['t2']);
  });

  it('无命中时返回空结果并说明', async () => {
    await writeSession(root, 'ws-a', 't1', 'Title', [messageEntry('a1', 'user', 'hello world', 10)]);
    const result = await searchArchiveSessions({ query: 'missingterm', sessionsRoot: root, dbPath });
    expect(result.records).toEqual([]);
    expect(result.text).toContain('没有');
  });
});
