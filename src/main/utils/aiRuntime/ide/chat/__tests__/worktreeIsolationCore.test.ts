/**
 * worktreeIsolationCore 单测：
 * - 隔离目录必须落在主工作区之外；
 * - 产出按相对路径回收；
 * - 清理失败不影响结果回收。
 */
import * as path from 'node:path';

import { createIsolationRunner } from '../worktreeIsolationCore';

/** 判断子路径是否位于父路径之内（含相等） */
function isInside(parent: string, child: string): boolean {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/** 目录创建/清理替身（记录调用，不落真实目录） */
function createRecorder(): {
  created: string[];
  removed: string[];
  create: (target: string) => void;
  remove: (target: string) => void;
} {
  const created: string[] = [];
  const removed: string[] = [];
  return {
    created,
    removed,
    create: (target: string) => {
      created.push(target);
    },
    remove: (target: string) => {
      removed.push(target);
    },
  };
}

describe('createIsolationRunner · 隔离目录边界', () => {
  it('缺省隔离根位于主工作区之外并完成创建', async () => {
    const recorder = createRecorder();
    const runner = createIsolationRunner({
      mainRoot: path.join(path.sep, 'repo', 'app'),
      createWorkspace: recorder.create,
      removeWorkspace: recorder.remove,
    });

    const workspace = await runner.prepare('task-1');

    expect(isInside(path.join(path.sep, 'repo', 'app'), workspace.root)).toBe(false);
    expect(recorder.created).toHaveLength(1);
    expect(recorder.created[0]).toBe(workspace.root);
    expect(workspace.taskId).toBe('task-1');
    expect(workspace.createdAt).toBeGreaterThan(0);
  });

  it('不同任务的隔离目录互不相同', async () => {
    const recorder = createRecorder();
    const runner = createIsolationRunner({
      mainRoot: path.join(path.sep, 'repo', 'app'),
      createWorkspace: recorder.create,
      removeWorkspace: recorder.remove,
    });

    const first = await runner.prepare('task-a');
    const second = await runner.prepare('task-b');

    expect(first.root).not.toBe(second.root);
  });

  it('隔离根落在主工作区内部时不创建目录且结论标记未隔离', async () => {
    const recorder = createRecorder();
    const runner = createIsolationRunner({
      mainRoot: path.join(path.sep, 'repo', 'app'),
      isolationRoot: path.join(path.sep, 'repo', 'app', '.worktree'),
      createWorkspace: recorder.create,
      removeWorkspace: recorder.remove,
      collectArtifacts: () => [],
    });

    const workspace = await runner.prepare('task-1');
    const outcome = await runner.collect(workspace);

    expect(recorder.created).toHaveLength(0);
    expect(outcome.isolated).toBe(false);
    expect(outcome.message).toContain('隔离');
    expect(outcome.message).not.toBe('');
  });

  it('显式隔离根在主工作区之外时结论标记为已隔离', async () => {
    const recorder = createRecorder();
    const runner = createIsolationRunner({
      mainRoot: path.join(path.sep, 'repo', 'app'),
      isolationRoot: path.join(path.sep, 'repo', 'isolated'),
      createWorkspace: recorder.create,
      removeWorkspace: recorder.remove,
      collectArtifacts: () => ['a.txt'],
    });

    const workspace = await runner.prepare('task-1');
    const outcome = await runner.collect(workspace);

    expect(outcome.isolated).toBe(true);
    expect(outcome.workspacePath).toBe(workspace.root);
  });
});

describe('createIsolationRunner · 产出回收', () => {
  it('产出按相对路径返回', async () => {
    const recorder = createRecorder();
    const runner = createIsolationRunner({
      mainRoot: path.join(path.sep, 'repo', 'app'),
      createWorkspace: recorder.create,
      removeWorkspace: recorder.remove,
      collectArtifacts: () => ['result.md', 'src/index.ts'],
    });

    const workspace = await runner.prepare('task-1');
    const outcome = await runner.collect(workspace);

    expect(outcome.artifacts).toEqual(['result.md', 'src/index.ts']);
  });

  it('收集到的绝对路径归一为相对路径', async () => {
    const recorder = createRecorder();
    const runner = createIsolationRunner({
      mainRoot: path.join(path.sep, 'repo', 'app'),
      createWorkspace: recorder.create,
      removeWorkspace: recorder.remove,
      collectArtifacts: (target: string) => [path.join(target, 'sub', 'out.txt')],
    });

    const workspace = await runner.prepare('task-1');
    const outcome = await runner.collect(workspace, { cleanup: false });

    expect(outcome.artifacts).toEqual(['sub/out.txt']);
  });

  it('默认不清理隔离目录，显式要求时才清理', async () => {
    const recorder = createRecorder();
    const runner = createIsolationRunner({
      mainRoot: path.join(path.sep, 'repo', 'app'),
      createWorkspace: recorder.create,
      removeWorkspace: recorder.remove,
      collectArtifacts: () => ['a.txt'],
    });

    const workspace = await runner.prepare('task-1');
    await runner.collect(workspace);
    expect(recorder.removed).toHaveLength(0);

    await runner.collect(workspace, { cleanup: true });
    expect(recorder.removed).toEqual([workspace.root]);
  });
});

describe('createIsolationRunner · 清理失败', () => {
  it('清理失败不影响结果回收且错误写入说明', async () => {
    const recorder = createRecorder();
    const runner = createIsolationRunner({
      mainRoot: path.join(path.sep, 'repo', 'app'),
      createWorkspace: recorder.create,
      removeWorkspace: () => {
        throw new Error('目录被占用');
      },
      collectArtifacts: () => ['keep.md'],
    });

    const workspace = await runner.prepare('task-1');
    const outcome = await runner.collect(workspace, { cleanup: true });

    expect(outcome.artifacts).toEqual(['keep.md']);
    expect(outcome.isolated).toBe(true);
    expect(outcome.message).toContain('目录被占用');
  });
});
