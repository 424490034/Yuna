/**
 * 会话转录索引硬化测试
 *
 * 覆盖：跨进程写锁与陈旧锁回收、同尺寸重写增量修复、损坏库隔离重建、
 * 孤立消息清理、FTS 重建、压缩与损坏备份清理。
 */

import { spawn, type ChildProcess } from 'node:child_process';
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
  listIndexedSessions,
  queryTranscriptSessionIds,
  repairTranscriptIndex,
  syncTranscriptIndex,
} from '../sessionTranscriptIndexCore';
import { closeTranscriptIndex } from '../sessionTranscriptIndexDb';
import { transcriptIndexLockPath } from '../sessionTranscriptIndexLock';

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

/** 写入一把锁文件 */
function writeLockFile(lockPath: string, pid: number, token: string): void {
  fs.mkdirSync(path.dirname(lockPath), { recursive: true });
  fs.writeFileSync(lockPath, JSON.stringify({ pid, token, createdAt: Date.now() }), 'utf8');
}

/** 在子进程中持有锁，返回就绪的子进程 */
function startLockHolder(lockPath: string): Promise<ChildProcess> {
  const script = [
    "const fs=require('node:fs');",
    "const path=require('node:path');",
    'const target=process.argv[1];',
    'fs.mkdirSync(path.dirname(target),{recursive:true});',
    "fs.writeFileSync(target,JSON.stringify({pid:process.pid,token:'child',createdAt:Date.now()}));",
    "console.log('ready');",
    'setInterval(()=>{},1000);',
  ].join('');
  const child = spawn(process.execPath, ['-e', script, lockPath], {
    stdio: ['ignore', 'pipe', 'ignore'],
    windowsHide: true,
  });
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error('锁持有子进程启动超时'));
    }, 10_000);
    child.stdout?.once('data', (chunk: Buffer) => {
      clearTimeout(timer);
      if (chunk.toString('utf8').includes('ready')) {
        resolve(child);
      } else {
        child.kill();
        reject(new Error('锁持有子进程未就绪'));
      }
    });
    child.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

/** 结束子进程并等待退出 */
function stopChild(child: ChildProcess | undefined): Promise<void> {
  if (!child) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) {
      resolve();
      return;
    }
    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {
        // 退出失败不在测试中放大
      }
      resolve();
    }, 5_000);
    timer.unref?.();
    child.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
    child.kill();
  });
}

/** 打开索引库直接读写（测试损坏场景） */
function withDatabase<T>(dbPath: string, task: (db: DatabaseSync) => T): T {
  const db = new DatabaseSync(dbPath);
  try {
    return task(db);
  } finally {
    db.close();
  }
}

describe('sessionTranscriptIndexHardening', () => {
  let root = '';
  let dbPath = '';
  let holder: ChildProcess | undefined;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'session-index-hardening-'));
    dbPath = path.join(root, 'index', 'transcripts.db');
  });

  afterEach(async () => {
    await stopChild(holder);
    holder = undefined;
    closeTranscriptIndex();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('另一进程持锁时立即返回 busy，锁释放后可同步', async () => {
    await writeSession(root, 'ws-a', 't1', 'Lock', [messageEntry('a1', 'user', 'lock marker', 10)]);
    holder = await startLockHolder(transcriptIndexLockPath(dbPath, 'sync'));
    const started = Date.now();
    const busy = await syncTranscriptIndex({ sessionsRoot: root, dbPath });
    expect(busy).toEqual({ outcome: 'busy', files: 0, messages: 0 });
    expect(Date.now() - started).toBeLessThan(2_000);
    expect(listIndexedSessions(dbPath)).toEqual([]);

    await stopChild(holder);
    holder = undefined;
    const synced = await syncTranscriptIndex({ sessionsRoot: root, dbPath });
    expect(synced).toEqual({ outcome: 'synced', files: 1, messages: 1 });
    expect(fs.existsSync(transcriptIndexLockPath(dbPath, 'sync'))).toBe(false);
  });

  it('回收已退出进程遗留的陈旧锁', async () => {
    await writeSession(root, 'ws-a', 't1', 'Stale', [messageEntry('a1', 'user', 'stale marker', 10)]);
    writeLockFile(transcriptIndexLockPath(dbPath, 'sync'), 2_147_483_647, 'dead-process');
    const result = await syncTranscriptIndex({ sessionsRoot: root, dbPath });
    expect(result.outcome).toBe('synced');
    expect(queryTranscriptSessionIds(matchOf('stale'), dbPath)).toEqual(['t1']);
    expect(fs.existsSync(transcriptIndexLockPath(dbPath, 'sync'))).toBe(false);
  });

  it('同尺寸整体重写触发增量修复，旧内容失效', async () => {
    const file = await writeSession(root, 'ws-a', 't1', 'Rewrite', [
      messageEntry('a1', 'user', 'alpha marker', 10),
    ]);
    const originalSize = fs.statSync(file).size;
    await syncTranscriptIndex({ sessionsRoot: root, dbPath });
    expect(queryTranscriptSessionIds(matchOf('alpha'), dbPath)).toEqual(['t1']);

    await writeSessionFile(file, { threadId: 't1', workspaceKey: 'ws-a', title: 'Rewrite', createdAt: 1 }, [
      messageEntry('a1', 'user', 'bravo marker', 10),
    ]);
    expect(fs.statSync(file).size).toBe(originalSize);
    const future = new Date(Date.now() + 2_000);
    fs.utimesSync(file, future, future);

    const result = await syncTranscriptIndex({ sessionsRoot: root, dbPath });
    expect(result.outcome).toBe('synced');
    expect(queryTranscriptSessionIds(matchOf('alpha'), dbPath)).toEqual([]);
    expect(queryTranscriptSessionIds(matchOf('bravo'), dbPath)).toEqual(['t1']);
  });

  it('损坏索引隔离备份后自动重建', async () => {
    await writeSession(root, 'ws-a', 't1', 'Corrupt', [messageEntry('a1', 'user', 'recover marker', 10)]);
    await syncTranscriptIndex({ sessionsRoot: root, dbPath });
    closeTranscriptIndex(dbPath);
    fs.rmSync(`${dbPath}-wal`, { force: true });
    fs.rmSync(`${dbPath}-shm`, { force: true });
    fs.writeFileSync(dbPath, 'this is not a sqlite database', 'utf8');

    const result = await syncTranscriptIndex({ sessionsRoot: root, dbPath });
    expect(result).toEqual({ outcome: 'synced', files: 1, messages: 1 });
    expect(queryTranscriptSessionIds(matchOf('recover'), dbPath)).toEqual(['t1']);
    const backups = fs.readdirSync(path.dirname(dbPath)).filter((name) => name.includes('.corrupt-'));
    expect(backups.length).toBeGreaterThan(0);
    expect(fs.existsSync(transcriptIndexLockPath(dbPath, 'sync'))).toBe(false);
  });

  it('显式修复清理孤立消息、重建 FTS、压缩并裁剪损坏备份', async () => {
    await writeSession(root, 'ws-a', 't1', 'Repair', [messageEntry('a1', 'user', 'repair marker', 10)]);
    await syncTranscriptIndex({ sessionsRoot: root, dbPath });
    closeTranscriptIndex(dbPath);
    withDatabase(dbPath, (db) => {
      db.prepare('INSERT INTO messages (file, role, at, text, search_text) VALUES (?, ?, ?, ?, ?)').run(
        999,
        'user',
        1,
        'orphan text',
        'orphan text',
      );
      // 只改内容表文本、不动 FTS 影子表，制造两者不一致
      db.prepare("UPDATE messages SET search_text = search_text || ' stale' WHERE file != 999").run();
      // 偏移落在行中间，修复时应重置该会话并按完整文件重建
      db.prepare('UPDATE files SET indexed = indexed - 1').run();
    });
    const backupDir = path.dirname(dbPath);
    const backupBase = path.basename(dbPath);
    for (let index = 0; index < 5; index += 1) {
      fs.writeFileSync(path.join(backupDir, `${backupBase}.corrupt-${1_000 + index}-fake`), 'fake', 'utf8');
    }

    const result = await repairTranscriptIndex({ sessionsRoot: root, dbPath });
    expect(result.outcome).toBe('repaired');
    expect(result.resetFiles).toBe(1);
    expect(result.orphanMessages).toBe(1);
    expect(result.ftsRebuilt).toBe(true);
    expect(result.compacted).toBe(true);
    expect(queryTranscriptSessionIds(matchOf('repair'), dbPath)).toEqual(['t1']);
    const backups = fs
      .readdirSync(backupDir)
      .filter((name) => name.startsWith(`${backupBase}.corrupt-`));
    expect(backups).toHaveLength(3);
  });

  it('同进程并发同步只执行一次，其余返回忙碌', async () => {
    await writeSession(root, 'ws-a', 't1', 'Concurrent', [messageEntry('a1', 'user', 'concurrent marker', 10)]);
    const first = syncTranscriptIndex({ sessionsRoot: root, dbPath });
    const second = syncTranscriptIndex({ sessionsRoot: root, dbPath });
    const results = await Promise.all([first, second]);
    expect(results.filter((item) => item.outcome === 'synced')).toHaveLength(1);
    expect(results.filter((item) => item.outcome === 'busy')).toHaveLength(1);
  });
});
