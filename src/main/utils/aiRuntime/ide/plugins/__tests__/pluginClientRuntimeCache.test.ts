/**
 * @jest-environment node
 */
/**
 * pluginClientRuntimeCache 用例：声明/入口状态/bundle 行缓存命中、文件戳失效与行缓存清理。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** 已挂载 bundle 行替身（按用例控制） */
const mockMountedRows: Array<{ id: string; name: string }> = [];

jest.mock('../cordis/services/cordisBundleMount', () => ({
  listMountedBundleRows: () => mockMountedRows.map((row) => ({ ...row })),
}));

import { getBundleDirsCacheMap, getBundleEntriesCacheMap, getBundleRowsCacheMap, invalidateBundleRowCaches } from '../pluginClientRuntimeCache';
import {
  buildBundleRowClientEntries,
  buildClientEntriesResponseSignature,
  buildPluginClientEntryView,
  buildPluginClientEntryViewCached,
  listBundleRowPackageDirs,
  readPluginClientDeclaration,
} from '../pluginClientRuntime';

/** 临时目录集合 */
const tempDirs: string[] = [];

/** 创建并登记临时目录 */
function createTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

/** 写入一个带 client 声明的自有格式插件 */
function writeClientPlugin(dir: string, slots: string[] = ['slot.a']): string {
  const entryPath = path.join(dir, 'dist', 'client.js');
  fs.mkdirSync(path.dirname(entryPath), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'async.plugin.json'),
    JSON.stringify({ name: 'demo', client: { entry: 'dist/client.js', slots } }),
    'utf8',
  );
  fs.writeFileSync(entryPath, 'export const apply = () => 1;\n', 'utf8');
  return entryPath;
}

/** 写入一个仅 package.json 声明 dsh.client 的行包目录 */
function writeBundlePackage(dir: string, entryContent = 'export const row = () => 1;\n'): string {
  fs.mkdirSync(path.join(dir, 'lib'), { recursive: true });
  fs.writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({ name: 'fake-bundle-row', dsh: { client: { platform: 'web' } } }),
    'utf8',
  );
  const entryPath = path.join(dir, 'lib', 'client.js');
  fs.writeFileSync(entryPath, entryContent, 'utf8');
  return entryPath;
}

beforeEach(() => {
  mockMountedRows.length = 0;
  invalidateBundleRowCaches();
});

afterEach(() => {
  jest.restoreAllMocks();
  for (const dir of tempDirs) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  tempDirs.length = 0;
});

describe('readPluginClientDeclaration 声明缓存', () => {
  it('命中缓存不重复读取清单；清单变化后重新解析', () => {
    const dir = createTempDir('yuna-client-decl-');
    writeClientPlugin(dir, ['slot.a']);

    const readSpy = jest.spyOn(fs, 'readFileSync');
    /** 统计清单读取次数 */
    const manifestReads = (): number =>
      readSpy.mock.calls.filter(([file]) => String(file).endsWith('async.plugin.json')).length;

    const first = readPluginClientDeclaration(dir);
    expect(first?.slots).toEqual(['slot.a']);
    expect(manifestReads()).toBe(1);

    const second = readPluginClientDeclaration(dir);
    expect(second).toEqual(first);
    expect(manifestReads()).toBe(1);

    // info 文件大小变化必然改变文件戳：下一次读取重新解析并拿到新声明
    fs.writeFileSync(
      path.join(dir, 'async.plugin.json'),
      JSON.stringify({ name: 'demo', client: { entry: 'dist/client.js', slots: ['slot.a', 'slot.b'] } }),
      'utf8',
    );
    const changed = readPluginClientDeclaration(dir);
    expect(changed?.slots).toEqual(['slot.a', 'slot.b']);
    expect(manifestReads()).toBe(2);
  });

  it('缺失清单缓存 null，随后写入清单即可见（不串用旧值）', () => {
    const dir = createTempDir('yuna-client-decl-missing-');
    expect(readPluginClientDeclaration(dir)).toBeNull();
    expect(readPluginClientDeclaration(dir)).toBeNull();

    writeClientPlugin(dir, ['slot.created']);
    const created = readPluginClientDeclaration(dir);
    expect(created?.slots).toEqual(['slot.created']);
  });
});

describe('buildPluginClientEntryView 入口视图缓存', () => {
  it('同一入口命中视图缓存返回同对象；入口文件变化后 rev 翻新', () => {
    const dir = createTempDir('yuna-client-view-');
    const entryPath = writeClientPlugin(dir);

    const first = buildPluginClientEntryViewCached({
      installDir: dir,
      pluginName: 'demo',
      scope: 'user',
      baseUrl: 'http://127.0.0.1:14520/api',
      yunaWinId: 'win-1',
    });
    expect(first).not.toBeNull();
    expect(first?.entryUrl).toMatch(/rev=[0-9a-f]{12}/);
    const firstUrl = first?.entryUrl ?? '';

    const second = buildPluginClientEntryViewCached({
      installDir: dir,
      pluginName: 'demo',
      scope: 'user',
      baseUrl: 'http://127.0.0.1:14520/api',
      yunaWinId: 'win-1',
    });
    expect(second).toBe(first);

    // info 入口内容大小变化 → 文件戳变化 → 重建视图且 rev 翻新
    fs.writeFileSync(entryPath, 'export const apply = () => 123456;\n', 'utf8');
    const changed = buildPluginClientEntryViewCached({
      installDir: dir,
      pluginName: 'demo',
      scope: 'user',
      baseUrl: 'http://127.0.0.1:14520/api',
      yunaWinId: 'win-1',
    });
    expect(changed).not.toBeNull();
    expect(changed).not.toBe(first);
    expect(changed?.entryUrl).not.toBe(firstUrl);
  });

  it('入口文件缺失返回 null，补齐入口文件后返回可用视图', () => {
    const dir = createTempDir('yuna-client-view-missing-');
    fs.writeFileSync(
      path.join(dir, 'async.plugin.json'),
      JSON.stringify({ name: 'demo', client: { entry: 'dist/client.js', slots: ['slot.a'] } }),
      'utf8',
    );
    const missing = buildPluginClientEntryView({
      installDir: dir,
      pluginName: 'demo',
      scope: 'user',
      baseUrl: 'http://127.0.0.1:14520/api',
    });
    expect(missing).toBeNull();

    fs.mkdirSync(path.join(dir, 'dist'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'dist', 'client.js'), 'export const apply = () => 1;\n', 'utf8');
    const ready = buildPluginClientEntryView({
      installDir: dir,
      pluginName: 'demo',
      scope: 'user',
      baseUrl: 'http://127.0.0.1:14520/api',
    });
    expect(ready).not.toBeNull();
    expect(ready?.declaredSlots).toEqual(['slot.a']);
  });

  it('不同窗口/不同基址的视图互不串用', () => {
    const dir = createTempDir('yuna-client-view-isolation-');
    writeClientPlugin(dir);
    const viewA = buildPluginClientEntryView({
      installDir: dir,
      pluginName: 'demo',
      scope: 'user',
      baseUrl: 'http://127.0.0.1:14520/api',
      yunaWinId: 'win-a',
    });
    const viewB = buildPluginClientEntryView({
      installDir: dir,
      pluginName: 'demo',
      scope: 'user',
      baseUrl: 'http://127.0.0.1:14521/api',
      yunaWinId: 'win-b',
    });
    expect(viewA).not.toBeNull();
    expect(viewB).not.toBeNull();
    expect(viewA).not.toBe(viewB);
    expect(viewA?.entryUrl).toContain('127.0.0.1:14520');
    expect(viewB?.entryUrl).toContain('127.0.0.1:14521');
    expect(viewA?.entryUrl).toContain('yunaWinId=win-a');
    expect(viewB?.entryUrl).toContain('yunaWinId=win-b');
  });
});

describe('bundle 行包目录与行 client 入口缓存', () => {
  it('行包目录与入口命中缓存；入口文件变化后 rev 翻新', () => {
    const packageDir = createTempDir('yuna-bundle-row-');
    const entryPath = writeBundlePackage(packageDir);
    mockMountedRows.push({ id: 'row-1', name: packageDir });

    const readSpy = jest.spyOn(fs, 'readFileSync');
    /** 统计行包 package.json 读取次数 */
    const packageReads = (): number =>
      readSpy.mock.calls.filter(([file]) => String(file).endsWith('package.json')).length;

    const dirs = listBundleRowPackageDirs();
    expect(dirs).toHaveLength(1);
    expect(path.resolve(dirs[0] ?? '')).toBe(path.resolve(packageDir));
    expect(packageReads()).toBe(0);

    const entries = buildBundleRowClientEntries({ baseUrl: 'http://127.0.0.1:14520/api' });
    expect(entries).toHaveLength(1);
    expect(entries[0]?.pluginId).toBe('bundle:row-1');
    expect(entries[0]?.entryUrl).toMatch(/rev=[0-9a-f]{12}/);
    expect(packageReads()).toBe(1);
    // info 后续命中缓存，不再重复读取 package.json
    expect(listBundleRowPackageDirs()).toEqual(dirs);
    expect(buildBundleRowClientEntries({ baseUrl: 'http://127.0.0.1:14520/api' })).toEqual(entries);
    expect(packageReads()).toBe(1);

    const firstUrl = entries[0]?.entryUrl ?? '';
    fs.writeFileSync(entryPath, 'export const row = () => 123456;\n', 'utf8');
    const changed = buildBundleRowClientEntries({ baseUrl: 'http://127.0.0.1:14520/api' });
    expect(changed).toHaveLength(1);
    expect(changed[0]?.entryUrl).not.toBe(firstUrl);
  });

  it('不可解析行包跳过，其余行保留；行集合变化后缓存按新键重建', () => {
    const packageDir = createTempDir('yuna-bundle-row-ok-');
    writeBundlePackage(packageDir);
    mockMountedRows.push(
      { id: 'missing-row', name: path.join(packageDir, 'not-exists-package') },
      { id: 'row-ok', name: packageDir },
    );
    const dirs = listBundleRowPackageDirs();
    expect(dirs.map((dir) => path.resolve(dir))).toEqual([path.resolve(packageDir)]);

    const otherDir = createTempDir('yuna-bundle-row-other-');
    writeBundlePackage(otherDir);
    mockMountedRows.push({ id: 'row-other', name: otherDir });
    const updatedDirs = listBundleRowPackageDirs();
    expect(updatedDirs.map((dir) => path.resolve(dir)).sort()).toEqual(
      [path.resolve(packageDir), path.resolve(otherDir)].sort(),
    );
  });

  it('invalidateBundleRowCaches 清空行缓存，下次重新解析', () => {
    const packageDir = createTempDir('yuna-bundle-row-invalidate-');
    writeBundlePackage(packageDir);
    mockMountedRows.push({ id: 'row-1', name: packageDir });
    buildBundleRowClientEntries({ baseUrl: 'http://127.0.0.1:14520/api' });
    // info 行入口缓存已写入
    expect(getBundleEntriesCacheMap().size).toBeGreaterThan(0);

    invalidateBundleRowCaches();
    // info 行相关缓存整体清空，下次请求重新解析并回填
    expect(getBundleEntriesCacheMap().size).toBe(0);
    expect(getBundleDirsCacheMap().size).toBe(0);
    expect(getBundleRowsCacheMap().size).toBe(0);
    buildBundleRowClientEntries({ baseUrl: 'http://127.0.0.1:14520/api' });
    expect(getBundleEntriesCacheMap().size).toBeGreaterThan(0);
  });

  it('行包仅 package.json 声明 dsh.client 时合成默认入口', () => {
    const packageDir = createTempDir('yuna-bundle-row-dsh-');
    writeBundlePackage(packageDir);
    mockMountedRows.push({ id: 'row-dsh', name: packageDir });
    const entries = buildBundleRowClientEntries({ baseUrl: 'http://127.0.0.1:14520/api' });
    expect(entries[0]?.declaredSlots).toEqual([]);
    expect(entries[0]?.entryUrl).toContain('path=lib%2Fclient.js');
  });

  it('绝对入口文件路径行向上定位包目录并回填真实包名', () => {
    const packageDir = createTempDir('yuna-bundle-row-entry-');
    const entryPath = writeBundlePackage(packageDir);
    mockMountedRows.push({ id: 'row-entry', name: entryPath });
    const dirs = listBundleRowPackageDirs();
    expect(dirs.map((dir) => path.resolve(dir))).toEqual([path.resolve(packageDir)]);
    const entries = buildBundleRowClientEntries({ baseUrl: 'http://127.0.0.1:14520/api' });
    expect(entries).toHaveLength(1);
    expect(entries[0]?.packageName).toBe('fake-bundle-row');
    expect(entries[0]?.installDir).toBe(packageDir);
  });
});

describe('响应签名纳入 Loader 库存版本', () => {
  it('Loader 库存版本变化会改变响应签名；缺省与空串一致', () => {
    const baseParams = {
      baseUrl: 'http://127.0.0.1:14520/api',
      workspaceRoot: null,
      discoveryVersion: 1,
      records: [],
    };
    const baseline = buildClientEntriesResponseSignature(baseParams);
    expect(buildClientEntriesResponseSignature({ ...baseParams, loaderInventoryVersion: '' })).toBe(baseline);
    expect(buildClientEntriesResponseSignature({ ...baseParams, loaderInventoryVersion: '[]' })).not.toBe(baseline);
    expect(
      buildClientEntriesResponseSignature({ ...baseParams, loaderInventoryVersion: '[]' }),
    ).not.toBe(
      buildClientEntriesResponseSignature({ ...baseParams, loaderInventoryVersion: '[["e1"]]' }),
    );
  });
});
