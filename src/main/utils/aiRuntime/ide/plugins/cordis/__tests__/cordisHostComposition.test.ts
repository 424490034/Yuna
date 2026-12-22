/**
 * @jest-environment node
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Context } from '@deepseek-ai/cordis';
import type { PatchOptions } from '@deepseek-ai/cordis-plugin-include';

import {
  composeHostCompositionPatches,
  getPluginPatchLayer,
  isHostCompositionActive,
  mountHostRows,
  recomposeHostRows,
  removePluginPatchLayer,
  resetHostCompositionState,
  setHostCompositionAppBootForTest,
  setPluginPatchLayer,
  updatePluginPatchLayerConfig,
  type HostCompositionAppBoot,
} from '../cordisHostComposition';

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

/** 造一个 root Include 替身 */
function makeAppBoot(): MockAppBoot {
  return {
    mountRootInclude: jest.fn(async () => ({ id: 'include' })),
    recomposeProfile: jest.fn(async () => ({ warnings: [] })),
    loadOverlayPatches: jest.fn(() => []),
    composeEntries: jest.fn(() => []),
  };
}

describe('cordisHostComposition', () => {
  let tempDir: string;
  let configPath: string;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yuna-host-composition-'));
    configPath = path.join(tempDir, 'cordis.runtime.yml');
    resetHostCompositionState();
  });

  afterEach(() => {
    resetHostCompositionState();
    setHostCompositionAppBootForTest(null);
    fs.rmSync(tempDir, { recursive: true, force: true });
  });

  it('官方模块可用时用 root Include 挂载宿主行并创建空配置文件', async () => {
    const appBoot = makeAppBoot();
    setHostCompositionAppBootForTest(appBoot as unknown as HostCompositionAppBoot);
    const ctx = { loader: { remove: jest.fn() } } as unknown as Context;
    const result = await mountHostRows(ctx, [{ id: 'host-row', name: 'host-module' }], configPath);

    expect(result).toEqual({ mode: 'include', created: 1, failed: 0 });
    expect(isHostCompositionActive()).toBe(true);
    expect(fs.readFileSync(configPath, 'utf8')).toBe('[]\n');
    expect(appBoot.mountRootInclude).toHaveBeenCalledTimes(1);
    const patches = appBoot.mountRootInclude.mock.calls[0]?.[2] as PatchOptions[];
    expect(patches).toEqual([{ insert: [{ id: 'host-row', name: 'host-module' }] }]);
  });

  it('官方模块不可用时回落 legacy 且不抛错', async () => {
    setHostCompositionAppBootForTest(null);
    const ctx = { loader: { remove: jest.fn() } } as unknown as Context;
    const result = await mountHostRows(ctx, [{ id: 'host-row' }], configPath);
    expect(result).toEqual({ mode: 'legacy', created: 0, failed: 0 });
    expect(isHostCompositionActive()).toBe(false);
  });

  it('插件 patch 层按登记顺序追加并支持配置 override 更新', async () => {
    const appBoot = makeAppBoot();
    setHostCompositionAppBootForTest(appBoot as unknown as HostCompositionAppBoot);
    const ctx = {} as Context;
    await mountHostRows(ctx, [{ id: 'host-row' }], configPath);
    setPluginPatchLayer('/tmp/plugin-a', {
      mainRowId: 'plugin-a',
      patches: [{ insert: [{ id: 'plugin-a', name: 'plugin-a' }] }],
    });
    setPluginPatchLayer('/tmp/plugin-b', {
      mainRowId: 'plugin-b',
      patches: [{ insert: [{ id: 'plugin-b', name: 'plugin-b' }] }],
    });

    expect(composeHostCompositionPatches()).toEqual([
      { insert: [{ id: 'host-row' }] },
      { insert: [{ id: 'plugin-a', name: 'plugin-a' }] },
      { insert: [{ id: 'plugin-b', name: 'plugin-b' }] },
    ]);
    expect(updatePluginPatchLayerConfig('/tmp/plugin-a', { enabled: true })).toBe(true);
    expect(getPluginPatchLayer('/tmp/plugin-a')?.patches.at(-1)).toEqual({
      id: 'plugin-a',
      config: { enabled: true },
    });
    expect(removePluginPatchLayer('/tmp/plugin-a')).toBe(true);
    expect(composeHostCompositionPatches()).toHaveLength(2);
  });

  it('recompose 把完整 patch 与 requiredIds 交给官方实现', async () => {
    const appBoot = makeAppBoot();
    setHostCompositionAppBootForTest(appBoot as unknown as HostCompositionAppBoot);
    const ctx = {} as Context;
    await mountHostRows(ctx, [{ id: 'host-row' }], configPath);
    setPluginPatchLayer('/tmp/plugin-a', {
      mainRowId: 'plugin-a',
      patches: [{ insert: [{ id: 'plugin-a', name: 'plugin-a' }] }],
    });

    await recomposeHostRows(ctx, { requiredIds: ['plugin-a'] });
    expect(appBoot.recomposeProfile).toHaveBeenCalledWith(
      ctx,
      [{ insert: [{ id: 'host-row' }] }, { insert: [{ id: 'plugin-a', name: 'plugin-a' }] }],
      'yuna',
      { requiredIds: ['plugin-a'] },
    );
  });

  it('reset 清空宿主层与插件层', async () => {
    const appBoot = makeAppBoot();
    setHostCompositionAppBootForTest(appBoot as unknown as HostCompositionAppBoot);
    await mountHostRows({} as Context, [{ id: 'host-row' }], configPath);
    setPluginPatchLayer('/tmp/plugin-a', { mainRowId: 'plugin-a', patches: [] });
    resetHostCompositionState();
    expect(isHostCompositionActive()).toBe(false);
    expect(composeHostCompositionPatches()).toEqual([]);
    expect(getPluginPatchLayer('/tmp/plugin-a')).toBeUndefined();
  });
});
