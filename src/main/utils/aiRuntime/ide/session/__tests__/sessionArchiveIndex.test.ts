/**
 * 归档检索 (threadId, at) 索引测试
 *
 * 覆盖：复合索引建/用、旧库迁移补齐、作用域查询与索引回滚重建。
 */

import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

jest.mock('../../../../logger', () => ({
  aiLogger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
}));

import { writeSessionFile } from '../sessionJsonlCore';
import { closeTranscriptIndex, openTranscriptIndex } from '../sessionTranscriptIndexDb';
import {
  listIndexedSessionsScoped,
  queryTranscriptMessages,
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
): Promise<void> {
  const dir = path.join(root, workspaceKey);
  fs.mkdirSync(dir, { recursive: true });
  await writeSessionFile(path.join(dir, `${threadId}.jsonl`), { threadId, workspaceKey, title, createdAt: 1 }, entries);
}

/** 读取索引对象是否存在 */
function hasIndex(dbPath: string, name: string): boolean {
  const db = new DatabaseSync(dbPath);
  try {
    const row = db.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name = ?").get(name) as unknown as
      | { name?: string }
      | undefined;
    return row?.name === name;
  } finally {
    db.close();
  }
}

/** 读取查询计划文本 */
function queryPlan(dbPath: string): string {
  const db = new DatabaseSync(dbPath);
  try {
    const rows = db
      .prepare('EXPLAIN QUERY PLAN SELECT id FROM messages WHERE thread_id = ? ORDER BY at DESC LIMIT 10')
      .all('t1') as unknown as { detail?: string }[];
    return rows.map((row) => row.detail ?? '').join('\n');
  } finally {
    db.close();
  }
}

describe('归档检索 (threadId, at) 索引', () => {
  let root = '';
  let dbPath = '';

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'session-archive-index-'));
    dbPath = path.join(root, 'index', 'transcripts.db');
  });

  afterEach(() => {
    closeTranscriptIndex(dbPath);
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('同步后建立复合索引，归档消息查询命中索引', async () => {
    await writeSession(root, 'ws-a', 't1', '标题', [
      messageEntry('a1', 'user', 'git commit guide', 10),
      messageEntry('a2', 'assistant', 'git commit result', 20),
    ]);
    await syncTranscriptIndex({ sessionsRoot: root, dbPath });

    expect(hasIndex(dbPath, 'idx_messages_thread_at')).toBe(true);
    expect(queryPlan(dbPath)).toContain('idx_messages_thread_at');
    const hits = queryTranscriptMessages({
      match: wordQuery('git')!.match,
      sessionIds: ['t1'],
      perSession: 5,
      dbPath,
    });
    expect(hits.map((hit) => hit.sessionId)).toEqual(['t1', 't1']);
  });

  it('作用域列表按工作区索引返回，不混入其他工作区', async () => {
    await writeSession(root, 'ws-a', 't1', 'A', [messageEntry('a1', 'user', 'alpha', 10)]);
    await writeSession(root, 'ws-b', 't2', 'B', [messageEntry('b1', 'user', 'beta', 20)]);
    await syncTranscriptIndex({ sessionsRoot: root, dbPath });

    const scoped = listIndexedSessionsScoped(dbPath, { workspaceKey: 'ws-b' });
    expect(scoped.map((file) => file.threadId)).toEqual(['t2']);
    const all = listIndexedSessionsScoped(dbPath, {});
    expect(all.map((file) => file.threadId).sort()).toEqual(['t1', 't2']);
    const limited = listIndexedSessionsScoped(dbPath, { limit: 1 });
    expect(limited).toHaveLength(1);
  });

  it('旧库缺少 thread_id 列时迁移补齐，回滚后可重建', async () => {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    const legacy = new DatabaseSync(dbPath);
    legacy.exec(`
      CREATE TABLE files (
        id INTEGER PRIMARY KEY,
        path TEXT NOT NULL UNIQUE,
        thread_id TEXT NOT NULL,
        workspace_key TEXT NOT NULL,
        title TEXT NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        indexed INTEGER NOT NULL,
        messages INTEGER NOT NULL,
        header_version INTEGER NOT NULL
      );
      CREATE TABLE messages (
        id INTEGER PRIMARY KEY,
        file INTEGER NOT NULL,
        role TEXT NOT NULL,
        at INTEGER NOT NULL,
        text TEXT NOT NULL,
        search_text TEXT NOT NULL
      );
      CREATE TABLE meta (key TEXT PRIMARY KEY, value INTEGER NOT NULL);
      CREATE TABLE meta_text (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    `);
    legacy
      .prepare(
        'INSERT INTO files (path, thread_id, workspace_key, title, created_at, updated_at, indexed, messages, header_version) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
      )
      .run('/legacy/t-legacy.jsonl', 't-legacy', 'ws-legacy', '旧会话', 1, 1, 10, 1, 1);
    legacy
      .prepare('INSERT INTO messages (file, role, at, text, search_text) VALUES (?, ?, ?, ?, ?)')
      .run(1, 'user', 10, 'legacy searchable topic', ' legacy searchable topic ');
    legacy.close();

    const handle = openTranscriptIndex(dbPath);
    expect(handle).toBeDefined();
    expect(hasIndex(dbPath, 'idx_messages_thread_at')).toBe(true);
    const hits = queryTranscriptMessages({
      match: wordQuery('legacy')!.match,
      sessionIds: ['t-legacy'],
      perSession: 5,
      dbPath,
    });
    expect(hits[0]?.sessionId).toBe('t-legacy');

    handle?.rollbackArchiveIndex();
    expect(hasIndex(dbPath, 'idx_messages_thread_at')).toBe(false);
    handle?.close();
    closeTranscriptIndex(dbPath);

    const reopened = openTranscriptIndex(dbPath);
    expect(reopened).toBeDefined();
    expect(hasIndex(dbPath, 'idx_messages_thread_at')).toBe(true);
    reopened?.close();
  });
});
