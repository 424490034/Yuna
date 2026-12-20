/**
 * @jest-environment node
 */
// info pluginRegistry 单元测试：双根枚举 + project 遮蔽 user + lockfile 状态 + 项目覆盖三键 + 市场注册表生命周期
// info 断言对应蓝本行为（loader.ts L69-L285、runtime-config.ts L7-L31、manager.ts L95-L103/L139-L248/L460-L523）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  addMarketplace,
  classifyVersionChange,
  collectPluginsAtRoot,
  getEnabledPlugins,
  installPluginEntry,
  normalizePluginRuntimeConfig,
  readPluginRuntimeConfig,
  removeMarketplace,
  updateMarketplace,
  writePluginRuntimeConfig,
} from '../pluginRegistry';

// info 临时目录（user 根 / project 根 / 市场缓存根）
let tmpRoot: string;
let userRoot: string;
let projectRoot: string;
let marketplacesCacheDir: string;

beforeEach(() => {
  tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-plugin-registry-'));
  userRoot = path.join(tmpRoot, 'user-plugins');
  projectRoot = path.join(tmpRoot, 'project', '.omp', 'plugins');
  marketplacesCacheDir = path.join(tmpRoot, 'marketplaces-cache');
  fs.mkdirSync(userRoot, { recursive: true });
  fs.mkdirSync(projectRoot, { recursive: true });
  fs.mkdirSync(marketplacesCacheDir, { recursive: true });
});

afterEach(() => {
  fs.rmSync(tmpRoot, { recursive: true, force: true });
});

/** 在指定根下创建带 manifest 的插件包（package.json omp/pi 字段） */
function makePluginPackage(root: string, name: string, manifest: Record<string, unknown>, version = '1.0.0'): string {
  const pkgDir = path.join(root, 'node_modules', name);
  fs.mkdirSync(pkgDir, { recursive: true });
  fs.writeFileSync(
    path.join(pkgDir, 'package.json'),
    JSON.stringify({ name, version, omp: manifest }),
    'utf8',
  );
  return pkgDir;
}

/** 写根 package.json 依赖表 */
function writeRootPackageJson(root: string, dependencies: Record<string, string>): void {
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ dependencies }), 'utf8');
}

/** 写根 lockfile */
function writeRootLockfile(root: string, config: Record<string, unknown>): void {
  fs.writeFileSync(path.join(root, 'omp-plugins.lock.json'), JSON.stringify(config), 'utf8');
}

describe('lockfile 归一化与 0600 原子写', () => {
  test('空对象/缺字段 lockfile 归一化为空表（不抛错）', () => {
    expect(normalizePluginRuntimeConfig({})).toEqual({ plugins: {}, settings: {} });
    expect(normalizePluginRuntimeConfig({ plugins: { a: { version: '1', enabledFeatures: null, enabled: true } } }).settings).toEqual({});
    expect(normalizePluginRuntimeConfig(undefined as unknown as Record<string, never>).plugins).toEqual({});
  });

  test('读取入口 normalize：仅 {} 的 lockfile 不抛错并回空表', async () => {
    writeRootLockfile(userRoot, {});
    const config = await readPluginRuntimeConfig(userRoot);
    expect(config).toEqual({ plugins: {}, settings: {} });
  });

  test('写入采用临时文件 + 原子替换（写入后内容完整可读）', async () => {
    const config = {
      plugins: { demo: { version: '1.0.0', enabledFeatures: ['core'], enabled: false } },
      settings: { demo: { token: 'secret-value' } },
    };
    await writePluginRuntimeConfig(path.join(userRoot, 'omp-plugins.lock.json'), config);
    const readBack = await readPluginRuntimeConfig(userRoot);
    expect(readBack.plugins.demo).toEqual({ version: '1.0.0', enabledFeatures: ['core'], enabled: false });
    expect(readBack.settings.demo).toEqual({ token: 'secret-value' });
    // info 写入后无临时残留
    const leftovers = fs.readdirSync(userRoot).filter((f) => f.endsWith('.tmp'));
    expect(leftovers).toEqual([]);
  });

  test('lockfile-only 条目双形态：无 package.json 的 link-only 布局保留', async () => {
    // info 无根 package.json：lockfile 条目保留（link-only 布局）
    const pkgDir = makePluginPackage(userRoot, 'linked-only', { name: 'linked-only' });
    writeRootLockfile(userRoot, { plugins: { 'linked-only': { version: '1.0.0', enabledFeatures: null, enabled: true } } });
    const plugins = await collectPluginsAtRoot(userRoot, {}, 'user');
    expect(plugins.map((p) => p.name)).toEqual(['linked-only']);
    void pkgDir;
  });

  test('lockfile-only 条目：有 package.json 且非 symlink 时 warn 跳过（stale）', async () => {
    makePluginPackage(userRoot, 'ghost', { name: 'ghost' });
    writeRootPackageJson(userRoot, { other: '^1.0.0' });
    writeRootLockfile(userRoot, { plugins: { ghost: { version: '1.0.0', enabledFeatures: null, enabled: true } } });
    const plugins = await collectPluginsAtRoot(userRoot, {}, 'user');
    expect(plugins.map((p) => p.name)).toEqual([]);
  });

  test('不可读包 warn 跳过不拖垮兄弟包（损坏 package.json）', async () => {
    makePluginPackage(userRoot, 'good', { name: 'good' });
    const badDir = path.join(userRoot, 'node_modules', 'bad');
    fs.mkdirSync(badDir, { recursive: true });
    fs.writeFileSync(path.join(badDir, 'package.json'), '{broken', 'utf8');
    writeRootPackageJson(userRoot, { good: '^1.0.0', bad: '^1.0.0' });
    const plugins = await collectPluginsAtRoot(userRoot, {}, 'user');
    expect(plugins.map((p) => p.name)).toEqual(['good']);
  });

  test('全局 enabled:false 与 project disabled 均跳过', async () => {
    makePluginPackage(userRoot, 'glob-off', { name: 'glob-off' });
    makePluginPackage(userRoot, 'proj-off', { name: 'proj-off' });
    writeRootPackageJson(userRoot, { 'glob-off': '^1.0.0', 'proj-off': '^1.0.0' });
    writeRootLockfile(userRoot, {
      plugins: {
        'glob-off': { version: '1.0.0', enabledFeatures: null, enabled: false },
        'proj-off': { version: '1.0.0', enabledFeatures: null, enabled: true },
      },
    });
    const plugins = await collectPluginsAtRoot(userRoot, { disabled: ['proj-off'] }, 'user');
    expect(plugins).toEqual([]);
  });

  test('feature 解析优先级：project overrides > lockfile runtimeState > null', async () => {
    makePluginPackage(userRoot, 'feat', { name: 'feat' });
    writeRootPackageJson(userRoot, { feat: '^1.0.0' });
    writeRootLockfile(userRoot, { plugins: { feat: { version: '1.0.0', enabledFeatures: ['lock'], enabled: true } } });
    const byLock = await collectPluginsAtRoot(userRoot, {}, 'user');
    expect(byLock[0].enabledFeatures).toEqual(['lock']);
    const byProject = await collectPluginsAtRoot(userRoot, { features: { feat: ['proj'] } }, 'user');
    expect(byProject[0].enabledFeatures).toEqual(['proj']);
    writeRootLockfile(userRoot, { plugins: { feat: { version: '1.0.0', enabledFeatures: null, enabled: true } } });
    const byNull = await collectPluginsAtRoot(userRoot, {}, 'user');
    expect(byNull[0].enabledFeatures).toBeNull();
  });
});

describe('P2 双根枚举 + project 遮蔽 user', () => {
  test('同名包 project 版生效（Map 后写覆盖）', async () => {
    makePluginPackage(userRoot, 'shared', { name: 'user-shared' });
    makePluginPackage(projectRoot, 'shared', { name: 'project-shared' });
    writeRootPackageJson(userRoot, { shared: '^1.0.0' });
    writeRootPackageJson(projectRoot, { shared: '^1.0.0' });
    const plugins = await getEnabledPlugins(tmpRoot, { userPluginsRoot: userRoot, projectPluginsRoot: projectRoot });
    expect(plugins).toHaveLength(1);
    expect(plugins[0].manifest.name).toBe('project-shared');
    expect(plugins[0].scope).toBe('project');
  });

  test('仅 user 根有插件时全部返回', async () => {
    makePluginPackage(userRoot, 'solo', { name: 'solo' });
    writeRootPackageJson(userRoot, { solo: '^1.0.0' });
    const plugins = await getEnabledPlugins(tmpRoot, { userPluginsRoot: userRoot, projectPluginsRoot: projectRoot });
    expect(plugins.map((p) => p.name)).toEqual(['solo']);
    expect(plugins[0].scope).toBe('user');
  });

  test('project overrides 的 disabled 对双根生效', async () => {
    makePluginPackage(userRoot, 'shared', { name: 'shared' });
    writeRootPackageJson(userRoot, { shared: '^1.0.0' });
    const overridesPath = path.join(tmpRoot, 'project', '.omp', 'plugin-overrides.json');
    fs.mkdirSync(path.dirname(overridesPath), { recursive: true });
    fs.writeFileSync(overridesPath, JSON.stringify({ disabled: ['shared'] }), 'utf8');
    const plugins = await getEnabledPlugins(path.join(tmpRoot, 'project'), {
      userPluginsRoot: userRoot,
      projectPluginsRoot: projectRoot,
    });
    expect(plugins).toEqual([]);
  });
});

describe('P9 classifyVersionChange 版本比较', () => {
  test('semver 升级/重装/降级判定', () => {
    expect(classifyVersionChange('1.0.0', '1.1.0')).toBe('upgrade');
    expect(classifyVersionChange('1.1.0', '1.0.0')).toBe('downgrade');
    expect(classifyVersionChange('1.0.0', '1.0.0')).toBe('reinstall');
  });

  test('非 semver tag 不同一律按 upgrade（顺序未知）', () => {
    expect(classifyVersionChange('nightly', 'beta')).toBe('upgrade');
    expect(classifyVersionChange('abc123', 'def456')).toBe('upgrade');
  });
});

describe('P8/P9/P10 市场安装（缓存键/重复拒绝/升级保留/迁移）', () => {
  test('installPluginEntry：缓存键 marketplace/name/version 落盘 + 重复安装需 force', async () => {
    const sourceDir = path.join(tmpRoot, 'src-plugin');
    makePluginPackage(path.dirname(path.join(sourceDir, 'x')), 'demo-plugin', { name: 'demo' });
    // info 上面 makePluginPackage 需要 node_modules 结构，这里手动建源目录
    fs.rmSync(path.join(tmpRoot, 'src-plugin', 'node_modules'), { recursive: true, force: true });
    fs.writeFileSync(
      path.join(sourceDir, 'package.json'),
      JSON.stringify({ name: 'demo-plugin', version: '1.0.0', omp: { name: 'demo' } }),
      'utf8',
    );
    const registriesDir = path.join(tmpRoot, 'registries');
    fs.mkdirSync(registriesDir, { recursive: true });

    const entry = await installPluginEntry({
      pluginName: 'demo-plugin',
      marketplace: 'main',
      version: '2.0.1',
      sourcePath: sourceDir,
      scope: 'user',
      pluginsCacheDir: path.join(tmpRoot, 'plugins-cache'),
      runtimeRoot: userRoot,
      installedRegistryPath: path.join(registriesDir, 'installed_plugins.json'),
    });
    expect(entry.installPath).toContain(path.join('main', 'demo-plugin', '2.0.1'));

    // info 重复安装被拒
    await expect(
      installPluginEntry({
        pluginName: 'demo-plugin',
        marketplace: 'main',
        version: '2.0.1',
        sourcePath: sourceDir,
        scope: 'user',
        pluginsCacheDir: path.join(tmpRoot, 'plugins-cache'),
        runtimeRoot: userRoot,
        installedRegistryPath: path.join(registriesDir, 'installed_plugins.json'),
      }),
    ).rejects.toThrow(/already installed/);
  });

  test('升级 preserveState：disabled 升级后仍 disabled；enabledFeatures 保留', async () => {
    const sourceDir = path.join(tmpRoot, 'src-plugin2');
    fs.mkdirSync(sourceDir, { recursive: true });
    fs.writeFileSync(
      path.join(sourceDir, 'package.json'),
      JSON.stringify({ name: 'up-plugin', version: '1.0.0', omp: { name: 'up' } }),
      'utf8',
    );
    const registriesDir = path.join(tmpRoot, 'registries2');
    fs.mkdirSync(registriesDir, { recursive: true });
    const common = {
      pluginName: 'up-plugin',
      marketplace: 'main',
      sourcePath: sourceDir,
      scope: 'user' as const,
      pluginsCacheDir: path.join(tmpRoot, 'plugins-cache2'),
      runtimeRoot: userRoot,
      installedRegistryPath: path.join(registriesDir, 'installed_plugins.json'),
    };

    const first = await installPluginEntry({ ...common, version: '1.0.0' });
    expect(first.enabled).not.toBe(false);
    // info 禁用动作双写：注册表 enabled:false + lockfile enabled:false（市场禁用真实链路）
    await writePluginRuntimeConfig(path.join(userRoot, 'omp-plugins.lock.json'), {
      plugins: { 'up-plugin': { version: '1.0.0', enabledFeatures: ['keep-me'], enabled: false } },
      settings: {},
    });
    const registryPath = path.join(registriesDir, 'installed_plugins.json');
    const rawRegistry = JSON.parse(fs.readFileSync(registryPath, 'utf8')) as {
      plugins: Record<string, Array<{ enabled?: boolean }>>;
    };
    rawRegistry.plugins['up-plugin@main'][0].enabled = false;
    fs.writeFileSync(registryPath, JSON.stringify(rawRegistry), 'utf8');

    const upgraded = await installPluginEntry({ ...common, version: '2.0.0', force: true });
    expect(upgraded.enabled).toBe(false);
    const lock = await readPluginRuntimeConfig(userRoot);
    expect(lock.plugins['up-plugin']).toEqual({ version: '2.0.0', enabledFeatures: ['keep-me'], enabled: false });
  });

  test('case-only rename：feature/settings 状态携带到新名', async () => {
    const sourceDir = path.join(tmpRoot, 'src-plugin3');
    fs.mkdirSync(sourceDir, { recursive: true });
    fs.writeFileSync(
      path.join(sourceDir, 'package.json'),
      JSON.stringify({ name: 'Foo', version: '1.0.0', omp: { name: 'foo' } }),
      'utf8',
    );
    const registriesDir = path.join(tmpRoot, 'registries3');
    fs.mkdirSync(registriesDir, { recursive: true });
    const common = {
      pluginName: 'foo',
      marketplace: 'main',
      sourcePath: sourceDir,
      scope: 'user' as const,
      pluginsCacheDir: path.join(tmpRoot, 'plugins-cache3'),
      runtimeRoot: userRoot,
      installedRegistryPath: path.join(registriesDir, 'installed_plugins.json'),
    };
    await installPluginEntry({ ...common, version: '1.0.0' });
    await writePluginRuntimeConfig(path.join(userRoot, 'omp-plugins.lock.json'), {
      plugins: { Foo: { version: '1.0.0', enabledFeatures: ['pick'], enabled: true } },
      settings: { Foo: { apiKey: 'k-1' } },
    });
    // info 重装触发 rename 迁移：旧名 Foo 的状态带到新名 foo（重装需 force）
    await installPluginEntry({ ...common, version: '1.0.0', force: true, previousRuntimeNames: ['Foo'] });
    const lock = await readPluginRuntimeConfig(userRoot);
    expect(lock.plugins['foo']).toEqual({ version: '1.0.0', enabledFeatures: ['pick'], enabled: true });
    expect(lock.settings['foo']).toEqual({ apiKey: 'k-1' });
  });
});

describe('P14 市场注册表生命周期（add/update/remove）', () => {
  /** 写市场清单目录（含 marketplace.json） */
  function makeMarketplaceSource(dirName: string, catalogName: string): string {
    const mktDir = path.join(tmpRoot, dirName);
    fs.mkdirSync(mktDir, { recursive: true });
    fs.writeFileSync(
      path.join(mktDir, 'marketplace.json'),
      JSON.stringify({ name: catalogName, owner: { name: 'tester' }, plugins: [] }),
      'utf8',
    );
    return mktDir;
  }

  test('addMarketplace：本地源注册 + 持久化 catalog；同名拒绝；大小写碰撞拒绝', async () => {
    const registryPath = path.join(tmpRoot, 'marketplaces.json');
    const src = makeMarketplaceSource('mkt-src', 'core-market');
    const added = await addMarketplace({
      source: src,
      sourceType: 'local',
      marketplacesRegistryPath: registryPath,
      marketplacesCacheDir,
    });
    expect(added.name).toBe('core-market');

    // info 同名拒绝
    await expect(
      addMarketplace({ source: src, sourceType: 'local', marketplacesRegistryPath: registryPath, marketplacesCacheDir }),
    ).rejects.toThrow(/already exists/);

    // info 大小写碰撞拒绝
    const srcCase = makeMarketplaceSource('mkt-src-case', 'Core-Market');
    await expect(
      addMarketplace({
        source: srcCase,
        sourceType: 'local',
        marketplacesRegistryPath: registryPath,
        marketplacesCacheDir,
      }),
    ).rejects.toThrow(/conflicts/);
  });

  test('updateMarketplace：上游 catalog 改名视为漂移拒更', async () => {
    const registryPath = path.join(tmpRoot, 'marketplaces2.json');
    const src = makeMarketplaceSource('mkt-drift', 'stable-name');
    await addMarketplace({ source: src, sourceType: 'local', marketplacesRegistryPath: registryPath, marketplacesCacheDir });
    // info 上游改名
    fs.writeFileSync(
      path.join(src, 'marketplace.json'),
      JSON.stringify({ name: 'renamed-market', owner: { name: 'tester' }, plugins: [] }),
      'utf8',
    );
    await expect(
      updateMarketplace({ name: 'stable-name', marketplacesRegistryPath: registryPath, marketplacesCacheDir }),
    ).rejects.toThrow(/changed from/);
  });

  test('updateMarketplace：名称一致时刷新 catalogPath 与 updatedAt', async () => {
    const registryPath = path.join(tmpRoot, 'marketplaces3.json');
    const src = makeMarketplaceSource('mkt-ok', 'fresh-market');
    const added = await addMarketplace({
      source: src,
      sourceType: 'local',
      marketplacesRegistryPath: registryPath,
      marketplacesCacheDir,
    });
    const updated = await updateMarketplace({
      name: 'fresh-market',
      marketplacesRegistryPath: registryPath,
      marketplacesCacheDir,
    });
    expect(updated.updatedAt >= added.updatedAt).toBe(true);
    // info 缓存目录里 catalog 副本存在
    expect(fs.existsSync(path.join(marketplacesCacheDir, 'fresh-market', 'marketplace.json'))).toBe(true);
  });

  test('removeMarketplace：清注册表条目 + 删缓存目录；未注册名称报错', async () => {
    const registryPath = path.join(tmpRoot, 'marketplaces4.json');
    const src = makeMarketplaceSource('mkt-rm', 'doomed-market');
    await addMarketplace({ source: src, sourceType: 'local', marketplacesRegistryPath: registryPath, marketplacesCacheDir });
    expect(fs.existsSync(path.join(marketplacesCacheDir, 'doomed-market'))).toBe(true);
    await removeMarketplace({ name: 'doomed-market', marketplacesRegistryPath: registryPath, marketplacesCacheDir });
    const raw = JSON.parse(fs.readFileSync(registryPath, 'utf8')) as { marketplaces: unknown[] };
    expect(raw.marketplaces).toEqual([]);
    expect(fs.existsSync(path.join(marketplacesCacheDir, 'doomed-market'))).toBe(false);
    await expect(
      removeMarketplace({ name: 'doomed-market', marketplacesRegistryPath: registryPath, marketplacesCacheDir }),
    ).rejects.toThrow(/not found/);
  });

  test('addMarketplace：本地源 catalog 持久化到缓存目录', async () => {
    const registryPath = path.join(tmpRoot, 'marketplaces5.json');
    const src = makeMarketplaceSource('mkt-persist', 'persist-market');
    await addMarketplace({ source: src, sourceType: 'local', marketplacesRegistryPath: registryPath, marketplacesCacheDir });
    expect(fs.existsSync(path.join(marketplacesCacheDir, 'persist-market', 'marketplace.json'))).toBe(true);
  });

  test('并发注册两个市场经跨进程锁串行合并，不丢条目', async () => {
    const registryPath = path.join(tmpRoot, 'marketplaces-concurrent.json');
    const sourceA = makeMarketplaceSource('mkt-a', 'market-a');
    const sourceB = makeMarketplaceSource('mkt-b', 'market-b');
    await Promise.all([
      addMarketplace({ source: sourceA, sourceType: 'local', marketplacesRegistryPath: registryPath, marketplacesCacheDir }),
      addMarketplace({ source: sourceB, sourceType: 'local', marketplacesRegistryPath: registryPath, marketplacesCacheDir }),
    ]);
    const raw = JSON.parse(fs.readFileSync(registryPath, 'utf8')) as { marketplaces: Array<{ name: string }> };
    expect(raw.marketplaces.map((entry) => entry.name).sort()).toEqual(['market-a', 'market-b']);
  });
});
