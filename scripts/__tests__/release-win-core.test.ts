// Windows 发版核心逻辑测试：版本计算、参数解析、远端选择与 GitHub release 资产同步
import {
  bumpVersion,
  chooseGitHubRemote,
  compareVersions,
  expectedReleaseAssetNames,
  normalizeVersion,
  parseGitHubRepository,
  parseGitRemoteVerbose,
  parseReleaseArgs,
  parseVersion,
  planReleaseAssetSync,
  releaseTagForVersion,
  replacePackageVersion,
  resolveGitHubToken,
  resolveNextVersion,
  syncReleaseAssets,
  type GitHubReleaseInfo,
  type ReleaseApi,
  type ReleaseFile,
} from '../lib/release-win-core';

/** 克隆 release，避免测试替身与断言共享可变引用 */
function cloneRelease(release: GitHubReleaseInfo): GitHubReleaseInfo {
  return { ...release, assets: release.assets.map((asset) => ({ ...asset })) };
}

/** 构造内存版 GitHub release 替身，记录创建、删除与上传调用 */
function createFakeApi(initialRelease: GitHubReleaseInfo | null = null): {
  api: ReleaseApi;
  state: {
    tag: string;
    release: GitHubReleaseInfo | null;
    created: Array<{ tag: string; targetCommitish: string }>;
    deleted: number[];
    uploaded: Array<{ releaseId: number; name: string; path: string }>;
  };
} {
  let nextAssetId = 1000;
  const state = {
    tag: 'v0.0.6',
    release: initialRelease ? cloneRelease(initialRelease) : null,
    created: [] as Array<{ tag: string; targetCommitish: string }>,
    deleted: [] as number[],
    uploaded: [] as Array<{ releaseId: number; name: string; path: string }>,
  };
  const api: ReleaseApi = {
    async getReleaseByTag(tag: string): Promise<GitHubReleaseInfo | null> {
      if (state.release && tag === state.tag) {
        return cloneRelease(state.release);
      }
      return null;
    },
    async createRelease(input: { tag: string; targetCommitish: string }): Promise<GitHubReleaseInfo> {
      state.created.push(input);
      state.release = {
        id: 77,
        htmlUrl: `https://github.com/424490034/yuan-platform/releases/tag/${input.tag}`,
        assets: [],
      };
      return cloneRelease(state.release);
    },
    async deleteAsset(assetId: number): Promise<void> {
      state.deleted.push(assetId);
      if (state.release) {
        state.release.assets = state.release.assets.filter((asset) => asset.id !== assetId);
      }
    },
    async uploadAsset(input: { releaseId: number; name: string; path: string }) {
      state.uploaded.push(input);
      if (!state.release) {
        throw new Error('上传前 release 尚未创建');
      }
      const asset = { id: nextAssetId, name: input.name };
      nextAssetId += 1;
      state.release.assets.push(asset);
      return asset;
    },
  };
  return { api, state };
}

/** 构造三个待上传发布产物 */
function makeFiles(): ReleaseFile[] {
  return ['Yuna_Setup_0.0.6.exe', 'latest.yml', 'Yuna_Setup_0.0.6.exe.blockmap'].map((name) => ({
    name,
    path: `C:/tmp/${name}`,
  }));
}

describe('release-win 版本计算', () => {
  test('解析与归一化版本号，支持可选 v 前缀', () => {
    expect(parseVersion('v1.2.3')).toEqual({ major: 1, minor: 2, patch: 3 });
    expect(normalizeVersion('v0.0.6')).toBe('0.0.6');
    expect(releaseTagForVersion('v0.0.6')).toBe('v0.0.6');
  });

  test('拒绝非 主.次.修订 格式的版本号', () => {
    for (const invalid of ['0.1', '1.2.3-beta.1', '01.2.3', 'abc', '1.2.3.4']) {
      expect(() => parseVersion(invalid)).toThrow(/版本号格式非法/);
    }
  });

  test('按 patch、minor、major 正确递增版本号', () => {
    expect(bumpVersion('0.0.5', 'patch')).toBe('0.0.6');
    expect(bumpVersion('0.0.5', 'minor')).toBe('0.1.0');
    expect(bumpVersion('0.9.9', 'major')).toBe('1.0.0');
  });

  test('版本比较按数值逐段判断而不是按字符串排序', () => {
    expect(compareVersions('0.0.9', '0.0.10')).toBe(-1);
    expect(compareVersions('1.0.0', '0.99.99')).toBe(1);
    expect(compareVersions('v0.0.6', '0.0.6')).toBe(0);
  });

  test('显式版本必须高于当前版本，默认按 patch 升级', () => {
    expect(resolveNextVersion('0.0.5', { version: '0.1.0' })).toBe('0.1.0');
    expect(resolveNextVersion('0.0.5', { bump: 'minor' })).toBe('0.1.0');
    expect(resolveNextVersion('0.0.5', {})).toBe('0.0.6');
    expect(() => resolveNextVersion('0.0.5', { version: '0.0.5' })).toThrow(/必须高于当前版本/);
    expect(() => resolveNextVersion('0.0.5', { version: '0.0.2' })).toThrow(/必须高于当前版本/);
  });
});

describe('release-win 参数解析', () => {
  test('缺省使用 patch 升级且不覆盖、不续跑', () => {
    expect(parseReleaseArgs([])).toEqual({
      version: null,
      bump: 'patch',
      overwrite: false,
      resume: false,
      skipBuild: false,
      skipRust: false,
      remote: null,
      help: false,
    });
  });

  test('解析完整选项', () => {
    expect(
      parseReleaseArgs([
        '--version',
        '0.1.0',
        '--overwrite',
      ]),
    ).toEqual({
      version: '0.1.0',
      bump: 'patch',
      overwrite: true,
      resume: false,
      skipBuild: false,
      skipRust: false,
      remote: null,
      help: false,
    });
    expect(
      parseReleaseArgs(['--bump', 'minor', '--remote', 'github']),
    ).toEqual({
      version: null,
      bump: 'minor',
      overwrite: false,
      resume: false,
      skipBuild: false,
      skipRust: false,
      remote: 'github',
      help: false,
    });
    expect(parseReleaseArgs(['--resume', '--overwrite', '--skip-build'])).toEqual({
      version: null,
      bump: 'patch',
      overwrite: true,
      resume: true,
      skipBuild: true,
      skipRust: false,
      remote: null,
      help: false,
    });
  });

  test('拒绝互斥组合、非法升级档位、未知参数与缺失参数值', () => {
    expect(() => parseReleaseArgs(['--version', '0.1.0', '--bump', 'minor'])).toThrow(/不能同时使用/);
    expect(() => parseReleaseArgs(['--resume', '--version', '0.1.0'])).toThrow(/不能同时使用/);
    expect(() => parseReleaseArgs(['--resume', '--bump', 'minor'])).toThrow(/不能同时使用/);
    expect(() => parseReleaseArgs(['--bump', 'huge'])).toThrow(/只支持 patch、minor、major/);
    expect(() => parseReleaseArgs(['--unknown'])).toThrow(/未知参数/);
    expect(() => parseReleaseArgs(['--version'])).toThrow(/缺少参数值/);
    expect(() => parseReleaseArgs(['--remote', '--overwrite'])).toThrow(/缺少参数值/);
    expect(() => parseReleaseArgs(['--skip-build'])).toThrow(/只能与 --resume 一起使用/);
  });
});

describe('release-win package.json 与发布产物', () => {
  test('仅替换顶层 version 并保留其余文本与嵌套 version 字段', () => {
    const raw = [
      '{',
      '  "name": "yuna",',
      '  "version": "0.0.5",',
      '  "nested": { "version": "9.9.9" }',
      '}',
      '',
    ].join('\n');
    const updated = replacePackageVersion(raw, '0.0.6');
    expect(updated).toContain('  "version": "0.0.6",');
    expect(updated).toContain('"nested": { "version": "9.9.9" }');
    expect(raw).toContain('  "version": "0.0.5",');
  });

  test('缺少 version 字段时直接报错', () => {
    expect(() => replacePackageVersion('{\n  "name": "yuna"\n}\n', '0.0.6')).toThrow(
      /未找到顶层 version 字段/,
    );
  });

  test('按固定顺序生成安装包、更新元数据与增量块文件名', () => {
    expect(
      expectedReleaseAssetNames({ productName: 'Yuna', version: '0.0.6' }),
    ).toEqual([
      'Yuna_Setup_0.0.6.exe',
      'latest.yml',
      'Yuna_Setup_0.0.6.exe.blockmap',
    ]);
  });
});

describe('release-win GitHub 仓库与远端', () => {
  test('支持 https、ssh 与 repository 对象写法', () => {
    expect(parseGitHubRepository('https://github.com/424490034/yuan-platform.git')).toEqual({
      owner: '424490034',
      repo: 'yuan-platform',
    });
    expect(parseGitHubRepository('git@github.com:424490034/yuan-platform.git')).toEqual({
      owner: '424490034',
      repo: 'yuan-platform',
    });
    expect(
      parseGitHubRepository({ type: 'git', url: 'https://github.com/owner/repo' }),
    ).toEqual({ owner: 'owner', repo: 'repo' });
  });

  test('拒绝非 GitHub 地址与缺失 repository', () => {
    expect(() => parseGitHubRepository('https://gitee.com/owner/repo.git')).toThrow(
      /不是 GitHub 仓库地址/,
    );
    expect(() => parseGitHubRepository(undefined)).toThrow(/缺少 repository 地址/);
  });

  test('解析 git remote -v 并合并同名 remote 的 fetch/push 地址', () => {
    const output = [
      'github\thttps://github.com/424490034/yuan-platform.git (fetch)',
      'github\thttps://github.com/424490034/yuan-platform.git (push)',
      'origin\thttps://gitee.com/xl424490034/yuan-platform.git (fetch)',
      'origin\thttps://gitee.com/xl424490034/yuan-platform.git (push)',
      'all\thttps://gitee.com/xl424490034/yuan-platform.git (push)',
      'all\thttps://github.com/424490034/yuan-platform.git (push)',
    ].join('\n');
    expect(parseGitRemoteVerbose(output)).toEqual([
      {
        name: 'github',
        fetchUrls: ['https://github.com/424490034/yuan-platform.git'],
        pushUrls: ['https://github.com/424490034/yuan-platform.git'],
      },
      {
        name: 'origin',
        fetchUrls: ['https://gitee.com/xl424490034/yuan-platform.git'],
        pushUrls: ['https://gitee.com/xl424490034/yuan-platform.git'],
      },
      {
        name: 'all',
        fetchUrls: [],
        pushUrls: [
          'https://gitee.com/xl424490034/yuan-platform.git',
          'https://github.com/424490034/yuan-platform.git',
        ],
      },
    ]);
  });

  test('优先选择只推送目标 GitHub 仓库的 github/origin 远端，不误选 all', () => {
    const repository = { owner: '424490034', repo: 'yuan-platform' };
    const remotes = parseGitRemoteVerbose(
      [
        'all\thttps://gitee.com/xl424490034/yuan-platform.git (push)',
        'all\thttps://github.com/424490034/yuan-platform.git (push)',
        'github\thttps://github.com/424490034/yuan-platform.git (push)',
        'origin\thttps://gitee.com/xl424490034/yuan-platform.git (push)',
      ].join('\n'),
    );
    expect(chooseGitHubRemote({ remotes, repository })).toBe('github');
    expect(chooseGitHubRemote({ remotes, repository, hint: 'all' })).toBe('all');
    expect(() => chooseGitHubRemote({ remotes, repository, hint: 'missing' })).toThrow(
      /未找到 git remote/,
    );
    expect(
      chooseGitHubRemote({
        remotes: remotes.filter((remote) => remote.name === 'github'),
        repository,
      }),
    ).toBe('github');
    expect(() => chooseGitHubRemote({ remotes: remotes.slice(0, 1), repository })).toThrow(
      /未找到指向该 GitHub 仓库的推送远端/,
    );
    expect(() =>
      chooseGitHubRemote({
        remotes: parseGitRemoteVerbose('origin\thttps://gitee.com/x/y.git (push)'),
        repository,
      }),
    ).toThrow(/未找到指向该 GitHub 仓库的推送远端/);
  });

  test('token 优先 GH_TOKEN，回退 GITHUB_TOKEN，缺失时报错', () => {
    expect(resolveGitHubToken({ GH_TOKEN: ' a ', GITHUB_TOKEN: 'b' })).toBe('a');
    expect(resolveGitHubToken({ GITHUB_TOKEN: 'b' })).toBe('b');
    expect(() => resolveGitHubToken({})).toThrow(/缺少 GitHub 访问令牌/);
  });
});

describe('release-win 资产同步策略', () => {
  const expectedNames = expectedReleaseAssetNames({ productName: 'Yuna', version: '0.0.6' });
  const existingAssets = [
    { id: 1, name: 'Yuna_Setup_0.0.6.exe' },
    { id: 2, name: 'old-notes.txt' },
    { id: 3, name: 'latest.yml' },
  ];

  test('同名资产默认拒绝，且不删除任何资产', () => {
    expect(() =>
      planReleaseAssetSync({ expectedNames, existingAssets, overwrite: false }),
    ).toThrow(/已存在同名资产/);
  });

  test('覆盖模式只删除同名资产并重传全部预期产物', () => {
    expect(
      planReleaseAssetSync({ expectedNames, existingAssets, overwrite: true }),
    ).toEqual({ deleteIds: [1, 3], uploadNames: expectedNames });
  });

  test('仅存在无关资产时不删除，按原顺序上传全部预期产物', () => {
    expect(
      planReleaseAssetSync({
        expectedNames,
        existingAssets: [{ id: 2, name: 'old-notes.txt' }],
        overwrite: false,
      }),
    ).toEqual({ deleteIds: [], uploadNames: expectedNames });
  });

  test('release 不存在时先创建，再按 exe → latest.yml → blockmap 顺序上传', async () => {
    const { api, state } = createFakeApi(null);
    const logs: string[] = [];
    const result = await syncReleaseAssets({
      api,
      tag: 'v0.0.6',
      targetCommitish: 'abc123',
      files: makeFiles(),
      overwrite: false,
      log: (message) => logs.push(message),
    });
    expect(state.created).toEqual([{ tag: 'v0.0.6', targetCommitish: 'abc123' }]);
    expect(result.created).toBe(true);
    expect(state.uploaded.map((item) => item.name)).toEqual([
      'Yuna_Setup_0.0.6.exe',
      'latest.yml',
      'Yuna_Setup_0.0.6.exe.blockmap',
    ]);
    expect(result.uploaded).toEqual(state.uploaded.map((item) => item.name));
    expect(result.release.assets).toHaveLength(3);
    expect(logs).toContain('创建 GitHub release v0.0.6');
  });

  test('release 已存在时复用并保留无关资产', async () => {
    const { api, state } = createFakeApi({
      id: 77,
      htmlUrl: 'https://github.com/424490034/yuan-platform/releases/tag/v0.0.6',
      assets: [{ id: 2, name: 'old-notes.txt' }],
    });
    const result = await syncReleaseAssets({
      api,
      tag: 'v0.0.6',
      targetCommitish: 'abc123',
      files: makeFiles(),
      overwrite: false,
    });
    expect(state.created).toEqual([]);
    expect(state.deleted).toEqual([]);
    expect(result.created).toBe(false);
    expect(result.release.assets.map((asset) => asset.name)).toContain('old-notes.txt');
    expect(state.uploaded).toHaveLength(3);
  });

  test('release 已存在同名资产且未覆盖时报错，且不产生删除或上传副作用', async () => {
    const { api, state } = createFakeApi({
      id: 77,
      htmlUrl: 'https://github.com/424490034/yuan-platform/releases/tag/v0.0.6',
      assets: [
        { id: 1, name: 'Yuna_Setup_0.0.6.exe' },
        { id: 3, name: 'latest.yml' },
      ],
    });
    await expect(
      syncReleaseAssets({
        api,
        tag: 'v0.0.6',
        targetCommitish: 'abc123',
        files: makeFiles(),
        overwrite: false,
      }),
    ).rejects.toThrow(/已存在同名资产/);
    expect(state.deleted).toEqual([]);
    expect(state.uploaded).toEqual([]);
  });

  test('覆盖模式先删除同名资产再上传，并存留无关资产', async () => {
    const { api, state } = createFakeApi({
      id: 77,
      htmlUrl: 'https://github.com/424490034/yuan-platform/releases/tag/v0.0.6',
      assets: [
        { id: 1, name: 'Yuna_Setup_0.0.6.exe' },
        { id: 3, name: 'latest.yml' },
        { id: 2, name: 'old-notes.txt' },
      ],
    });
    const result = await syncReleaseAssets({
      api,
      tag: 'v0.0.6',
      targetCommitish: 'abc123',
      files: makeFiles(),
      overwrite: true,
    });
    expect(state.deleted).toEqual([1, 3]);
    expect(result.removed).toEqual(['Yuna_Setup_0.0.6.exe', 'latest.yml']);
    expect(state.uploaded).toHaveLength(3);
    expect(result.release.assets.map((asset) => asset.name)).toContain('old-notes.txt');
  });
});
