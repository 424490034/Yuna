/**
 * @jest-environment node
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PatchOptions } from '@deepseek-ai/cordis-plugin-include';

import {
  activateComposedPlugin,
  deactivateComposedPlugin,
  loadPluginPatchLayer,
  reloadComposedPluginLayer,
  updateComposedPluginConfig,
} from '../cordisPluginComposition';
import {
  getPluginPatchLayer,
  mountHostRows,
  resetHostCompositionState,
  setHostCompositionAppBootForTest,
  type HostCompositionAppBoot,
} from '../cordisHostComposition';
import { clearActivationRecords, getActivationRecord } from '../cordisActivationRegistry';
import * as runtimeModule from '../cordisRuntime';
import * as configStoreModule from '../pluginConfigStore';

jest.mock('../cordisRuntime', () => ({
  getRootCtx: jest.fn(),
  readPluginExports: jest.fn(),
}));
jest.mock('../pluginConfigStore', () => ({
  readPluginConfig: jest.fn(() => ({})),
  registerPluginConfigSchema: jest.fn(),
}));

/** 运行时替身 */
const mockRuntime = runtimeModule as unknown as {
  getRootCtx: jest.Mock;
  readPluginExports: jest.Mock;
};

/** 插件配置替身 */
const mockConfigStore = configStoreModule as unknown as {
  readPluginConfig: jest.Mock;
  registerPluginConfigSchema: jest.Mock;
};

/** 造一个插件目录与主入口 */
function makePlugin(options: { patch?: string | string[]; savedConfig?: Record<string, unknown> } = {}): {
  dir: string;
  entry: string;
} {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-plugin-composition-'));
  const entry = path.join(dir, 'lib', 'index.js');
  fs.mkdirSync(path.dirname(entry), { recursive: true });
  fs.writeFileSync(entry, 'export default {};\n', 'utf8');
  const pkg: Record<string, unknown> = {
    name: 'demo-bundle',
    version: '1.0.0',
    main: 'lib/index.js',
    peerDependencies: { '@deepseek-ai/cordis': '*' },
  };
  if (options.patch !== undefined) {
    pkg.dsh = { bundle: { patch: options.patch } };
  }
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify(pkg), 'utf8');
  if (options.patch !== undefined) {
    const files = Array.isArray(options.patch) ? options.patch : [options.patch];
    for (const file of files) {
      const absolute = path.join(dir, path.basename(file));
      fs.mkdirSync(path.dirname(absolute), { recursive: true });
      fs.writeFileSync(
        absolute,
        ['- insert:', '    - id: demo-main', "      name: './lib/index.js'", '      config:', '        a: 1'].join('\n'),
        'utf8',
      );
    }
  }
  mockConfigStore.readPluginConfig.mockReturnValue(options.savedConfig ?? {});
  return { dir, entry };
}

/** 官方组合模块 mock 形态 */
interface MockAppBoot {
  /** root Include 挂载替身 */
  mountRootInclude: jest.Mock;
  /** profile 重组合替身 */
  recomposeProfile: jest.Mock;
  /** patch 解析替身 */
  loadOverlayPatches: jest.Mock;
  /** patch 组合替身 */
  composeEntries: jest.Mock;
}

/** 造官方组合模块替身 */
function makeAppBoot(): MockAppBoot {
  return {
    mountRootInclude: jest.fn(async () => ({ id: 'include' })),
    recomposeProfile: jest.fn(async () => ({ warnings: [] })),
    loadOverlayPatches: jest.fn((_bin: string, file: string): PatchOptions[] => {
      void file;
      return [{ insert: [{ id: 'demo-main', name: './lib/index.js', config: { a: 1 } }] }];
    }),
    composeEntries: jest.fn((layers: readonly PatchOptions[][]): unknown[] => {
      const rows: Array<{ id?: string; name?: string; config?: unknown }> = [];
      for (const layer of layers.flat()) {
        if (layer.insert) {
          rows.push(...(layer.insert as Array<{ id?: string; name?: string; config?: unknown }>));
        }
        if (layer.id) {
          const row = rows.find((item) => item.id === layer.id);
          if (row) {
            row.config = layer.config;
          }
        }
      }
      return rows;
    }),
  };
}

describe('cordisPluginComposition', () => {
  let tempDirs: string[];

  beforeEach(() => {
    tempDirs = [];
    clearActivationRecords();
    resetHostCompositionState();
    mockRuntime.getRootCtx.mockReset();
    mockRuntime.readPluginExports.mockReset().mockReturnValue(undefined);
    mockConfigStore.readPluginConfig.mockReset().mockReturnValue({});
    mockConfigStore.registerPluginConfigSchema.mockReset();
  });

  afterEach(() => {
    clearActivationRecords();
    resetHostCompositionState();
    setHostCompositionAppBootForTest(null);
    for (const dir of tempDirs) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('解析插件 patch 层并合并主入口默认配置与保存配置', async () => {
    const plugin = makePlugin({ patch: './cordis.patch.yml', savedConfig: { b: 2 } });
    tempDirs.push(plugin.dir);
    setHostCompositionAppBootForTest(makeAppBoot() as unknown as HostCompositionAppBoot);

    const layer = await loadPluginPatchLayer({ installDir: plugin.dir, entryModulePath: plugin.entry });
    expect(layer?.mainRowId).toBe('demo-main');
    expect(layer?.config).toEqual({ a: 1, b: 2 });
    expect(layer?.patches.at(-1)).toEqual({ id: 'demo-main', config: { a: 1, b: 2 } });
  });

  it('无 bundle patch 时合成主入口行并派生稳定行 id', async () => {
    const plugin = makePlugin({ savedConfig: { a: 1 } });
    tempDirs.push(plugin.dir);
    setHostCompositionAppBootForTest(makeAppBoot() as unknown as HostCompositionAppBoot);

    const layer = await loadPluginPatchLayer({ installDir: plugin.dir, entryModulePath: plugin.entry });
    expect(layer?.mainRowId).toBe('demo-bundle');
    expect(layer?.patches[0]?.insert?.[0]).toMatchObject({
      id: 'demo-bundle',
      name: new URL(`file://${plugin.entry.replace(/\\/g, '/')}`).href,
    });
  });

  it('激活时登记 patch 层、recompose 并写真实主入口行 id', async () => {
    const plugin = makePlugin({ patch: './cordis.patch.yml' });
    tempDirs.push(plugin.dir);
    const appBoot = makeAppBoot();
    setHostCompositionAppBootForTest(appBoot as unknown as HostCompositionAppBoot);
    const entryUpdate = jest.fn(async () => undefined);
    const ctx = {
      loader: {
        entries: jest.fn(() => [{ options: { id: 'demo-main' }, fiber: { state: 2 }, update: entryUpdate }]),
        await: jest.fn(async () => undefined),
      },
    };
    mockRuntime.getRootCtx.mockReturnValue(ctx);
    mockRuntime.readPluginExports.mockReturnValue({ Config: { marker: true } });
    await mountHostRows(ctx as never, [{ id: 'host' }], path.join(plugin.dir, 'cordis.runtime.yml'));

    const result = await activateComposedPlugin({ installDir: plugin.dir, entryModulePath: plugin.entry });
    expect(result).toEqual({ ok: true, active: true });
    expect(appBoot.recomposeProfile).toHaveBeenLastCalledWith(
      ctx,
      expect.any(Array),
      'yuna',
      { requiredIds: ['demo-main'] },
    );
    expect(getPluginPatchLayer(plugin.dir)?.mainRowId).toBe('demo-main');
    expect(getActivationRecord(plugin.dir)?.pluginId).toBe('demo-main');
    expect(mockConfigStore.registerPluginConfigSchema).toHaveBeenCalledWith(plugin.dir, { marker: true });
  });

  it('配置更新同步 patch 层并走 Loader 行更新', async () => {
    const plugin = makePlugin({ patch: './cordis.patch.yml' });
    tempDirs.push(plugin.dir);
    setHostCompositionAppBootForTest(makeAppBoot() as unknown as HostCompositionAppBoot);
    const entryUpdate = jest.fn(async () => undefined);
    const ctx = {
      loader: {
        entries: jest.fn(() => [{ options: { id: 'demo-main' }, fiber: { state: 2 }, update: entryUpdate }]),
        await: jest.fn(async () => undefined),
      },
    };
    mockRuntime.getRootCtx.mockReturnValue(ctx);
    await mountHostRows(ctx as never, [{ id: 'host' }], path.join(plugin.dir, 'cordis.runtime.yml'));
    await activateComposedPlugin({ installDir: plugin.dir, entryModulePath: plugin.entry });

    await expect(updateComposedPluginConfig(plugin.dir, { a: 9 })).resolves.toBe(true);
    expect(getPluginPatchLayer(plugin.dir)?.patches.at(-1)).toEqual({ id: 'demo-main', config: { a: 9 } });
    expect(entryUpdate).toHaveBeenCalledWith({ config: { a: 9 } });
  });

  it('主入口 fiber 未激活时移除 patch 层并返回原因', async () => {
    const plugin = makePlugin({ patch: './cordis.patch.yml' });
    tempDirs.push(plugin.dir);
    const appBoot = makeAppBoot();
    setHostCompositionAppBootForTest(appBoot as unknown as HostCompositionAppBoot);
    const ctx = {
      loader: {
        entries: jest.fn(() => [{ options: { id: 'demo-main' }, fiber: { state: 0 } }]),
        await: jest.fn(async () => undefined),
      },
    };
    mockRuntime.getRootCtx.mockReturnValue(ctx);
    await mountHostRows(ctx as never, [{ id: 'host' }], path.join(plugin.dir, 'cordis.runtime.yml'));

    const result = await activateComposedPlugin({ installDir: plugin.dir, entryModulePath: plugin.entry });
    expect(result).toEqual({ ok: true, active: false, reason: 'fiber state=0 (not active)' });
    expect(getPluginPatchLayer(plugin.dir)).toBeUndefined();
    expect(appBoot.recomposeProfile).toHaveBeenCalledTimes(2);
  });

  it('停用移除 patch 层并 recompose', async () => {
    const plugin = makePlugin({ patch: './cordis.patch.yml' });
    tempDirs.push(plugin.dir);
    const appBoot = makeAppBoot();
    setHostCompositionAppBootForTest(appBoot as unknown as HostCompositionAppBoot);
    const ctx = {
      loader: {
        entries: jest.fn(() => [{ options: { id: 'demo-main' }, fiber: { state: 2 }, update: jest.fn(async () => undefined) }]),
        await: jest.fn(async () => undefined),
      },
    };
    mockRuntime.getRootCtx.mockReturnValue(ctx);
    await mountHostRows(ctx as never, [{ id: 'host' }], path.join(plugin.dir, 'cordis.runtime.yml'));
    await activateComposedPlugin({ installDir: plugin.dir, entryModulePath: plugin.entry });

    await expect(deactivateComposedPlugin(plugin.dir)).resolves.toBe(true);
    expect(getPluginPatchLayer(plugin.dir)).toBeUndefined();
    expect(appBoot.recomposeProfile).toHaveBeenCalledTimes(2);
  });

  it('patch 层重组合失败时恢复旧层并保留可用配置', async () => {
    const plugin = makePlugin({ patch: './cordis.patch.yml' });
    tempDirs.push(plugin.dir);
    const appBoot = makeAppBoot();
    setHostCompositionAppBootForTest(appBoot as unknown as HostCompositionAppBoot);
    const ctx = {
      loader: {
        entries: jest.fn(() => [{ options: { id: 'demo-main' }, fiber: { state: 2 } }]),
        await: jest.fn(async () => undefined),
      },
    };
    mockRuntime.getRootCtx.mockReturnValue(ctx);
    await mountHostRows(ctx as never, [{ id: 'host' }], path.join(plugin.dir, 'cordis.runtime.yml'));
    await activateComposedPlugin({ installDir: plugin.dir, entryModulePath: plugin.entry });
    expect(getPluginPatchLayer(plugin.dir)?.patches.at(-1)).toEqual({
      id: 'demo-main',
      config: { a: 1 },
    });

    appBoot.loadOverlayPatches.mockReturnValue([
      { insert: [{ id: 'demo-main', name: './lib/index.js', config: { a: 2 } }] },
    ]);
    appBoot.recomposeProfile.mockRejectedValueOnce(new Error('compose-failed'));
    await expect(reloadComposedPluginLayer(plugin.dir)).resolves.toBe(false);
    expect(getPluginPatchLayer(plugin.dir)?.patches.at(-1)).toEqual({
      id: 'demo-main',
      config: { a: 1 },
    });
  });
});
