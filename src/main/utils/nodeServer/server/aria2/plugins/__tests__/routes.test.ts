import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { disposeDownloadPluginRegistry } from '../../../../../downloadPlugins/registryAccess';
import getDownloadPluginDiagnostics from '../diagnostics';
import installDownloadPlugin from '../install';
import listDownloadPlugins from '../list';
import uninstallDownloadPlugin from '../uninstall';

/** 临时根目录 */
let tempRoot = '';

/** 写入插件目录 */
const writePlugin = async (): Promise<string> => {
  const directory = path.join(tempRoot, 'source');
  await fsp.mkdir(directory, { recursive: true });
  await fsp.writeFile(
    path.join(directory, 'plugin.json'),
    JSON.stringify({
      apiVersion: 2,
      id: 'example.route',
      name: '路由插件',
      version: '1.0.0',
      hooks: ['beforeCreate'],
      permissions: ['log'],
      config: [],
      rules: [
        {
          id: 'mirror',
          type: 'filenameTemplate',
          template: '{name}.{ext}',
        },
      ],
    }),
    'utf8',
  );
  return directory;
};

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
    const sourcePath = await writePlugin();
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
    expect(installed.plugin.manifest.id).toBe('example.route');

    const diagnostics = await getDownloadPluginDiagnostics();
    const item = diagnostics.plugins.find(
      (plugin) => plugin.id === 'example.route',
    );
    expect(item?.sourceType).toBe('directory');
    expect(item?.digest).toMatch(/^[a-f0-9]{64}$/);

    const list = await listDownloadPlugins();
    expect(
      list.plugins.some((plugin) => plugin.manifest.id === 'example.route'),
    ).toBe(true);

    await uninstallDownloadPlugin({
      requestBody: { body: { id: 'example.route' } },
    } as never);
    const after = await listDownloadPlugins();
    expect(
      after.plugins.some((plugin) => plugin.manifest.id === 'example.route'),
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
