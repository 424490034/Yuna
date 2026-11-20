/**
 * blobGcService 测试 — 会话删除后的 blob 孤儿回收与 TTL 清理（TDD，AG5）。
 */
import { describe, expect, it } from '@jest/globals';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  blobStoreDirForSessionsRoot,
  BlobRegistry,
} from '../blobRegistryCore';
import { getIdeYunaSettingsStore } from '../ideYunaSettingsStore';
import { cleanupSessionBlobStore, collectSessionBlobOrphans } from '../blobGcService';
import { StoreStorageKey } from '../../../../../consts';

/** 每个用例独立的会话根 */
let root = '';
let sessionsRoot = '';
let registry: BlobRegistry;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-blob-gc-'));
  sessionsRoot = path.join(root, 'yuna-sessions');
  registry = new BlobRegistry({ dir: blobStoreDirForSessionsRoot(sessionsRoot) });
});

afterEach(() => {
  getIdeYunaSettingsStore().delete(StoreStorageKey.IdeYunaSettingsStore);
  fs.rmSync(root, { recursive: true, force: true });
});

/** 写入 blob 并返回哈希与路径 */
function putBlob(content: string): { hash: string; file: string } {
  const put = registry.putBytes(Buffer.from(content, 'utf8'));
  if (!put) {
    throw new Error('blob 写入失败');
  }
  return { hash: put.hash, file: put.path };
}

/** 把 blob 修改时间推到指定毫秒前 */
function ageBlob(file: string, ageMs: number): void {
  const stamp = new Date(Date.now() - ageMs);
  fs.utimesSync(file, stamp, stamp);
}

/** 写入线程会话文件 */
function writeSession(threadId: string, content: string): string {
  const file = path.join(sessionsRoot, 'ws', `${threadId}.jsonl`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, 'utf8');
  return file;
}

describe('collectSessionBlobOrphans', () => {
  it('删除无引用的旧 blob，保留被引用与新写入的 blob', async () => {
    const referenced = putBlob('referenced');
    const stale = putBlob('stale');
    const fresh = putBlob('fresh');
    writeSession('t1', `{"image":"blob://${referenced.hash}"}\n`);
    ageBlob(referenced.file, 600_000);
    ageBlob(stale.file, 600_000);

    const report = await collectSessionBlobOrphans({
      sessionsRoot,
      graceMs: 60_000,
    });

    expect(report.referenced).toBe(1);
    expect(report.candidates).toBe(3);
    expect(report.deleted).toBe(1);
    expect(registry.has(referenced.hash)).toBe(true);
    expect(registry.has(stale.hash)).toBe(false);
    expect(registry.has(fresh.hash)).toBe(true);
  });

  it('工件目录中的引用同样受保护', async () => {
    const artifactBlob = putBlob('artifact');
    ageBlob(artifactBlob.file, 600_000);
    const artifactFile = path.join(sessionsRoot, 'ws', 't1', 'notes.json');
    fs.mkdirSync(path.dirname(artifactFile), { recursive: true });
    fs.writeFileSync(artifactFile, `{"ref":"blob:sha256:${artifactBlob.hash}"}`, 'utf8');

    const report = await collectSessionBlobOrphans({ sessionsRoot, graceMs: 0 });

    expect(report.referenced).toBe(1);
    expect(report.deleted).toBe(0);
    expect(registry.has(artifactBlob.hash)).toBe(true);
  });

  it('写保护窗口内的新 blob 延迟回收', async () => {
    const fresh = putBlob('fresh-guard');
    const report = await collectSessionBlobOrphans({
      sessionsRoot,
      graceMs: 600_000,
    });
    expect(report.deleted).toBe(0);
    expect(report.deferred).toBe(1);
    expect(registry.has(fresh.hash)).toBe(true);
  });

  it('空会话根不报错', async () => {
    fs.rmSync(sessionsRoot, { recursive: true, force: true });
    const report = await collectSessionBlobOrphans({ sessionsRoot, graceMs: 0 });
    expect(report).toEqual({
      referenced: 0,
      candidates: 0,
      deleted: 0,
      deferred: 0,
      bytes: 0,
      failed: 0,
      scannedFiles: 0,
    });
  });
});

describe('cleanupSessionBlobStore', () => {
  it('TTL 到期的引用内容被清理（设置生效路径）', async () => {
    const ttlBlob = putBlob('ttl-expired');
    writeSession('t1', `{"image":"blob://${ttlBlob.hash}"}\n`);
    ageBlob(ttlBlob.file, 2 * 60 * 60 * 1000);

    const report = await cleanupSessionBlobStore({
      sessionsRoot,
      ttlHours: 1,
      graceMs: 0,
    });

    expect(report.ttl.deleted).toBe(1);
    expect(registry.has(ttlBlob.hash)).toBe(false);
  });

  it('未显式传 TTL 时读取外部化设置（agent.blob.ttlHours）', async () => {
    getIdeYunaSettingsStore().set(StoreStorageKey.IdeYunaSettingsStore, {
      agent: { blob: { enabled: true, ttlHours: 1 } },
    });
    const ttlBlob = putBlob('settings-ttl');
    writeSession('t1', `{"image":"blob://${ttlBlob.hash}"}\n`);
    ageBlob(ttlBlob.file, 2 * 60 * 60 * 1000);

    const report = await cleanupSessionBlobStore({ sessionsRoot, graceMs: 0 });

    expect(report.ttl.deleted).toBe(1);
    expect(registry.has(ttlBlob.hash)).toBe(false);
  });

  it('TTL 未到期的引用内容保留', async () => {
    const ttlBlob = putBlob('ttl-live');
    writeSession('t1', `{"image":"blob://${ttlBlob.hash}"}\n`);

    const report = await cleanupSessionBlobStore({
      sessionsRoot,
      ttlHours: 1,
      graceMs: 0,
    });

    expect(report.ttl.deleted).toBe(0);
    expect(registry.has(ttlBlob.hash)).toBe(true);
  });

  it('清理同时回收删除会话遗留的孤儿 blob', async () => {
    const orphan = putBlob('orphan');
    ageBlob(orphan.file, 600_000);
    const report = await cleanupSessionBlobStore({
      sessionsRoot,
      ttlHours: 168,
      graceMs: 60_000,
    });
    expect(report.orphan.deleted).toBe(1);
    expect(registry.has(orphan.hash)).toBe(false);
  });
});
