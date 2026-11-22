/**
 * Research Git 核心测试：在真实临时仓库中创建研究分支、拒绝脏工作区与非仓库目录。
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { ensureResearchBranch } from '../researchGitCore';

/** 判断本机是否可用 git */
function hasGit(): boolean {
  try {
    execFileSync('git', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/** 创建带初始提交的临时仓库 */
function initRepo(root: string): void {
  execFileSync('git', ['init'], { cwd: root, stdio: 'ignore' });
  execFileSync(
    'git',
    ['-c', 'user.email=test@example.com', '-c', 'user.name=Test', 'commit', '--allow-empty', '-m', 'init'],
    { cwd: root, stdio: 'ignore' },
  );
}

/** 读取当前分支名 */
function currentBranch(root: string): string {
  return execFileSync('git', ['symbolic-ref', '--short', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
}

describe('researchGitCore 真实仓库分支创建', () => {
  /** 每个用例独立的临时仓库 */
  let repoDir = '';

  beforeEach(() => {
    repoDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ws77-git-'));
  });

  afterEach(() => {
    fs.rmSync(repoDir, { recursive: true, force: true });
  });

  (hasGit() ? it : it.skip)('在干净仓库中创建研究分支并可重复获取', () => {
    initRepo(repoDir);
    const first = ensureResearchBranch({ workDir: repoDir, goal: 'Improve tests', nowMs: Date.UTC(2026, 0, 2) });
    const second = ensureResearchBranch({ workDir: repoDir, goal: 'Improve tests', nowMs: Date.UTC(2026, 0, 3) });

    expect(first.ok).toBe(true);
    expect(first.created).toBe(true);
    expect(first.branchName).toBe('autoresearch/improve-tests-20260102');
    expect(currentBranch(repoDir)).toBe(first.branchName);
    expect(second.ok).toBe(true);
    expect(second.created).toBe(false);
    expect(second.branchName).toBe(first.branchName);
  });

  (hasGit() ? it : it.skip)('脏工作区拒绝创建研究分支', () => {
    initRepo(repoDir);
    fs.writeFileSync(path.join(repoDir, 'dirty.txt'), 'dirty', 'utf8');
    const result = ensureResearchBranch({ workDir: repoDir, goal: 'Dirty', nowMs: Date.UTC(2026, 0, 2) });

    expect(result.ok).toBe(false);
    expect(result.reason).toBe('worktree-dirty');
  });

  (hasGit() ? it : it.skip)('非 Git 目录拒绝创建', () => {
    const result = ensureResearchBranch({ workDir: repoDir, goal: 'No repo', nowMs: Date.UTC(2026, 0, 2) });

    expect(result.ok).toBe(false);
    expect(result.reason).toBe('not-a-git-repo');
  });
});
