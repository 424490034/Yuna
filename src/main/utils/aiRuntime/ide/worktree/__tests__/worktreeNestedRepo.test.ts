/**
 * 嵌套仓库变更采集与合入测试（A4.1）
 */
import { cpSync, existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createTempGitRepo, type TempGitRepo } from '../../../testing/tempGitRepo';
import { gitIn, initNestedRepo, initUnbornNestedRepo } from './helpers/gitTestHelper';
import { applyNestedPatchesToRoot, collectNestedPatches } from '../worktreeNestedRepo';
import { discoverNestedRepos } from '../worktreeBaseline';
import { resolveGitCommonDir } from '../worktreeGit';
import { createGitWorktreeRunner } from '../gitWorktreeIsolation';
import type { WorktreeBaseline } from '../worktreeBaseline';

describe('worktreeNestedRepo', () => {
  let repo: TempGitRepo;
  let baseDir: string;

  beforeEach(() => {
    repo = createTempGitRepo();
    repo.write('a.txt', 'base\n');
    repo.commit('初始');
    baseDir = mkdtempSync(path.join(tmpdir(), 'yuna-wt-nested-'));
  });

  afterEach(() => {
    repo.cleanup();
    rmSync(baseDir, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
  });

  /**
   * 准备隔离工作树并返回目录
   *
   * @param taskId 任务 id
   * @returns 隔离目录
   */
  async function prepareIsolation(taskId: string): Promise<string> {
    const runner = createGitWorktreeRunner({ mainRoot: repo.dir, mode: 'patch', baseDir });
    const prepared = await runner.prepare(taskId);
    expect(prepared.ok).toBe(true);
    return prepared.dir as string;
  }

  /**
   * 收集隔离目录与主工作区的自身公共 git 目录集合
   *
   * @param isolationDir 隔离目录
   * @returns 公共 git 目录集合
   */
  async function ownDirsOf(isolationDir: string): Promise<Set<string>> {
    const resolved = await Promise.all([resolveGitCommonDir(isolationDir), resolveGitCommonDir(repo.dir)]);
    return new Set(resolved.filter((dir): dir is string => Boolean(dir)));
  }

  it('collectNestedPatches 采集嵌套仓差异并跳过自身链接工作树', async () => {
    const dir = await prepareIsolation('n1');
    // 隔离内嵌套仓：初始提交后遗留未提交改动
    initNestedRepo(path.join(dir, 'vendor', 'lib'));
    writeFileSync(path.join(dir, 'vendor', 'lib', 'wip.txt'), 'wip\n', 'utf8');
    // 自身链接工作树拷贝进隔离内，不应被视为嵌套仓
    const linked = path.join(baseDir, 'linked');
    repo.run(['worktree', 'add', '--detach', linked, 'HEAD']);
    cpSync(linked, path.join(dir, 'in-tree-wt'), { recursive: true });
    const ownCommonDirs = await ownDirsOf(dir);
    const patches = await collectNestedPatches({
      isolationDir: dir,
      nestedPaths: await discoverNestedRepos({ root: dir, ownCommonDirs }),
      baseline: undefined,
    });
    expect(patches).toHaveLength(1);
    expect(patches[0]?.relativePath).toBe('vendor/lib');
    expect(patches[0]?.patch).toContain('wip.txt');
  });

  it('collectNestedPatches 以基线差减嵌套仓已有状态', async () => {
    const dir = await prepareIsolation('n2');
    // 隔离创建时嵌套仓已存在，记录基线 HEAD
    const baselineHead = initNestedRepo(path.join(dir, 'vendor', 'lib'));
    const baseline: WorktreeBaseline = {
      root: { headCommit: repo.run(['rev-parse', 'HEAD']).trim() },
      nested: [{ relativePath: 'vendor/lib', baseline: { headCommit: baselineHead } }],
    };
    // 基线之后：嵌套仓内提交新文件 + 未提交改动
    writeFileSync(path.join(dir, 'vendor', 'lib', 'new.txt'), 'new\n', 'utf8');
    gitIn(path.join(dir, 'vendor', 'lib'), ['add', '-A']);
    gitIn(path.join(dir, 'vendor', 'lib'), ['commit', '-m', 'nested agent commit']);
    writeFileSync(path.join(dir, 'vendor', 'lib', 'wip.txt'), 'wip\n', 'utf8');
    const patches = await collectNestedPatches({ isolationDir: dir, nestedPaths: ['vendor/lib'], baseline });
    expect(patches).toHaveLength(1);
    // 基线后的提交与未提交改动都纳入 patch
    expect(patches[0]?.patch).toContain('new.txt');
    expect(patches[0]?.patch).toContain('wip.txt');
  });

  it('collectNestedPatches 会话内新建仓（有提交）提交内容全量进入 patch', async () => {
    const dir = await prepareIsolation('n5');
    // 会话内新建嵌套仓（无基线）：unborn 初始化后产生会话内提交与未提交改动
    initUnbornNestedRepo(path.join(dir, 'vendor', 'lib'));
    writeFileSync(path.join(dir, 'vendor', 'lib', 'committed.txt'), 'committed\n', 'utf8');
    gitIn(path.join(dir, 'vendor', 'lib'), ['add', '-A']);
    gitIn(path.join(dir, 'vendor', 'lib'), ['commit', '-m', 'session commit']);
    writeFileSync(path.join(dir, 'vendor', 'lib', 'wip.txt'), 'wip\n', 'utf8');
    const patches = await collectNestedPatches({
      isolationDir: dir,
      nestedPaths: ['vendor/lib'],
      baseline: undefined,
    });
    // 基线缺失即会话新建仓：提交与未提交内容全量纳入 patch
    expect(patches).toHaveLength(1);
    expect(patches[0]?.relativePath).toBe('vendor/lib');
    expect(patches[0]?.patch).toContain('committed.txt');
    expect(patches[0]?.patch).toContain('wip.txt');
  });

  it('collectNestedPatches 会话内新建仓（零提交）未提交内容全量进入 patch', async () => {
    const dir = await prepareIsolation('n6');
    // 会话内新建零提交嵌套仓（unborn HEAD）：仅遗留未提交文件
    initUnbornNestedRepo(path.join(dir, 'vendor', 'lib'));
    writeFileSync(path.join(dir, 'vendor', 'lib', 'draft.txt'), 'draft\n', 'utf8');
    const patches = await collectNestedPatches({
      isolationDir: dir,
      nestedPaths: ['vendor/lib'],
      baseline: undefined,
    });
    // unborn HEAD 不应整仓跳过，未提交内容全量纳入 patch
    expect(patches).toHaveLength(1);
    expect(patches[0]?.relativePath).toBe('vendor/lib');
    expect(patches[0]?.patch).toContain('draft.txt');
  });

  it('applyNestedPatchesToRoot 合入提交并保留用户进行中改动', async () => {
    // 主区嵌套仓（合入目标，带用户脏改动）
    const lib = path.join(repo.dir, 'vendor', 'lib');
    initNestedRepo(lib);
    writeFileSync(path.join(lib, 'user.txt'), 'user-wip\n', 'utf8');
    // 用临时副本生成 agent 变更 patch（新增 agent.txt）
    const scratch = mkdtempSync(path.join(tmpdir(), 'yuna-wt-scratch-'));
    try {
      initNestedRepo(path.join(scratch, 'lib'));
      writeFileSync(path.join(scratch, 'lib', 'agent.txt'), 'a\n', 'utf8');
      gitIn(path.join(scratch, 'lib'), ['add', '-A']);
      const patch = gitIn(path.join(scratch, 'lib'), ['diff', '--cached', '--binary']);
      const warnings = await applyNestedPatchesToRoot({
        mainRoot: repo.dir,
        patches: [{ relativePath: 'vendor/lib', patch }],
        taskId: 'n3',
      });
      expect(warnings).toEqual([]);
      // agent 文件已提交，用户脏改动保留且未并入提交
      expect(existsSync(path.join(lib, 'agent.txt'))).toBe(true);
      expect(gitIn(lib, ['log', '--oneline'])).toContain('yuna: n3');
      const status = gitIn(lib, ['status', '--porcelain']);
      expect(status).toContain('user.txt');
      expect(status).not.toContain('agent.txt');
    } finally {
      rmSync(scratch, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 });
    }
  });

  it('applyNestedPatchesToRoot 目标缺失时返回警告', async () => {
    const warnings = await applyNestedPatchesToRoot({
      mainRoot: repo.dir,
      patches: [{ relativePath: 'no/such', patch: 'diff --git a/x b/x\n' }],
      taskId: 'n4',
    });
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('no/such');
  });
});
