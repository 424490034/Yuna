/**
 * Spotlight 工作区符号链接测试：跳过策略、跟随策略、越界目标与循环防护。
 */

import path from 'node:path';

import { collectSpotlightWorkspaceCandidates } from '../spotlightWorkspaceCore';
import {
  createTempTree,
  linkFixtureDir,
  writeFixtureFile,
  type TempTreeFixture,
} from './helpers/spotlightWorkspaceFixture';

/** 用例级临时树 */
let tree: TempTreeFixture;

/** 越界目标临时树 */
let outside: TempTreeFixture;

beforeEach(async () => {
  tree = await createTempTree('spotlight-link-');
  outside = await createTempTree('spotlight-outside-');
});

afterEach(async () => {
  await tree.cleanup();
  await outside.cleanup();
});

describe('spotlightWorkspaceCore 符号链接策略', () => {
  it('skip 策略不跟随目录链接', async () => {
    await writeFixtureFile(tree.root, 'pkg/inner.ts', 'x');
    const linked = await linkFixtureDir(path.join(tree.root, 'pkg'), path.join(tree.root, 'alias'));
    if (!linked) {
      return;
    }

    const result = await collectSpotlightWorkspaceCandidates({ root: tree.root, symlinks: 'skip' });

    expect(result.candidates.map((item) => item.path)).toEqual(['pkg/inner.ts']);
  });

  it('follow 策略纳入指向根内的目录链接', async () => {
    await writeFixtureFile(tree.root, 'pkg/inner.ts', 'x');
    const linked = await linkFixtureDir(path.join(tree.root, 'pkg'), path.join(tree.root, 'alias'));
    if (!linked) {
      return;
    }

    const result = await collectSpotlightWorkspaceCandidates({ root: tree.root, symlinks: 'follow' });

    expect(result.candidates.map((item) => item.path)).toEqual(['alias/inner.ts', 'pkg/inner.ts']);
  });

  it('follow 策略拒绝指向根外的链接目标', async () => {
    await writeFixtureFile(tree.root, 'inside.ts', 'x');
    await writeFixtureFile(outside.root, 'secret.ts', 'x');
    const linked = await linkFixtureDir(outside.root, path.join(tree.root, 'escape'));
    if (!linked) {
      return;
    }

    const result = await collectSpotlightWorkspaceCandidates({ root: tree.root, symlinks: 'follow' });

    expect(result.candidates.map((item) => item.path)).toEqual(['inside.ts']);
  });

  it('follow 策略遇到指回祖先的链接只跳过该分支', async () => {
    await writeFixtureFile(tree.root, 'root.ts', 'x');
    const linked = await linkFixtureDir(tree.root, path.join(tree.root, 'loop'));
    if (!linked) {
      return;
    }

    const result = await collectSpotlightWorkspaceCandidates({ root: tree.root, symlinks: 'follow' });

    expect(result.candidates.map((item) => item.path)).toEqual(['root.ts']);
  });
});
