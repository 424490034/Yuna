/**
 * Spotlight 查询门面测试：默认关闭、查询校验、排序集成、top-N 与显式截断结果。
 */

import {
  SPOTLIGHT_MAX_QUERY_LENGTH,
  querySpotlightWorkspace,
} from '../spotlightQueryCore';
import {
  createTempTree,
  setFixtureMtime,
  writeFixtureFile,
  type TempTreeFixture,
} from './helpers/spotlightWorkspaceFixture';

/** 用例级临时树 */
let tree: TempTreeFixture;

beforeEach(async () => {
  tree = await createTempTree('spotlight-query-');
});

afterEach(async () => {
  await tree.cleanup();
});

describe('spotlightQueryCore 默认关闭与校验', () => {
  it('缺省策略不读文件系统且明确返回关闭', async () => {
    await writeFixtureFile(tree.root, 'src/authService.ts', 'x');

    const result = await querySpotlightWorkspace({ root: tree.root, query: 'auth' });

    expect(result.enabled).toBe(false);
    expect(result.localOnly).toBe(true);
    expect(result.reason).toBe('disabled');
    expect(result.scanned).toBe(0);
    expect(result.items).toEqual([]);
  });

  it('关闭时即使根目录无效也不报错', async () => {
    const result = await querySpotlightWorkspace({ root: '', query: 'auth' });

    expect(result.enabled).toBe(false);
    expect(result.reason).toBe('disabled');
  });

  it('空白查询与超长查询返回 invalid-query', async () => {
    await writeFixtureFile(tree.root, 'src/authService.ts', 'x');

    const blank = await querySpotlightWorkspace({
      root: tree.root,
      query: '   ',
      policy: { enabled: true },
    });
    const tooLong = await querySpotlightWorkspace({
      root: tree.root,
      query: 'a'.repeat(SPOTLIGHT_MAX_QUERY_LENGTH + 1),
      policy: { enabled: true },
    });

    expect(blank.enabled).toBe(true);
    expect(blank.reason).toBe('invalid-query');
    expect(blank.items).toEqual([]);
    expect(tooLong.reason).toBe('invalid-query');
  });
});

describe('spotlightQueryCore 排序集成', () => {
  it('启用后使用真实工作区候选调用本地排序', async () => {
    await writeFixtureFile(tree.root, 'src/authService.ts', 'x');
    await writeFixtureFile(tree.root, 'src/other.ts', 'x');

    const result = await querySpotlightWorkspace({
      root: tree.root,
      query: 'auth',
      policy: { enabled: true },
    });

    expect(result.reason).toBe('ok');
    expect(result.scanned).toBe(2);
    expect(result.considered).toBe(2);
    expect(result.matched).toBe(1);
    expect(result.items.map((item) => item.candidate.path)).toEqual(['src/authService.ts']);
    expect(result.truncated).toBe(false);
  });

  it('mtime 新近信号参与排序', async () => {
    const nowMs = 1_704_067_200_000;
    const oldFile = await writeFixtureFile(tree.root, 'authOld.ts', 'x');
    const newFile = await writeFixtureFile(tree.root, 'authNew.ts', 'x');
    await setFixtureMtime(oldFile, nowMs - 10 * 24 * 60 * 60 * 1000);
    await setFixtureMtime(newFile, nowMs);

    const result = await querySpotlightWorkspace({
      root: tree.root,
      query: 'auth',
      policy: { enabled: true },
      workspace: { ignoreNames: [] },
      nowMs,
    });

    expect(result.items).toHaveLength(2);
    expect(result.items[0]?.candidate.path).toBe('authNew.ts');
  });

  it('scope 只返回作用域内候选', async () => {
    await writeFixtureFile(tree.root, 'src/auth.ts', 'x');
    await writeFixtureFile(tree.root, 'docs/auth.md', 'x');

    const result = await querySpotlightWorkspace({
      root: tree.root,
      query: 'auth',
      scope: 'src',
      policy: { enabled: true },
    });

    expect(result.items.map((item) => item.candidate.path)).toEqual(['src/auth.ts']);
  });
});

describe('spotlightQueryCore 截断与不可用', () => {
  it('top-N 截断被显式标记', async () => {
    for (let index = 0; index < 5; index += 1) {
      await writeFixtureFile(tree.root, `auth-${index}.ts`, 'x');
    }

    const result = await querySpotlightWorkspace({
      root: tree.root,
      query: 'auth',
      policy: { enabled: true, maxTopN: 2 },
    });

    expect(result.items).toHaveLength(2);
    expect(result.matched).toBe(5);
    expect(result.topNTruncated).toBe(true);
    expect(result.truncated).toBe(true);
  });

  it('工作区候选上限截断被显式标记', async () => {
    for (let index = 0; index < 5; index += 1) {
      await writeFixtureFile(tree.root, `auth-${index}.ts`, 'x');
    }

    const result = await querySpotlightWorkspace({
      root: tree.root,
      query: 'auth',
      policy: { enabled: true, maxCandidates: 2 },
    });

    expect(result.scanned).toBe(3);
    expect(result.considered).toBe(2);
    expect(result.workspaceTruncated).toBe(true);
    expect(result.truncated).toBe(true);
  });

  it('越界 scope 与空工作区返回显式原因', async () => {
    await writeFixtureFile(tree.root, 'empty/.keep', 'x');

    const escape = await querySpotlightWorkspace({
      root: tree.root,
      query: 'auth',
      scope: '../outside',
      policy: { enabled: true },
    });
    const empty = await querySpotlightWorkspace({
      root: tree.root,
      query: 'auth',
      scope: 'empty',
      policy: { enabled: true, maxCandidates: 1 },
    });

    expect(escape.reason).toBe('workspace-unavailable');
    expect(empty.reason).toBe('empty-workspace');
    expect(empty.items).toEqual([]);
  });
});
