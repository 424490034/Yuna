/**
 * @jest-environment node
 */
/**
 * pluginInventory 用例：Loader 条目只读库存投影、版本签名与运行时生命周期一致。
 */
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Context } from '@deepseek-ai/cordis';

import {
  buildPluginInventoryVersion,
  getPluginLoaderInventory,
  getPluginLoaderInventoryVersion,
  readLoaderEntryView,
  readPluginLoaderInventory,
} from '../pluginInventory';
import { disposeCordisRuntime, insertPlugin, removePlugin, startCordisRuntime } from '../cordisRuntime';
import { listActivationEntries, setActivationRecord } from '../cordisActivationRegistry';
import { listMountedBundleRows, resetMountedBundleRows } from '../services/cordisBundleMount';
import type { CordisModuleLoader } from '../cordisRuntime.types';
import { testHostServiceImporter } from '../__fixtures__/cordisTestHostServices';

/** 测试沙箱模块加载器（读取 CJS 夹具） */
const requireFromHere = createRequire(__filename);
/** 测试模块加载器 */
const testModuleLoader: CordisModuleLoader = {
  async import(specifier: string) {
    const filePath = specifier.startsWith('file://') ? fileURLToPath(specifier) : specifier;
    return requireFromHere(filePath);
  },
};

/** 临时插件目录 */
let tempDir: string;

/**
 * 写入最小插件模块并返回 file URL
 *
 * @param fileName 文件名
 * @param source 模块源码
 * @returns 模块 file URL
 */
function writePluginModule(fileName: string, source: string): string {
  const filePath = path.join(tempDir, fileName);
  fs.writeFileSync(filePath, source, 'utf8');
  return new URL(`file://${filePath.replace(/\\/g, '/')}`).href;
}

/**
 * 构造伪 Loader 条目
 *
 * @param overrides 需要覆盖的字段
 * @returns 条目对象
 */
function makeEntry(overrides: Record<string, unknown>): Record<string, unknown> {
  return {
    id: 'entry-1',
    options: { id: 'entry-1', name: 'pkg-a' },
    fiber: { state: 2 },
    ...overrides,
  };
}

/**
 * 构造带 Loader 条目的伪 Context
 *
 * @param entries Loader 条目集合
 * @returns 伪 Context
 */
function makeContext(entries: unknown[]): Context {
  return {
    loader: {
      entries: () => entries,
    },
  } as unknown as Context;
}

beforeAll(() => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cordis-inventory-test-'));
});

afterAll(async () => {
  await disposeCordisRuntime();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

beforeEach(() => {
  resetMountedBundleRows();
});

describe('readPluginLoaderInventory', () => {
  it('跳过 group 条目并按 cordis Fiber 状态映射阶段与诊断', () => {
    const entries = [
      makeEntry({ id: 'pending', options: { id: 'pending', name: 'p-pending' }, fiber: { state: 0 } }),
      makeEntry({ id: 'loading', options: { id: 'loading', name: 'p-loading' }, fiber: { state: 1 } }),
      makeEntry({ id: 'active', options: { id: 'active', name: 'p-active' }, fiber: { state: 2 } }),
      makeEntry({
        id: 'failed',
        options: { id: 'failed', name: 'p-failed' },
        fiber: { state: 3, _error: new Error('boom from fiber') },
      }),
      makeEntry({ id: 'disposed', options: { id: 'disposed', name: 'p-disposed' }, fiber: { state: 4 } }),
      makeEntry({ id: 'unloading', options: { id: 'unloading', name: 'p-unloading' }, fiber: { state: 5 } }),
      makeEntry({ id: 'no-fiber', options: { id: 'no-fiber', name: 'p-no-fiber' }, fiber: undefined }),
      makeEntry({ id: 'disabled', options: { id: 'disabled', name: 'p-disabled' }, disabled: true }),
      makeEntry({ id: 'group', options: { id: 'group', name: 'p-group', group: true } }),
      null,
    ];
    const inventory = readPluginLoaderInventory(makeContext(entries));
    expect(inventory.map((item) => item.entryId)).toEqual([
      'pending',
      'loading',
      'active',
      'failed',
      'disposed',
      'unloading',
      'no-fiber',
      'disabled',
    ]);
    expect(inventory.map((item) => item.fiberPhase)).toEqual([
      'pending',
      'loading',
      'active',
      'failed',
      null,
      'unloading',
      null,
      'active',
    ]);
    expect(inventory.find((item) => item.entryId === 'disabled')?.enabled).toBe(false);
    expect(inventory.find((item) => item.entryId === 'active')?.enabled).toBe(true);
    expect(inventory.find((item) => item.entryId === 'failed')?.diagnostic).toBe('boom from fiber');
    expect(inventory.find((item) => item.entryId === 'active')?.diagnostic).toBeUndefined();
    expect(inventory.find((item) => item.entryId === 'no-fiber')?.moduleName).toBe('p-no-fiber');
  });

  it('Loader 缺席或 entries 抛错时返回空库存；条目 id 缺失时回退选项 id 与模块名', () => {
    expect(readPluginLoaderInventory({} as Context)).toEqual([]);
    const throwing = {
      loader: {
        entries: (): Iterable<unknown> => {
          throw new Error('loader broken');
        },
      },
    } as unknown as Context;
    expect(readPluginLoaderInventory(throwing)).toEqual([]);
    const fallback = readLoaderEntryView({
      options: { id: 'opt-id', name: 'pkg-b' },
      fiber: {},
      disabled: false,
    });
    expect(fallback?.entryId).toBe('opt-id');
    expect(fallback?.hasFiber).toBe(true);
    expect(fallback?.fiberPhase).toBeNull();
    expect(readLoaderEntryView({ options: { name: '' } })).toBeNull();
    expect(readLoaderEntryView(null)).toBeNull();
  });

  it('版本签名对条目集合与状态变化敏感，对相同快照稳定', () => {
    const active = makeContext([makeEntry({ id: 'e1', options: { id: 'e1', name: 'p1' }, fiber: { state: 2 } })]);
    const same = makeContext([makeEntry({ id: 'e1', options: { id: 'e1', name: 'p1' }, fiber: { state: 2 } })]);
    const failed = makeContext([
      makeEntry({ id: 'e1', options: { id: 'e1', name: 'p1' }, fiber: { state: 3, _error: 'bad' } }),
    ]);
    const added = makeContext([
      makeEntry({ id: 'e1', options: { id: 'e1', name: 'p1' }, fiber: { state: 2 } }),
      makeEntry({ id: 'e2', options: { id: 'e2', name: 'p2' }, fiber: { state: 2 } }),
    ]);
    const vActive = buildPluginInventoryVersion(readPluginLoaderInventory(active));
    const vSame = buildPluginInventoryVersion(readPluginLoaderInventory(same));
    const vFailed = buildPluginInventoryVersion(readPluginLoaderInventory(failed));
    const vAdded = buildPluginInventoryVersion(readPluginLoaderInventory(added));
    expect(vActive).toBe(vSame);
    expect(vActive).not.toBe(vFailed);
    expect(vActive).not.toBe(vAdded);
  });
});

describe('运行时 Loader 库存与 dispose 回收', () => {
  it('未启动时库存为空；启动后反映插件插入/移除并随状态翻新版本', async () => {
    expect(getPluginLoaderInventory()).toEqual([]);
    const emptyVersion = getPluginLoaderInventoryVersion();

    await startCordisRuntime({
      filename: path.join(tempDir, 'cordis.yml'),
      baseDir: tempDir,
      moduleLoader: testModuleLoader,
      hostServiceImporter: testHostServiceImporter,
      bundleRowMount: false,
    });
    const modulePath = writePluginModule('inventory-plugin.cjs', `module.exports = {
       name: 'inventory-plugin',
       apply() {},
     };`);
    const inserted = await insertPlugin({ id: 'inventory-plugin', modulePath, config: {} });
    expect(inserted.active).toBe(true);

    const activeInventory = getPluginLoaderInventory();
    const activeEntry = activeInventory.find((item) => item.moduleName === modulePath);
    expect(activeEntry?.fiberPhase).toBe('active');
    expect(activeEntry?.enabled).toBe(true);
    const activeVersion = getPluginLoaderInventoryVersion();
    expect(activeVersion).not.toBe(emptyVersion);

    await removePlugin('inventory-plugin');
    expect(getPluginLoaderInventory().some((item) => item.moduleName === modulePath)).toBe(false);
    expect(getPluginLoaderInventoryVersion()).not.toBe(activeVersion);
  });

  it('dispose 同时清空 Loader 库存、激活记录与已挂载组合行', async () => {
    setActivationRecord(path.join(tempDir, 'activated-plugin'), {
      pluginId: 'activated-plugin',
      modulePath: 'file:///activated-plugin.js',
      config: {},
    });
    expect(listActivationEntries()).toHaveLength(1);
    expect(listMountedBundleRows()).toEqual([]);

    await disposeCordisRuntime();

    expect(getPluginLoaderInventory()).toEqual([]);
    expect(listActivationEntries()).toEqual([]);
  });
});
