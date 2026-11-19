import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { resolveOfficialPluginRoot } from '../../../../../downloadPlugins/marketplace';
import { disposeDownloadPluginRegistry } from '../../../../../downloadPlugins/registryAccess';
import getDownloadPluginDiagnostics from '../diagnostics';
import installDownloadPlugin from '../install';
import listDownloadPlugins from '../list';
import uninstallDownloadPlugin from '../uninstall';

/** 临时根目录 */
let tempRoot = '';

/** 官方签名插件包（安装链路要求 Ed25519 签名，使用随仓库发布的示例包） */
const officialPackagePath = (): string =>
  path.join(resolveOfficialPluginRoot(), 'github-date-tag');

describe('download plugin package routes', () => {
  beforeAll(async () => {
    tempRoot = await fsp.mkdtemp(path.join(os.tmpdir(), 'yuna-droute-'));
    process.env.YUNA_DOWNLOAD_PLUGIN_HOME = path.join(tempRoot, 'data');
    process.env.YUNA_DOWNLOAD_PLUGIN_ALLOW_UNSIGNED = '1';
  });

  afterAll(async () => {
    disposeDownloadPluginRegistry();
    delete process.env.YUNA_DOWNLOAD_PLUGIN_HOME;
    delete process.env.YUNA_DOWNLOAD_PLUGIN_ALLOW_UNSIGNED;
    await fsp.rm(tempRoot, { recursive: true, force: true });
  });

  it('安装后诊断可见，卸载后恢复内置列表', async () => {
    const sourcePath = officialPackagePath();
    const pending = await installDownloadPlugin({
      requestBody: { body: { sourcePath } },
    } as never);
    expect(pending.status).toBe('consent-required');
    const installed = await installDownloadPlugin({
      requestBody: { body: { sourcePath, confirm: true } },
    } as never);
    expect(installed.status).toBe('installed');
    if (installed.status !== 'installed') {
      throw new Error('安装未完成');
    }
    expect(installed.plugin.manifest.id).toBe('yuna.github-date-tag');

    const diagnostics = await getDownloadPluginDiagnostics();
    const item = diagnostics.plugins.find(
      (plugin) => plugin.id === 'yuna.github-date-tag',
    );
    expect(item?.sourceType).toBe('directory');
    expect(item?.digest).toMatch(/^[a-f0-9]{64}$/);

    const list = await listDownloadPlugins();
    expect(
      list.plugins.some(
        (plugin) => plugin.manifest.id === 'yuna.github-date-tag',
      ),
    ).toBe(true);

    await uninstallDownloadPlugin({
      requestBody: { body: { id: 'yuna.github-date-tag' } },
    } as never);
    const after = await listDownloadPlugins();
    expect(
      after.plugins.some(
        (plugin) => plugin.manifest.id === 'yuna.github-date-tag',
      ),
    ).toBe(false);
    expect(after.plugins.length).toBeGreaterThanOrEqual(3);
  });

  it('拒绝不存在的来源路径', async () => {
    await expect(
      installDownloadPlugin({
        requestBody: {
          body: { sourcePath: path.join(tempRoot, 'missing') },
        },
      } as never),
    ).rejects.toThrow('来源不存在');
  });
});
