import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { disposeDownloadPluginRegistry } from '../../../../../downloadPlugins/registryAccess';
import listDownloadPlugins from '../list';
import updateDownloadPluginOrder from '../order';

/** 临时根目录 */
let tempRoot = '';

describe('download plugin order route', () => {
  beforeAll(async () => {
    tempRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'yuna-dorder-'));
    process.env.YUNA_DOWNLOAD_PLUGIN_HOME = path.join(tempRoot, 'data');
    disposeDownloadPluginRegistry();
  });

  afterAll(async () => {
    disposeDownloadPluginRegistry();
    delete process.env.YUNA_DOWNLOAD_PLUGIN_HOME;
    await fsp.rm(tempRoot, { recursive: true, force: true });
  });

  it('保存并重置插件顺序', async () => {
    const before = await listDownloadPlugins();
    const reversed = [...before.plugins]
      .map((plugin) => plugin.manifest.id)
      .reverse();
    const updated = await updateDownloadPluginOrder({
      requestBody: { body: { action: 'set', order: reversed } },
    } as never);
    expect(updated.settings.order).toEqual(reversed);
    expect(updated.settings.customized).toBe(true);

    const after = await listDownloadPlugins();
    expect(after.plugins.map((plugin) => plugin.manifest.id)).toEqual(reversed);
    expect(after.order.order).toEqual(reversed);

    const reset = await updateDownloadPluginOrder({
      requestBody: { body: { action: 'reset' } },
    } as never);
    expect(reset.settings.customized).toBe(false);
    const restored = await listDownloadPlugins();
    expect(restored.plugins.map((plugin) => plugin.manifest.id)).toEqual(
      before.plugins.map((plugin) => plugin.manifest.id),
    );
  });

  it('保存按钩子的排序覆盖', async () => {
    const before = await listDownloadPlugins();
    const hookIds = before.plugins
      .filter((plugin) => plugin.manifest.hooks.includes('beforeCreate'))
      .map((plugin) => plugin.manifest.id)
      .reverse();
    const updated = await updateDownloadPluginOrder({
      requestBody: {
        body: {
          action: 'set-hook',
          hook: 'beforeCreate',
          hookOrder: hookIds,
        },
      },
    } as never);
    expect(updated.settings.hookRanks.beforeCreate).toEqual(hookIds);
  });

  it('拒绝非法排序请求', async () => {
    await expect(
      updateDownloadPluginOrder({
        requestBody: { body: { action: 'set', order: 'bad' } },
      } as never),
    ).rejects.toThrow('插件顺序必须为字符串数组');
    await expect(
      updateDownloadPluginOrder({
        requestBody: {
          body: { action: 'set-hook', hook: 'unknown', hookOrder: [] },
        },
      } as never),
    ).rejects.toThrow('插件钩子不合法');
    await expect(
      updateDownloadPluginOrder({
        requestBody: { body: { action: 'unknown' } },
      } as never),
    ).rejects.toThrow('不支持的插件排序操作');
  });
});
