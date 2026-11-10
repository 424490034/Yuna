/**
 * codeReviewService 单测 — 工作区 diff 采集（已跟踪改动 + 未跟踪新文件）
 */

import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { collectWorkspaceDiff } from '../codeReviewService';

/** 执行 git 命令 */
function git(root: string, args: string[]): void {
  execFileSync('git', ['-C', root, ...args], { stdio: 'ignore' });
}

describe('collectWorkspaceDiff', () => {
  it('包含已跟踪改动与未跟踪新文件', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'yuna-review-diff-'));
    try {
      git(root, ['init']);
      git(root, ['config', 'user.email', 'test@example.com']);
      git(root, ['config', 'user.name', 'Test']);
      await writeFile(path.join(root, 'a.txt'), 'one\n', 'utf8');
      git(root, ['add', '.']);
      git(root, ['commit', '-m', 'init']);
      await writeFile(path.join(root, 'a.txt'), 'two\n', 'utf8');
      await writeFile(path.join(root, 'b.txt'), 'new\n', 'utf8');

      const result = await collectWorkspaceDiff(root);
      expect(result.failed).toBe(false);
      expect(result.diff).toContain('a/a.txt');
      expect(result.diff).toContain('+two');
      expect(result.diff).toContain('a/b.txt');
      expect(result.diff).toContain('+new');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('非 git 目录返回空 diff 且不视为失败', async () => {
    const root = await mkdtemp(path.join(tmpdir(), 'yuna-review-nogit-'));
    try {
      expect(await collectWorkspaceDiff(root)).toEqual({ diff: '', failed: false });
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
