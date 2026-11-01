import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import {
  clearConflictHistoriesForTests,
  getConflictHistory,
} from './ideConflictHistoryCore';
import { reconcileRegisteredConflicts, scanConflictLines } from './ideConflictDetectCore';
import type { ConflictBlock } from './ideConflictDetectCore';

// info 构造冲突块（默认 ours/theirs 各一行）
function makeBlock(overrides: Partial<ConflictBlock> = {}): ConflictBlock {
  return {
    startLine: 10,
    separatorLine: 12,
    endLine: 14,
    oursLines: ['o'],
    theirsLines: ['t'],
    ...overrides,
  };
}

// info 写入含冲突块的临时文件并返回路径
function writeConflictFile(dir: string, name: string, body: string[]): string {
  const file = path.join(dir, name);
  fs.writeFileSync(file, body.join('\n'), 'utf-8');
  return file;
}

describe('getConflictHistory', () => {
  beforeEach(() => {
    clearConflictHistoriesForTests();
  });

  it('不同块分配自增 id 并按序登记', () => {
    const history = getConflictHistory('t1');
    const entries = history.register('/a.ts', [makeBlock({ startLine: 10 }), makeBlock({ startLine: 30 })]);
    expect(entries.map((entry) => entry.id)).toEqual([1, 2]);
    expect(entries.map((entry) => entry.startLine)).toEqual([10, 30]);
    expect(entries.every((entry) => entry.absolutePath === '/a.ts')).toBe(true);
  });

  it('同 path+startLine 且记录体全等才复用 id 并刷新元数据', () => {
    const history = getConflictHistory('t1');
    const first = history.register('/a.ts', [makeBlock({ startLine: 10, oursLines: ['same'] })]);
    const second = history.register('/a.ts', [makeBlock({ startLine: 10, oursLines: ['same'] })]);
    expect(second[0].id).toBe(first[0].id);
    expect(history.entries()).toHaveLength(1);
  });

  it('同 path+startLine 但内容已变：旧 id 退役、分配新 id（不继承）', () => {
    const history = getConflictHistory('t1');
    const first = history.register('/a.ts', [makeBlock({ startLine: 10, oursLines: ['old'] })]);
    const second = history.register('/a.ts', [makeBlock({ startLine: 10, oursLines: ['new'] })]);
    // info 内容变了仍继承旧 id 会让按 id 写回改错块 → 必须换新 id
    expect(second[0].id).not.toBe(first[0].id);
    expect(history.get(first[0].id)).toBeUndefined();
    expect(history.get(second[0].id)?.oursLines).toEqual(['new']);
    expect(history.entries()).toHaveLength(1);
  });

  it('按 threadId 隔离', () => {
    const a = getConflictHistory('t1');
    const b = getConflictHistory('t2');
    const entryA = a.register('/a.ts', [makeBlock({ startLine: 10 })]);
    const entryB = b.register('/a.ts', [makeBlock({ startLine: 10 })]);
    // info 不同会话各自从 1 起编号，互不影响
    expect(entryA[0].id).toBe(1);
    expect(entryB[0].id).toBe(1);
    expect(a.entries()).toHaveLength(1);
    expect(b.entries()).toHaveLength(1);
  });

  it('invalidate / invalidatePath / clear 清理登记', () => {
    const history = getConflictHistory('t1');
    const [e1, e2] = history.register('/a.ts', [makeBlock({ startLine: 10 }), makeBlock({ startLine: 30 })]);
    expect(history.invalidate(e1.id)).toBe(true);
    expect(history.get(e1.id)).toBeUndefined();
    history.invalidatePath('/a.ts');
    expect(history.get(e2.id)).toBeUndefined();
    history.register('/b.ts', [makeBlock({ startLine: 5 })]);
    history.clear();
    expect(history.entries()).toHaveLength(0);
  });
});

describe('reconcilePath（登记表对账）', () => {
  beforeEach(() => {
    clearConflictHistoriesForTests();
  });

  it('同起始行同内容：对账后 id 与登记保持', () => {
    const history = getConflictHistory('t1');
    const [entry] = history.register('/a.ts', [makeBlock({ startLine: 10 })]);
    history.reconcilePath('/a.ts', { blocks: [makeBlock({ startLine: 10 })], scanTruncated: false });
    expect(history.get(entry.id)).not.toBeUndefined();
    expect(history.entries()).toHaveLength(1);
  });

  it('同起始行但记录体不同（标记被改写）：对账退役而非静默沿用', () => {
    const history = getConflictHistory('t1');
    const [entry] = history.register('/a.ts', [makeBlock({ startLine: 10 })]);
    // info 标记行被改写（记录体不再全等）→ 该登记无法被证实，退役
    history.reconcilePath('/a.ts', { blocks: [makeBlock({ startLine: 10, oursLabel: 'HEAD' })], scanTruncated: false });
    expect(history.get(entry.id)).toBeUndefined();
  });

  it('行漂移跟随：内容全等但行号位移时取最近块并更新行号', () => {
    const history = getConflictHistory('t1');
    const [entry] = history.register('/a.ts', [makeBlock({ startLine: 10 })]);
    // info 上方插入 4 行把块推到 14
    history.reconcilePath('/a.ts', {
      blocks: [makeBlock({ startLine: 14, separatorLine: 16, endLine: 18 })],
      scanTruncated: false,
    });
    expect(history.get(entry.id)?.startLine).toBe(14);
    expect(history.get(entry.id)?.endLine).toBe(18);
    expect(history.entries()).toHaveLength(1);
  });

  it('消失的块退役；截断扫描窗口之外的块保留', () => {
    const history = getConflictHistory('t1');
    const [gone, kept] = history.register('/a.ts', [
      makeBlock({ startLine: 10 }),
      makeBlock({ startLine: 30, separatorLine: 32, endLine: 34 }),
    ]);
    // info 扫描只覆盖前 20 行：行 10 的块缺失 → 退役；行 30 的块在窗口外 → 不证伪保留
    history.reconcilePath('/a.ts', { blocks: [], scanTruncated: true, truncatedAtLine: 20 });
    expect(history.get(gone.id)).toBeUndefined();
    expect(history.get(kept.id)).not.toBeUndefined();
  });

  it('同内容块多份时按位置就近配对，不互相串位', () => {
    const history = getConflictHistory('t1');
    history.register('/a.ts', [makeBlock({ startLine: 10 }), makeBlock({ startLine: 50, separatorLine: 52, endLine: 54 })]);
    const before = history.entries().map((entry) => entry.startLine);
    history.reconcilePath('/a.ts', {
      blocks: [makeBlock({ startLine: 50, separatorLine: 52, endLine: 54 }), makeBlock({ startLine: 10 })],
      scanTruncated: false,
    });
    expect(history.entries().map((entry) => entry.startLine).sort((a, b) => a - b)).toEqual(before.sort((a, b) => a - b));
    expect(history.entries()).toHaveLength(2);
  });
});

describe('reconcileRegisteredConflicts（读前对账）', () => {
  let dir = '';

  beforeEach(() => {
    clearConflictHistoriesForTests();
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'conflict-reconcile-'));
  });

  afterEach(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('重扫真实文件：行漂移跟随、消失块退役', async () => {
    const body = ['<<<<<<< HEAD', 'o', '=======', 't', '>>>>>>> y'];
    const file = writeConflictFile(dir, 'a.ts', body);
    const history = getConflictHistory('t1');
    history.register(file, scanConflictLines(body, 1));
    // info 文件上方插入 2 行，块整体下移
    fs.writeFileSync(file, ['const a = 1;', 'const b = 2;', ...body].join('\n'), 'utf-8');
    await reconcileRegisteredConflicts(history, file);
    expect(history.entries()[0]?.startLine).toBe(3);
    // info 移除块后对账：登记退役
    fs.writeFileSync(file, 'const a = 1;\n', 'utf-8');
    await reconcileRegisteredConflicts(history, file);
    expect(history.entries()).toHaveLength(0);
  });

  it('文件已删除：该文件登记整体退役（不抛错）', async () => {
    const body = ['<<<<<<< HEAD', 'o', '=======', 't', '>>>>>>> y'];
    const file = writeConflictFile(dir, 'gone.ts', body);
    const history = getConflictHistory('t1');
    history.register(file, scanConflictLines(body, 1));
    expect(history.entries()).toHaveLength(1);
    fs.rmSync(file);
    await expect(reconcileRegisteredConflicts(history, file)).resolves.toBeUndefined();
    expect(history.entries()).toHaveLength(0);
  });

  it('限定文件时只对账该文件（其他文件登记保持原样）', async () => {
    const body = ['<<<<<<< HEAD', 'o', '=======', 't', '>>>>>>> y'];
    const touched = writeConflictFile(dir, 'touched.ts', body);
    const untouched = writeConflictFile(dir, 'untouched.ts', body);
    const history = getConflictHistory('t1');
    const [touchedEntry] = history.register(touched, scanConflictLines(body, 1));
    const [untouchedEntry] = history.register(untouched, scanConflictLines(body, 1));
    // info 仅 untouched 上方插 2 行制造行漂移
    fs.writeFileSync(untouched, ['const a = 1;', 'const b = 2;', ...body].join('\n'), 'utf-8');
    await reconcileRegisteredConflicts(history, untouched);
    expect(history.get(untouchedEntry.id)?.startLine).toBe(3);
    expect(history.get(touchedEntry.id)?.startLine).toBe(1);
    expect(history.entries()).toHaveLength(2);
  });
});
