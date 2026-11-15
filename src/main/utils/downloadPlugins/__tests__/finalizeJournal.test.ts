import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  applyFinalizeRename,
  completeFinalizeJournal,
  createFinalizeJournal,
  parseFinalizeJournal,
  recoverFinalizeJournal,
} from '../finalizeJournal';
import type {
  FinalizeJournalEntry,
  FinalizeJournalStore,
} from '../finalizeJournal';
import { createDownloadPluginRegistry } from '../registry';
import { createDownloadPluginRuntime } from '../runtime';
import type {
  DownloadPluginDefinition,
  DownloadPluginTaskSnapshot,
} from '../types';
import { createMemoryDownloadPluginStore } from './helpers/memoryStore';

/** 等待异步钩子完成 */
const flushAsync = () => new Promise((resolve) => setTimeout(resolve, 20));

/** 创建任务快照 */
const createTask = (
  status: string,
  filePath: string,
): DownloadPluginTaskSnapshot => ({
  gid: 'g1',
  name: 'demo.bin',
  status,
  dir: path.dirname(filePath),
  filePath,
  infoHash: '',
  totalLength: 100,
  completedLength: 100,
  errorCode: '',
  errorMessage: '',
  createdAt: 1700000000000,
});

/** 创建内存 journal */
const createMemoryJournal = (): FinalizeJournalStore & {
  entries: FinalizeJournalEntry[];
} => {
  const entries: FinalizeJournalEntry[] = [];
  return {
    entries,
    load: () => [...entries],
    upsert: (entry) => {
      const index = entries.findIndex((item) => item.gid === entry.gid);
      if (index >= 0) {
        entries[index] = entry;
      } else {
        entries.push(entry);
      }
    },
    remove: (gid) => {
      const index = entries.findIndex((item) => item.gid === gid);
      if (index >= 0) {
        entries.splice(index, 1);
      }
    },
  };
};

describe('finalizeJournal', () => {
  let dir = '';

  beforeEach(() => {
    dir = mkdtempSync(path.join(os.tmpdir(), 'yuna-finalize-'));
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('损坏文件降级为空记录', () => {
    const filePath = path.join(dir, 'journal.json');
    writeFileSync(filePath, '{bad', 'utf8');

    expect(parseFinalizeJournal(readFileSync(filePath, 'utf8'))).toEqual([]);
  });

  it('持久化、更新与删除记录', () => {
    const filePath = path.join(dir, 'journal.json');
    const store = createFinalizeJournal(filePath);

    store.upsert({
      gid: 'g1',
      phase: 'prepared',
      sourcePath: path.join(dir, 'a.bin'),
      targetPath: path.join(dir, 'b.bin'),
      updatedAt: 1,
    });
    store.upsert({
      gid: 'g1',
      phase: 'renamed',
      sourcePath: path.join(dir, 'a.bin'),
      targetPath: path.join(dir, 'b.bin'),
      updatedAt: 2,
    });

    expect(store.load()).toHaveLength(1);
    expect(store.load()[0].phase).toBe('renamed');

    store.remove('g1');
    expect(store.load()).toEqual([]);
  });

  it('同目录改名并按阶段写入 journal', () => {
    const sourcePath = path.join(dir, 'a.bin');
    const targetPath = path.join(dir, 'b.bin');
    writeFileSync(sourcePath, 'demo', 'utf8');
    const store = createMemoryJournal();

    const result = applyFinalizeRename(store, {
      gid: 'g1',
      sourcePath,
      targetPath,
    });

    expect(result.applied).toBe(true);
    expect(result.filePath).toBe(targetPath);
    expect(existsSync(sourcePath)).toBe(false);
    expect(existsSync(targetPath)).toBe(true);
    expect(store.load()[0].phase).toBe('renamed');
  });

  it('拒绝跨目录与已存在的目标文件', () => {
    const sourcePath = path.join(dir, 'a.bin');
    const targetPath = path.join(dir, 'b.bin');
    writeFileSync(sourcePath, 'demo', 'utf8');
    writeFileSync(targetPath, 'exists', 'utf8');
    const store = createMemoryJournal();

    expect(
      applyFinalizeRename(store, {
        gid: 'g1',
        sourcePath,
        targetPath: path.join(dir, 'sub', 'b.bin'),
      }).applied,
    ).toBe(false);
    expect(
      applyFinalizeRename(store, {
        gid: 'g1',
        sourcePath,
        targetPath,
      }).applied,
    ).toBe(false);
    expect(store.load()).toEqual([]);
  });

  it('启动恢复回滚已改名但未完成投递的文件', () => {
    const sourcePath = path.join(dir, 'a.bin');
    const targetPath = path.join(dir, 'b.bin');
    writeFileSync(targetPath, 'demo', 'utf8');
    const store = createMemoryJournal();
    store.upsert({
      gid: 'g1',
      phase: 'renamed',
      sourcePath,
      targetPath,
      updatedAt: 1,
    });

    recoverFinalizeJournal(store);

    expect(existsSync(sourcePath)).toBe(true);
    expect(existsSync(targetPath)).toBe(false);
    expect(store.load()).toEqual([]);
  });

  it('完成投递后清理 journal', () => {
    const sourcePath = path.join(dir, 'a.bin');
    const targetPath = path.join(dir, 'b.bin');
    writeFileSync(sourcePath, 'demo', 'utf8');
    const store = createMemoryJournal();
    applyFinalizeRename(store, { gid: 'g1', sourcePath, targetPath });

    completeFinalizeJournal(store, 'g1');

    expect(store.load()).toEqual([]);
  });

  it('终端钩子改名后把新路径传给 afterComplete', async () => {
    const sourcePath = path.join(dir, 'a.bin');
    const targetPath = path.join(dir, 'b.bin');
    writeFileSync(sourcePath, 'demo', 'utf8');
    const journal = createMemoryJournal();
    let receivedPath = '';
    const definition: DownloadPluginDefinition = {
      manifest: {
        id: 'builtin.finalize',
        name: 'finalize',
        version: '1.0.0',
        description: '',
        author: 'test',
        builtin: true,
        enabled: true,
        hooks: ['beforeFinalize', 'afterComplete'],
        permissions: ['log'],
        config: [],
      },
      beforeFinalize: () => ({ filePath: targetPath }),
      afterComplete: (context) => {
        receivedPath = context.filePath;
      },
    };
    const registry = createDownloadPluginRegistry({
      store: createMemoryDownloadPluginStore(),
      definitions: [definition],
    });
    const runtime = createDownloadPluginRuntime({ registry, finalizeJournal: journal });

    runtime.handleTasks([createTask('active', sourcePath)]);
    runtime.handleTasks([createTask('complete', sourcePath)]);
    await flushAsync();

    expect(receivedPath).toBe(targetPath);
    expect(existsSync(targetPath)).toBe(true);
    expect(journal.load()).toEqual([]);
  });
});
