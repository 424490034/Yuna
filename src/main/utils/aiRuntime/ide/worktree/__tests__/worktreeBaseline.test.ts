/**
 * 工作树隔离基线测试（A4.1）
 */
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createTempGitRepo, type TempGitRepo } from '../../../testing/tempGitRepo';
import { gitIn, initNestedRepo } from './helpers/gitTestHelper';
import { captureRepoDeltaPatch, captureWorktreeBaseline, discoverNestedRepos } from '../worktreeBaseline';
import { resolveGitCommonDir } from '../worktreeGit';
import { createGitWorktreeRunner } from '../gitWorktreeIsolation';

/**
 * 收集隔离目录与主工作区的自身公共 git 目录集合
 *
 * @param dirs 候选目录
 * @returns 公共 git 目录集合
 */
async function ownDirsOf(...dirs: readonly string[]): Promise<Set<string>> {
  const resolved = await Promise.all(dirs.map((dir) => resolveGitCommonDir(dir)));
  return new Set(resolved.filter((dir): dir is string => Boolean(dir)));
}

describe('worktreeBaseline', () => {
  let repo: TempGitRepo;
  let baseDir: string;

  beforeEach(() => {
    repo = createTempGitRepo();
    repo.write('a.txt', 'base\n');
    repo.commit('初始');
    baseDir = mkdtempSync(path.join(tmpdir(), 'yuna-wt-base-'));
  });

  afterEach(() => {
    repo.cleanup();
    rmSync(baseDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
  });

  it('discoverNestedRepos 识别独立嵌套仓并跳过子模块与自身链接工作树', async () => {
    initNestedRepo(path.join(repo.dir, 'vendor', 'lib'));
    // 子模块：目录存在且含 .git，但被主仓跟踪为 gitlink（仅暂存该条目提交，避免把嵌套仓一并入库）
    const subHead = initNestedRepo(path.join(repo.dir, 'sub'));
    repo.run(['update-index', '--add', '--cacheinfo', `160000,${subHead},sub`]);
    gitIn(repo.dir, ['commit', '-m', '加子模块']);
    // 自身链接工作树拷贝进树内（.git 指针仍指向主仓管理目录）
    const linked = path.join(baseDir, 'linked');
    repo.run(['worktree', 'add', '--detach', linked, 'HEAD']);
    cpSync(linked, path.join(repo.dir, 'in-tree-wt'), { recursive: true });
    const nested = await discoverNestedRepos({ root: repo.dir, ownCommonDirs: await ownDirsOf(repo.dir) });
    expect(nested).toEqual(['vendor/lib']);
  });

  it('captureWorktreeBaseline 记录隔离 HEAD 与嵌套仓基线', async () => {
    const runner = createGitWorktreeRunner({ mainRoot: repo.dir, mode: 'patch', baseDir });
    const prepared = await runner.prepare('task-b1');
    expect(prepared.ok).toBe(true);
    const dir = prepared.dir as string;
    const ownCommonDirs = await ownDirsOf(dir, repo.dir);
    const baseline = await captureWorktreeBaseline({ isolationDir: dir, ownCommonDirs });
    expect(baseline.root.headCommit).toBe(repo.run(['rev-parse', 'HEAD']).trim());
    expect(baseline.nested).toEqual([]);
    // 隔离内出现嵌套仓后重采，嵌套基线应记录其 HEAD
    const nestedHead = initNestedRepo(path.join(dir, 'vendor', 'lib'));
    const again = await captureWorktreeBaseline({ isolationDir: dir, ownCommonDirs });
    expect(again.nested).toEqual([{ relativePath: 'vendor/lib', baseline: { headCommit: nestedHead } }]);
  });

  it('captureRepoDeltaPatch 只携带基线之后的变化并排除嵌套目录', async () => {
    const baselineHead = repo.run(['rev-parse', 'HEAD']).trim();
    // 基线之后：新提交 + 未提交改动 + 嵌套仓新目录
    repo.write('committed.txt', 'c\n');
    repo.commit('基线后提交');
    writeFileSync(path.join(repo.dir, 'a.txt'), 'dirty\n', 'utf8');
    initNestedRepo(path.join(repo.dir, 'vendor', 'lib'));
    const patch = await captureRepoDeltaPatch({
      repoDir: repo.dir,
      baselineHead,
      excludePaths: ['vendor/lib'],
    });
    expect(patch).toContain('committed.txt');
    expect(patch).toContain('dirty');
    expect(patch).not.toContain('vendor');
    // 嵌套目录未进入主仓索引
    expect(repo.run(['ls-files', '-s'])).not.toContain('vendor');
    expect(gitIn(repo.dir, ['status', '--porcelain'])).not.toContain('A  vendor');
  });
});
