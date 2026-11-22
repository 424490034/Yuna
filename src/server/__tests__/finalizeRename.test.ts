import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { applyFinalizeRenameToTask } from '../core/finalizeRename';
import type { TaskDto } from '../core/types';
import type {
  FinalizeJournalEntry,
  FinalizeJournalStore,
} from '../../main/utils/downloadPlugins/finalizeJournal';

/** 内存 finalize 日志 */
const createMemoryJournal = (): FinalizeJournalStore => {
  const entries = new Map<string, FinalizeJournalEntry>();
  return {
    load: () => [...entries.values()],
    upsert: (entry) => {
      entries.set(entry.gid, entry);
    },
    remove: (gid) => {
      entries.delete(gid);
    },
  };
};

/** 构造任务 */
const createTask = (filePath: string): TaskDto => ({
  gid: 'g1',
  status: 'complete',
  name: 'demo.bin',
  dir: path.dirname(filePath),
  totalLength: 1,
  completedLength: 1,
  downloadSpeed: 0,
  uploadSpeed: 0,
  progress: 100,
  connections: 0,
  isBt: false,
  errorCode: '',
  errorMessage: '',
  files: [
    {
      index: 1,
      path: filePath,
      length: 1,
      completedLength: 1,
      selected: true,
      uris: [],
    },
  ],
});

describe('终态文件重命名', () => {
  it('重命名文件并更新任务路径', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-finalize-'));
    const source = path.join(root, 'demo.bin');
    const target = path.join(root, 'demo.final.bin');
    fs.writeFileSync(source, 'x');
    const journal = createMemoryJournal();
    const result = applyFinalizeRenameToTask(
      createTask(source),
      target,
      journal,
    );
    expect(result.applied).toBe(true);
    expect(result.task.files[0]?.path).toBe(target);
    expect(fs.existsSync(target)).toBe(true);
    expect(journal.load()).toEqual([]);
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('目标已存在时保留原路径并返回原因', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-finalize-'));
    const source = path.join(root, 'demo.bin');
    const target = path.join(root, 'demo.final.bin');
    fs.writeFileSync(source, 'x');
    fs.writeFileSync(target, 'y');
    const result = applyFinalizeRenameToTask(
      createTask(source),
      target,
      createMemoryJournal(),
    );
    expect(result.applied).toBe(false);
    expect(result.task.files[0]?.path).toBe(source);
    expect(result.reason).toContain('目标文件已存在');
    fs.rmSync(root, { recursive: true, force: true });
  });
});
