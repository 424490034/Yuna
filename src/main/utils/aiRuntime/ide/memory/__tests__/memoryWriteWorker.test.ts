// info 记忆写入 worker 测试：追加/画像下沉线程、失败回退与结果一致性
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

import type { MemoryNoteInput } from '../memdir';
import { applyMemoryWriteOpInline } from '../memoryWriteInlineCore';
import { createMemoryWriteWorker, runMemoryWriteWithFallback } from '../memoryWriteWorker';
import type { MemoryWriteRunner } from '../memoryWriteWorker';
import type { MemoryWriteOp, MemoryWriteOpResult } from '../memoryWriteTypes';

// info 记忆目录
function memoryDirOf(root: string): string {
  return path.join(root, '.yuna', 'memory');
}

// info 读取主题文件正文（去掉 updated 行，便于跨实现比对）
function normalizeNote(raw: string): string {
  return raw
    .split(/\r?\n/)
    .filter((line) => !line.startsWith('updated:'))
    .join('\n');
}

// info 构造必定失败的 runner（用于回退验证）
function createFailingRunner(): MemoryWriteRunner {
  return {
    run: <K extends MemoryWriteOp['kind']>(
      _op: Extract<MemoryWriteOp, { kind: K }>,
    ): Promise<MemoryWriteOpResult[K]> => Promise.reject(new Error('worker down')),
    dispose: async () => undefined,
  };
}

describe('memoryWriteWorker', () => {
  const roots: string[] = [];

  beforeEach(() => {
    roots.length = 0;
  });

  afterEach(() => {
    for (const root of roots) {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  // info 创建并登记临时根
  function trackRoot(): string {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-memwrite-'));
    roots.push(root);
    return root;
  }

  it('worker 内追加保存并重建入口索引', async () => {
    const root = trackRoot();
    const worker = createMemoryWriteWorker();
    try {
      const ids = await worker.run({
        kind: 'appendNotes',
        root,
        notes: [{ title: 'Note A', description: 'desc', content: 'body line', source: 'conversation' }],
      });
      expect(ids).toEqual(['Note-A.md']);
      const dir = memoryDirOf(root);
      const note = fs.readFileSync(path.join(dir, 'Note-A.md'), 'utf8');
      expect(note).toContain('name: Note A');
      expect(note).toContain('body line');
      const entry = fs.readFileSync(path.join(dir, 'MEMORY.md'), 'utf8');
      expect(entry).toContain('[Note A](Note-A.md)');
    } finally {
      await worker.dispose();
    }
  });

  it('worker 内重建用户画像聚合 type=user', async () => {
    const root = trackRoot();
    const dir = memoryDirOf(root);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'pref.md'),
      '---\nname: 偏好\ndescription: 喜欢深色\ntype: user\n---\n\nbody\n',
      'utf8',
    );
    const worker = createMemoryWriteWorker();
    try {
      await worker.run({ kind: 'rebuildProfile', root });
      const profile = fs.readFileSync(path.join(dir, 'USER.md'), 'utf8');
      expect(profile).toContain('# 用户画像');
      expect(profile).toContain('[偏好](pref.md)');
    } finally {
      await worker.dispose();
    }
  });

  it('同标题重复保存幂等', async () => {
    const root = trackRoot();
    const worker = createMemoryWriteWorker();
    try {
      const note: MemoryNoteInput = { title: 'Dup', description: 'd', content: 'same', source: 'user' };
      await worker.run({ kind: 'appendNotes', root, notes: [note] });
      await worker.run({ kind: 'appendNotes', root, notes: [note] });
      const dir = memoryDirOf(root);
      const topicFiles = fs
        .readdirSync(dir)
        .filter((name) => name.endsWith('.md') && name !== 'MEMORY.md' && name !== 'USER.md');
      expect(topicFiles).toEqual(['Dup.md']);
      const raw = fs.readFileSync(path.join(dir, 'Dup.md'), 'utf8');
      expect(raw.split(/\r?\n/).filter((line) => line === 'same')).toHaveLength(1);
    } finally {
      await worker.dispose();
    }
  });

  it('worker 失败时回退主线程且结果一致', async () => {
    const note: MemoryNoteInput = {
      title: 'Fallback',
      description: 'fb',
      content: 'fallback body',
      source: 'conversation',
    };
    const workerRoot = trackRoot();
    const inlineRoot = trackRoot();
    const workerIds = await runMemoryWriteWithFallback(createFailingRunner(), {
      kind: 'appendNotes',
      root: workerRoot,
      notes: [note],
    });
    const inlineIds = await applyMemoryWriteOpInline({
      kind: 'appendNotes',
      root: inlineRoot,
      notes: [note],
    });
    expect(workerIds).toEqual(inlineIds);
    expect(workerIds).toHaveLength(1);
    const workerNote = normalizeNote(
      fs.readFileSync(path.join(memoryDirOf(workerRoot), workerIds[0] ?? ''), 'utf8'),
    );
    const inlineNote = normalizeNote(
      fs.readFileSync(path.join(memoryDirOf(inlineRoot), inlineIds[0] ?? ''), 'utf8'),
    );
    expect(workerNote).toBe(inlineNote);
    expect(fs.readFileSync(path.join(memoryDirOf(workerRoot), 'MEMORY.md'), 'utf8')).toBe(
      fs.readFileSync(path.join(memoryDirOf(inlineRoot), 'MEMORY.md'), 'utf8'),
    );
  });

  it('画像重建失败回退主线程同样生成 USER.md', async () => {
    const root = trackRoot();
    const dir = memoryDirOf(root);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'u.md'), '---\nname: 用户\ntype: user\n---\n\nbody\n', 'utf8');
    await runMemoryWriteWithFallback(createFailingRunner(), { kind: 'rebuildProfile', root });
    expect(fs.readFileSync(path.join(dir, 'USER.md'), 'utf8')).toContain('[用户](u.md)');
  });
});
