/**
 * 会话转录索引 FTS5 能力与降级测试
 *
 * 覆盖：FTS5 可用、能力不可用降级 LIKE、FTS 索引损坏时查询降级不崩溃、
 * 显式修复从降级恢复 FTS5、FTS 收录丢失时打开即自动重建。
 */

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

jest.mock('../../../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import { writeSessionFile } from '../sessionJsonlCore';
import { wordQuery } from '../sessionSearchQueryCore';
import {
  inspectTranscriptIndex,
  queryTranscriptMessages,
  queryTranscriptSessionIds,
  repairTranscriptIndex,
  syncTranscriptIndex,
} from '../sessionTranscriptIndexCore';
import { closeTranscriptIndex } from '../sessionTranscriptIndexDb';
import { searchArchiveSessions } from '../sessionArchiveSearchCore';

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

/** 取出检索词匹配表达式 */
function matchOf(query: string): string {
  const words = wordQuery(query);
  if (!words) {
    throw new Error(`无检索词: ${query}`);
  }
  return words.match;
}

/** 读取库中的表名列表 */
function schemaTables(dbPath: string): string[] {
  const db = new DatabaseSync(dbPath);
  try {
    const rows = db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table'").all() as unknown as {
      name: string;
    }[];
    return rows.map((row) => row.name);
  } finally {
    db.close();
  }
}

/** 在指定库上执行一次写操作（模拟外部损坏） */
function execOnDatabase(dbPath: string, sql: string): void {
  const db = new DatabaseSync(dbPath);
  try {
    db.exec(sql);
  } finally {
    db.close();
  }
}

describe('sessionTranscriptIndexFts', () => {
  let root = '';
  let dbPath = '';

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'session-index-fts-'));
    dbPath = path.join(root, 'index', 'transcripts.db');
  });

  afterEach(() => {
    closeTranscriptIndex(dbPath);
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('FTS5 可用时走全文检索并给出诊断', async () => {
    await writeSession(root, 'ws-a', 't1', 'FTS', [messageEntry('a1', 'user', 'fts marker keyword', 10)]);

    const sync = await syncTranscriptIndex({ sessionsRoot: root, dbPath });
    expect(sync).toEqual({ outcome: 'synced', files: 1, messages: 1 });
    expect(inspectTranscriptIndex(dbPath)).toEqual({ mode: 'fts', ftsAvailable: true });
    expect(schemaTables(dbPath)).toContain('messages_fts');
    expect(queryTranscriptSessionIds(matchOf('marker'), dbPath)).toEqual(['t1']);
  });

  it('FTS5 不可用时降级 LIKE 检索并记录诊断', async () => {
    await writeSession(root, 'ws-a', 't1', 'Alpha', [messageEntry('a1', 'user', 'alpha keyword topic', 10)]);
    await writeSession(root, 'ws-b', 't2', 'Beta', [messageEntry('b1', 'user', 'beta keyword topic', 20)]);

    const probe = () => ({ available: false, reason: 'simulated-unavailable' });
    const sync = await syncTranscriptIndex({ sessionsRoot: root, dbPath, ftsProbe: probe });
    expect(sync).toEqual({ outcome: 'synced', files: 2, messages: 2 });

    const diagnostics = inspectTranscriptIndex(dbPath);
    expect(diagnostics.mode).toBe('like');
    expect(diagnostics.ftsAvailable).toBe(false);
    expect(diagnostics.degradedReason).toContain('simulated-unavailable');
    expect(schemaTables(dbPath)).not.toContain('messages_fts');

    expect(queryTranscriptSessionIds(matchOf('keyword'), dbPath)).toEqual(['t1', 't2']);
    expect(queryTranscriptSessionIds(matchOf('keyword'), dbPath, 'ws-a')).toEqual(['t1']);
    expect(queryTranscriptSessionIds(matchOf('key'), dbPath)).toEqual(['t1', 't2']);
    expect(queryTranscriptSessionIds(matchOf('missing'), dbPath)).toEqual([]);

    const hits = queryTranscriptMessages({
      match: matchOf('keyword'),
      sessionIds: ['t1'],
      perSession: 5,
      dbPath,
    });
    expect(hits.map((hit) => hit.sessionId)).toEqual(['t1']);
    expect(hits[0]?.text).toContain('keyword');
  });

  it('FTS 索引损坏时查询降级 LIKE，不崩溃', async () => {
    await writeSession(root, 'ws-a', 't1', 'Corrupt', [messageEntry('a1', 'user', 'corrupt marker topic', 10)]);
    await syncTranscriptIndex({ sessionsRoot: root, dbPath });
    expect(queryTranscriptSessionIds(matchOf('marker'), dbPath)).toEqual(['t1']);

    // 连接仍缓存时损坏 FTS 倒排：查询应降级而非抛错
    execOnDatabase(dbPath, 'DROP TABLE messages_fts_data');

    expect(queryTranscriptSessionIds(matchOf('marker'), dbPath)).toEqual(['t1']);
    const diagnostics = inspectTranscriptIndex(dbPath);
    expect(diagnostics.mode).toBe('like');
    expect(diagnostics.degradedReason).toBeDefined();
  });

  it('显式修复从降级状态恢复 FTS5', async () => {
    await writeSession(root, 'ws-a', 't1', 'Recover', [messageEntry('a1', 'user', 'recover marker topic', 10)]);
    await syncTranscriptIndex({ sessionsRoot: root, dbPath });
    execOnDatabase(dbPath, 'DROP TABLE messages_fts_data');
    expect(queryTranscriptSessionIds(matchOf('marker'), dbPath)).toEqual(['t1']);
    expect(inspectTranscriptIndex(dbPath).mode).toBe('like');

    const repaired = await repairTranscriptIndex({ sessionsRoot: root, dbPath });
    expect(repaired.outcome).toBe('repaired');
    expect(repaired.ftsRebuilt).toBe(true);
    expect(inspectTranscriptIndex(dbPath)).toEqual({ mode: 'fts', ftsAvailable: true });
    expect(queryTranscriptSessionIds(matchOf('marker'), dbPath)).toEqual(['t1']);
  });

  it('FTS 收录丢失时打开即自动重建', async () => {
    await writeSession(root, 'ws-a', 't1', 'Heal', [messageEntry('a1', 'user', 'heal marker topic', 10)]);
    await syncTranscriptIndex({ sessionsRoot: root, dbPath });
    expect(queryTranscriptSessionIds(matchOf('marker'), dbPath)).toEqual(['t1']);

    // 清空倒排索引但保留虚拟表：关闭后再打开应检测收录不一致并重建
    execOnDatabase(dbPath, "INSERT INTO messages_fts(messages_fts) VALUES('delete-all')");
    closeTranscriptIndex(dbPath);

    expect(inspectTranscriptIndex(dbPath)).toEqual({ mode: 'fts', ftsAvailable: true });
    expect(queryTranscriptSessionIds(matchOf('marker'), dbPath)).toEqual(['t1']);
  });

  it('降级模式接入 archive 检索流程', async () => {
    await writeSession(root, 'ws-a', 't1', 'Archive', [messageEntry('a1', 'user', 'archive keyword topic', 10)]);
    await syncTranscriptIndex({
      sessionsRoot: root,
      dbPath,
      ftsProbe: () => ({ available: false, reason: 'simulated-unavailable' }),
    });

    const result = await searchArchiveSessions({ query: 'keyword', sessionsRoot: root, dbPath });
    expect(result.records.map((record) => record.threadId)).toEqual(['t1']);
    expect(result.caughtUp).toBe(true);
    expect(result.degraded).toBe(true);
    expect(result.text).toContain('t1');
    expect(result.text).toContain('降级');
  });
});
