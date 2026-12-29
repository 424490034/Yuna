/**
 * 插件依赖物化器测试：聚合 package.json、包管理器安装、宿主 peer 链接。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
  buildPeerLinkPlan,
  findHostPackageDirSync,
  findMissingPackagesSync,
  mergeDependencyMaps,
  readPluginDependencyManifestSync,
} from '../pluginDependencyMaterializeCore';
import {
  ensurePluginDependenciesMaterializedAsync,
  resetDependencyMaterializeMemoForTest,
  type PackageManagerRunner,
} from '../pluginDependencyMaterialize';

/** 临时根目录 */
let tmpRoot: string;

beforeEach(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-dep-mat-'));
  resetDependencyMaterializeMemoForTest();
});

afterEach(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

describe('pluginDependencyMaterializeCore', () => {
  test('readPluginDependencyManifestSync 缺清单返回 null', () => {
    expect(readPluginDependencyManifestSync(path.join(tmpRoot, 'none'))).toBeNull();
  });

  test('readPluginDependencyManifestSync 提取 dependencies 与 peerDependencies', () => {
    const dir = path.join(tmpRoot, 'plugin-a');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      path.join(dir, 'package.json'),
      JSON.stringify({
        name: 'plugin-a',
        dependencies: { zod: '^4.0.0' },
        peerDependencies: { '@deepseek-ai/cordis': '^4.0.0' },
        devDependencies: { typescript: '^5.0.0' },
      }),
      'utf8',
    );
    expect(readPluginDependencyManifestSync(dir)).toEqual({
      dependencies: { zod: '^4.0.0' },
      peerDependencies: { '@deepseek-ai/cordis': '^4.0.0' },
    });
  });

  test('mergeDependencyMaps 并集且既有条目优先（防版本漂移）', () => {
    expect(
      mergeDependencyMaps({ zod: '^4.0.0', openai: '7.0.0' }, [
        { zod: '^3.0.0', '@anthropic-ai/sdk': '0.1.0' },
        { '@anthropic-ai/sdk': '0.2.0' },
      ]),
    ).toEqual({ zod: '^4.0.0', openai: '7.0.0', '@anthropic-ai/sdk': '0.1.0' });
  });

  test('findMissingPackagesSync 标记 node_modules 缺失的包', () => {
    const root = path.join(tmpRoot, 'plugins-root');
    fs.mkdirSync(path.join(root, 'node_modules', 'zod'), { recursive: true });
    fs.writeFileSync(path.join(root, 'node_modules', 'zod', 'package.json'), '{}', 'utf8');
    expect(findMissingPackagesSync(root, { zod: '^4.0.0', openai: '^7.0.0' })).toEqual(['openai']);
  });

  test('findHostPackageDirSync 沿宿主祖先链定位包目录', () => {
    const hostRoot = path.join(tmpRoot, 'host');
    const pkgDir = path.join(hostRoot, 'node_modules', '@deepseek-ai', 'dsh-llm');
    fs.mkdirSync(pkgDir, { recursive: true });
    fs.writeFileSync(path.join(pkgDir, 'package.json'), '{"name":"@deepseek-ai/dsh-llm"}', 'utf8');
    const hostBase = path.join(hostRoot, 'src', 'main', 'deep');
    expect(findHostPackageDirSync('@deepseek-ai/dsh-llm', hostBase)).toBe(pkgDir);
    expect(findHostPackageDirSync('@deepseek-ai/absent', hostBase)).toBeNull();
  });

  test('buildPeerLinkPlan 只规划缺失且宿主可提供的 peer', () => {
    const root = path.join(tmpRoot, 'plugins-root-2');
    const hostRoot = path.join(tmpRoot, 'host-2');
    const hostPkg = path.join(hostRoot, 'node_modules', '@deepseek-ai', 'dsh-credentials');
    fs.mkdirSync(path.join(root, 'node_modules', 'react'), { recursive: true });
    fs.writeFileSync(path.join(root, 'node_modules', 'react', 'package.json'), '{}', 'utf8');
    fs.mkdirSync(hostPkg, { recursive: true });
    fs.writeFileSync(path.join(hostPkg, 'package.json'), '{}', 'utf8');
    expect(
      buildPeerLinkPlan(
        root,
        { react: '^18.0.0', '@deepseek-ai/dsh-credentials': '^0.2.0', unknown: '^1.0.0' },
        path.join(hostRoot, 'src'),
      ),
    ).toEqual([{ name: '@deepseek-ai/dsh-credentials', target: hostPkg }]);
  });
});

describe('ensurePluginDependenciesMaterializedAsync', () => {
  test('无依赖清单时跳过且不建根 package.json', async () => {
    const pluginDir = path.join(tmpRoot, 'plugins', 'plain');
    fs.mkdirSync(pluginDir, { recursive: true });
    fs.writeFileSync(path.join(pluginDir, 'package.json'), '{"name":"plain"}', 'utf8');
    const runner = jest.fn<ReturnType<PackageManagerRunner>, Parameters<PackageManagerRunner>>();
    const result = await ensurePluginDependenciesMaterializedAsync(pluginDir, {
      hostBase: tmpRoot,
      runPackageManager: runner as PackageManagerRunner,
    });
    expect(result.ok).toBe(true);
    expect(result.skipped).toBe(true);
    expect(fs.existsSync(path.join(tmpRoot, 'plugins', 'package.json'))).toBe(false);
    expect(runner).not.toHaveBeenCalled();
  });

  test('无依赖声明也建立插件自链接（bundle 子行包名自引用依赖）', async () => {
    const root = path.join(tmpRoot, 'plugins-self');
    const pluginDir = path.join(root, 'dsh-orb');
    fs.mkdirSync(pluginDir, { recursive: true });
    fs.writeFileSync(path.join(pluginDir, 'package.json'), '{"name":"dsh-orb"}', 'utf8');
    const runner = jest.fn<ReturnType<PackageManagerRunner>, Parameters<PackageManagerRunner>>();
    await ensurePluginDependenciesMaterializedAsync(pluginDir, {
      hostBase: tmpRoot,
      runPackageManager: runner as PackageManagerRunner,
    });
    const linkPath = path.join(root, 'node_modules', 'dsh-orb');
    expect(fs.existsSync(path.join(linkPath, 'package.json'))).toBe(true);
    // info Windows junction / POSIX symlink 均以 realpath 归一到安装目录
    expect(fs.realpathSync(linkPath).toLowerCase()).toBe(path.resolve(pluginDir).toLowerCase());
  });

  test('自链接幂等：既有正确链接不重建，冲突链接不覆盖', async () => {
    const root = path.join(tmpRoot, 'plugins-conflict');
    const pluginDir = path.join(root, 'dsh-orb');
    fs.mkdirSync(pluginDir, { recursive: true });
    fs.writeFileSync(path.join(pluginDir, 'package.json'), '{"name":"dsh-orb"}', 'utf8');
    // info 冲突链接：同名但指向其他目录（如兄弟插件旧版）
    const other = path.join(root, 'other-dsh-orb');
    fs.mkdirSync(other, { recursive: true });
    fs.writeFileSync(path.join(other, 'package.json'), '{"name":"dsh-orb"}', 'utf8');
    const linkPath = path.join(root, 'node_modules', 'dsh-orb');
    fs.mkdirSync(path.dirname(linkPath), { recursive: true });
    fs.symlinkSync(other, linkPath, process.platform === 'win32' ? 'junction' : 'dir');
    await ensurePluginDependenciesMaterializedAsync(pluginDir, {
      hostBase: tmpRoot,
      runPackageManager: jest.fn() as unknown as PackageManagerRunner,
    });
    // info 冲突链接保持原样（不覆盖），不阻断流程
    expect(fs.realpathSync(linkPath).toLowerCase()).toBe(fs.realpathSync(other).toLowerCase());
  });

  test('依赖缺失时聚合根 package.json 并执行包管理器', async () => {
    const root = path.join(tmpRoot, 'plugins');
    const pluginDir = path.join(root, 'plugin-a');
    fs.mkdirSync(pluginDir, { recursive: true });
    fs.writeFileSync(
      path.join(pluginDir, 'package.json'),
      JSON.stringify({ name: 'plugin-a', dependencies: { zod: '^4.0.0' } }),
      'utf8',
    );
    const runner = jest.fn<ReturnType<PackageManagerRunner>, Parameters<PackageManagerRunner>>(
      (cwd, pm, args) => {
        expect(cwd).toBe(root);
        expect(pm).toBe('pnpm');
        // info pnpm 安装参数带 --ignore-workspace：隔离宿主 workspace 语义（防止误挂进根 workspace）
        expect(args).toEqual(['install', '--ignore-workspace']);
        // info 模拟安装产物落盘
        fs.mkdirSync(path.join(cwd, 'node_modules', 'zod'), { recursive: true });
        fs.writeFileSync(path.join(cwd, 'node_modules', 'zod', 'package.json'), '{}', 'utf8');
        return Promise.resolve({ exitCode: 0 });
      },
    );
    const result = await ensurePluginDependenciesMaterializedAsync(pluginDir, {
      hostBase: tmpRoot,
      packageManager: 'pnpm',
      runPackageManager: runner as PackageManagerRunner,
    });
    expect(result.ok).toBe(true);
    expect(result.installRan).toBe(true);
    expect(result.packageManager).toBe('pnpm');
    const rootPkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as {
      dependencies?: Record<string, string>;
    };
    expect(rootPkg.dependencies).toEqual({ zod: '^4.0.0' });
  });

  test('依赖齐备时幂等跳过安装但仍聚合清单', async () => {
    const root = path.join(tmpRoot, 'plugins-idem');
    const pluginDir = path.join(root, 'plugin-a');
    fs.mkdirSync(path.join(root, 'node_modules', 'zod'), { recursive: true });
    fs.writeFileSync(path.join(root, 'node_modules', 'zod', 'package.json'), '{}', 'utf8');
    fs.mkdirSync(pluginDir, { recursive: true });
    fs.writeFileSync(
      path.join(pluginDir, 'package.json'),
      JSON.stringify({ name: 'plugin-a', dependencies: { zod: '^4.0.0' } }),
      'utf8',
    );
    const runner = jest.fn<ReturnType<PackageManagerRunner>, Parameters<PackageManagerRunner>>();
    const result = await ensurePluginDependenciesMaterializedAsync(pluginDir, {
      hostBase: tmpRoot,
      runPackageManager: runner as PackageManagerRunner,
    });
    expect(result.ok).toBe(true);
    expect(result.installRan).toBe(false);
    expect(runner).not.toHaveBeenCalled();
    const rootPkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as {
      dependencies?: Record<string, string>;
    };
    expect(rootPkg.dependencies).toEqual({ zod: '^4.0.0' });
  });

  test('宿主 peer 以 junction 链接且不覆盖已存在条目', async () => {
    const root = path.join(tmpRoot, 'plugins-peer');
    const pluginDir = path.join(root, 'plugin-a');
    const hostRoot = path.join(tmpRoot, 'host-peer');
    const hostPkg = path.join(hostRoot, 'node_modules', '@deepseek-ai', 'dsh-llm');
    fs.mkdirSync(pluginDir, { recursive: true });
    fs.mkdirSync(hostPkg, { recursive: true });
    fs.writeFileSync(path.join(hostPkg, 'package.json'), '{}', 'utf8');
    fs.writeFileSync(
      path.join(pluginDir, 'package.json'),
      JSON.stringify({
        name: 'plugin-a',
        peerDependencies: { '@deepseek-ai/dsh-llm': '^0.2.0', '@deepseek-ai/dsh-missing': '^0.1.0' },
      }),
      'utf8',
    );
    const result = await ensurePluginDependenciesMaterializedAsync(pluginDir, {
      hostBase: path.join(hostRoot, 'src'),
      runPackageManager: jest.fn<ReturnType<PackageManagerRunner>, Parameters<PackageManagerRunner>>() as unknown as PackageManagerRunner,
    });
    expect(result.ok).toBe(true);
    expect(result.linkedPeers).toEqual(['@deepseek-ai/dsh-llm']);
    expect(fs.existsSync(path.join(root, 'node_modules', '@deepseek-ai', 'dsh-llm', 'package.json'))).toBe(true);
    expect(fs.existsSync(path.join(root, 'node_modules', '@deepseek-ai', 'dsh-missing'))).toBe(false);
  });

  test('已存在且指向当前宿主的 peer 链接按幂等满足，不重复创建触发 EEXIST', async () => {
    const root = path.join(tmpRoot, 'plugins-peer-existing');
    const pluginDir = path.join(root, 'plugin-a');
    const hostRoot = path.join(tmpRoot, 'host-peer-existing');
    const hostPkg = path.join(hostRoot, 'node_modules', '@deepseek-ai', 'dsh-llm');
    fs.mkdirSync(pluginDir, { recursive: true });
    fs.mkdirSync(hostPkg, { recursive: true });
    fs.writeFileSync(path.join(hostPkg, 'package.json'), '{}', 'utf8');
    fs.writeFileSync(
      path.join(pluginDir, 'package.json'),
      JSON.stringify({
        name: 'plugin-a',
        peerDependencies: { '@deepseek-ai/dsh-llm': '^0.2.0' },
      }),
      'utf8',
    );
    const linkPath = path.join(root, 'node_modules', '@deepseek-ai', 'dsh-llm');
    fs.mkdirSync(path.dirname(linkPath), { recursive: true });
    fs.symlinkSync(hostPkg, linkPath, process.platform === 'win32' ? 'junction' : 'dir');

    // info 模拟 asar 宿主包：经 junction 查不到 package.json（EEXIST 的真实触发条件）
    const realExists = fs.existsSync.bind(fs);
    const linkPackageJson = path.join(linkPath, 'package.json').toLowerCase();
    const existsSpy = jest.spyOn(fs, 'existsSync').mockImplementation((target) => {
      if (path.resolve(String(target)).toLowerCase() === linkPackageJson) {
        return false;
      }
      return realExists(target);
    });
    try {
      const result = await ensurePluginDependenciesMaterializedAsync(pluginDir, {
        hostBase: path.join(hostRoot, 'src'),
        runPackageManager: jest.fn() as unknown as PackageManagerRunner,
      });
      expect(result.linkedPeers).toEqual(['@deepseek-ai/dsh-llm']);
    } finally {
      existsSpy.mockRestore();
    }
    expect(fs.lstatSync(linkPath).isSymbolicLink()).toBe(true);
    expect(fs.realpathSync(linkPath).toLowerCase()).toBe(fs.realpathSync(hostPkg).toLowerCase());
  });

  test('包管理器失败不阻断流程，peer 链接继续，错误入结果', async () => {
    const root = path.join(tmpRoot, 'plugins-fail');
    const pluginDir = path.join(root, 'plugin-a');
    const hostRoot = path.join(tmpRoot, 'host-fail');
    const hostPkg = path.join(hostRoot, 'node_modules', '@deepseek-ai', 'dsh-llm');
    fs.mkdirSync(pluginDir, { recursive: true });
    fs.mkdirSync(hostPkg, { recursive: true });
    fs.writeFileSync(path.join(hostPkg, 'package.json'), '{}', 'utf8');
    fs.writeFileSync(
      path.join(pluginDir, 'package.json'),
      JSON.stringify({
        name: 'plugin-a',
        dependencies: { 'some-missing-dep': '^1.0.0' },
        peerDependencies: { '@deepseek-ai/dsh-llm': '^0.2.0' },
      }),
      'utf8',
    );
    const runner = jest.fn<ReturnType<PackageManagerRunner>, Parameters<PackageManagerRunner>>(() =>
      Promise.resolve({ exitCode: 1, stderr: 'registry unreachable' }),
    );
    const result = await ensurePluginDependenciesMaterializedAsync(pluginDir, {
      hostBase: path.join(hostRoot, 'src'),
      packageManager: 'pnpm',
      runPackageManager: runner as PackageManagerRunner,
    });
    expect(result.ok).toBe(true);
    expect(result.installRan).toBe(true);
    expect(result.installError).toContain('registry unreachable');
    expect(result.linkedPeers).toEqual(['@deepseek-ai/dsh-llm']);
  });

  test('同依赖指纹的失败复用记忆（不重跑包管理器）', async () => {
    const root = path.join(tmpRoot, 'plugins-memo');
    const pluginDir = path.join(root, 'plugin-a');
    fs.mkdirSync(pluginDir, { recursive: true });
    fs.writeFileSync(
      path.join(pluginDir, 'package.json'),
      JSON.stringify({ name: 'plugin-a', dependencies: { 'some-missing-dep': '^1.0.0' } }),
      'utf8',
    );
    const runner = jest.fn<ReturnType<PackageManagerRunner>, Parameters<PackageManagerRunner>>(() =>
      Promise.resolve({ exitCode: 1, stderr: 'registry unreachable' }),
    );
    const options = {
      hostBase: tmpRoot,
      packageManager: 'pnpm' as const,
      runPackageManager: runner as PackageManagerRunner,
    };
    const first = await ensurePluginDependenciesMaterializedAsync(pluginDir, options);
    expect(first.installError).toContain('registry unreachable');
    // info 清单未变：第二次调用直接复用失败结果（不重跑安装）
    const second = await ensurePluginDependenciesMaterializedAsync(pluginDir, options);
    expect(second.installError).toContain('registry unreachable');
    expect(runner).toHaveBeenCalledTimes(1);
    // info 清单变化：记忆失效，重新物化
    fs.writeFileSync(
      path.join(pluginDir, 'package.json'),
      JSON.stringify({ name: 'plugin-a', dependencies: { zod: '^4.0.0' } }),
      'utf8',
    );
    const runner2 = jest.fn<ReturnType<PackageManagerRunner>, Parameters<PackageManagerRunner>>(() =>
      Promise.resolve({ exitCode: 0 }),
    );
    const third = await ensurePluginDependenciesMaterializedAsync(pluginDir, {
      hostBase: tmpRoot,
      packageManager: 'pnpm',
      runPackageManager: runner2 as PackageManagerRunner,
    });
    expect(third.installError).toBeUndefined();
    expect(runner2).toHaveBeenCalledTimes(1);
  });
});
