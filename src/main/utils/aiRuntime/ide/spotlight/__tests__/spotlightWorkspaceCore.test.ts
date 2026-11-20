/**
 * Spotlight 工作区候选提供器测试：真实临时树上的上限、忽略、隐藏、信号、作用域与确定性顺序。
 */

import path from 'node:path';

import {
  DEFAULT_SPOTLIGHT_IGNORED_NAMES,
  collectSpotlightWorkspaceCandidates,
} from '../spotlightWorkspaceCore';
import { createTempTree, setFixtureMtime, writeFixtureFile, type TempTreeFixture } from './helpers/spotlightWorkspaceFixture';

/** 用例级临时树 */
let tree: TempTreeFixture;

beforeEach(async () => {
  tree = await createTempTree('spotlight-workspace-');
});

afterEach(async () => {
  await tree.cleanup();
});

describe('spotlightWorkspaceCore 列表上限', () => {
  it('候选条数受 maxEntries 限制并标记截断', async () => {
    for (const name of ['a.ts', 'b.ts', 'c.ts', 'd.ts', 'e.ts']) {
      await writeFixtureFile(tree.root, name, 'x');
    }

    const result = await collectSpotlightWorkspaceCandidates({
      root: tree.root,
      maxEntries: 3,
    });

    expect(result.available).toBe(true);
    expect(result.candidates.map((item) => item.path)).toEqual(['a.ts', 'b.ts', 'c.ts']);
    expect(result.truncated).toBe(true);
    expect(result.stopReason).toBe('max-entries');
  });

  it('恰好达到 maxEntries 时不标记截断', async () => {
    for (const name of ['a.ts', 'b.ts', 'c.ts']) {
      await writeFixtureFile(tree.root, name, 'x');
    }

    const result = await collectSpotlightWorkspaceCandidates({ root: tree.root, maxEntries: 3 });

    expect(result.candidates).toHaveLength(3);
    expect(result.truncated).toBe(false);
    expect(result.stopReason).toBe('none');
  });

  it('遍历深度受 maxDepth 限制', async () => {
    await writeFixtureFile(tree.root, 'a.ts', 'x');
    await writeFixtureFile(tree.root, 'one/b.ts', 'x');
    await writeFixtureFile(tree.root, 'one/two/c.ts', 'x');

    const depthZero = await collectSpotlightWorkspaceCandidates({ root: tree.root, maxDepth: 0 });
    const depthOne = await collectSpotlightWorkspaceCandidates({ root: tree.root, maxDepth: 1 });

    expect(depthZero.candidates.map((item) => item.path)).toEqual(['a.ts']);
    expect(depthOne.candidates.map((item) => item.path)).toEqual(['a.ts', 'one/b.ts']);
  });

  it('累计字节受 maxTotalBytes 限制并标记截断', async () => {
    await writeFixtureFile(tree.root, 'a.txt', '0123456789');
    await writeFixtureFile(tree.root, 'b.txt', '0123456789');
    await writeFixtureFile(tree.root, 'c.txt', '0123456789');

    const result = await collectSpotlightWorkspaceCandidates({ root: tree.root, maxTotalBytes: 15 });

    expect(result.candidates.map((item) => item.path)).toEqual(['a.txt']);
    expect(result.totalBytes).toBe(10);
    expect(result.truncated).toBe(true);
    expect(result.stopReason).toBe('max-total-bytes');
  });
});

describe('spotlightWorkspaceCore 忽略与隐藏策略', () => {
  it('默认忽略常见产物目录与隐藏文件', async () => {
    await writeFixtureFile(tree.root, 'src/visible.ts', 'x');
    await writeFixtureFile(tree.root, 'node_modules/pkg/index.ts', 'x');
    await writeFixtureFile(tree.root, '.git/config.ts', 'x');
    await writeFixtureFile(tree.root, '.hidden.ts', 'x');
    await writeFixtureFile(tree.root, '.hiddendir/inner.ts', 'x');

    const result = await collectSpotlightWorkspaceCandidates({ root: tree.root });

    expect(result.candidates.map((item) => item.path)).toEqual(['src/visible.ts']);
    expect(DEFAULT_SPOTLIGHT_IGNORED_NAMES).toContain('node_modules');
  });

  it('includeHidden 纳入隐藏项但忽略集仍生效', async () => {
    await writeFixtureFile(tree.root, 'src/visible.ts', 'x');
    await writeFixtureFile(tree.root, '.hidden.ts', 'x');
    await writeFixtureFile(tree.root, '.git/config.ts', 'x');

    const result = await collectSpotlightWorkspaceCandidates({ root: tree.root, includeHidden: true });

    expect(result.candidates.map((item) => item.path)).toEqual(['.hidden.ts', 'src/visible.ts']);
  });

  it('显式 ignoreNames 覆盖默认忽略集', async () => {
    await writeFixtureFile(tree.root, 'node_modules/pkg/index.ts', 'x');
    await writeFixtureFile(tree.root, 'vendor/lib.ts', 'x');

    const result = await collectSpotlightWorkspaceCandidates({
      root: tree.root,
      ignoreNames: ['vendor'],
    });

    expect(result.candidates.map((item) => item.path)).toEqual(['node_modules/pkg/index.ts']);
  });
});

describe('spotlightWorkspaceCore 信号与顺序', () => {
  it('文件候选携带真实 mtime 与 size 信号', async () => {
    const expectedMtime = 1_704_067_200_000;
    const abs = await writeFixtureFile(tree.root, 'src/authService.ts', 'hello!!');
    await setFixtureMtime(abs, expectedMtime);

    const result = await collectSpotlightWorkspaceCandidates({ root: tree.root });
    const candidate = result.candidates[0];

    expect(candidate?.signals?.sizeBytes).toBe(7);
    expect(Math.abs((candidate?.signals?.mtimeMs ?? 0) - expectedMtime)).toBeLessThan(5000);
  });

  it('候选按相对路径字符编码升序稳定输出', async () => {
    await writeFixtureFile(tree.root, 'c.ts', 'x');
    await writeFixtureFile(tree.root, 'a.ts', 'x');
    await writeFixtureFile(tree.root, 'dir/b.ts', 'x');

    const first = await collectSpotlightWorkspaceCandidates({ root: tree.root });
    const second = await collectSpotlightWorkspaceCandidates({ root: tree.root });

    expect(first.candidates.map((item) => item.path)).toEqual(['a.ts', 'c.ts', 'dir/b.ts']);
    expect(second.candidates.map((item) => item.path)).toEqual(first.candidates.map((item) => item.path));
  });
});

describe('spotlightWorkspaceCore 路径作用域', () => {
  it('scope 限定候选范围且路径保持相对根目录', async () => {
    await writeFixtureFile(tree.root, 'src/a.ts', 'x');
    await writeFixtureFile(tree.root, 'other/b.ts', 'x');

    const result = await collectSpotlightWorkspaceCandidates({ root: tree.root, scope: 'src' });

    expect(result.candidates.map((item) => item.path)).toEqual(['src/a.ts']);
  });

  it('越界 scope、绝对 scope 与缺失目录均不可用', async () => {
    await writeFixtureFile(tree.root, 'a.ts', 'x');
    const absoluteScope = path.resolve(tree.root, '..');

    const escape = await collectSpotlightWorkspaceCandidates({ root: tree.root, scope: '../outside' });
    const absolute = await collectSpotlightWorkspaceCandidates({ root: tree.root, scope: absoluteScope });
    const missing = await collectSpotlightWorkspaceCandidates({ root: tree.root, scope: 'missing' });

    expect(escape.available).toBe(false);
    expect(escape.candidates).toEqual([]);
    expect(absolute.available).toBe(false);
    expect(missing.available).toBe(false);
  });

  it('根目录缺失时返回不可用而非抛错', async () => {
    const result = await collectSpotlightWorkspaceCandidates({ root: path.join(tree.root, 'missing-root') });

    expect(result.available).toBe(false);
    expect(result.candidates).toEqual([]);
  });
});
