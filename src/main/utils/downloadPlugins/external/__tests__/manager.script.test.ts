import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createDownloadPluginRegistry } from '../../registry';
import { createMemoryDownloadPluginStore } from '../../__tests__/helpers/memoryStore';
import { createExternalPluginManager } from '../manager';

/** 创建临时目录 */
const createTempDir = (): Promise<string> =>
  fsp.mkdtemp(path.join(os.tmpdir(), 'yuna-dplugin-script-'));

describe('external script plugin manager', () => {
  it('安装脚本插件并注册钩子与命令定义', async () => {
    const root = await createTempDir();
    const baseDir = path.join(root, 'data');
    const source = path.join(root, 'script-source');
    await fsp.mkdir(source, { recursive: true });
    await fsp.writeFile(
      path.join(source, 'plugin.json'),
      JSON.stringify({
        apiVersion: 2,
        id: 'example.script',
        name: '脚本插件',
        version: '1.0.0',
        hooks: ['beforeCreate', 'beforeFinalize'],
        permissions: ['log'],
        config: [],
        main: 'main.js',
        commands: [{ id: 'refresh', title: '刷新' }],
      }),
      'utf8',
    );
    await fsp.writeFile(
      path.join(source, 'main.js'),
      'yuna.registerHook("beforeCreate", function () { return {}; });',
      'utf8',
    );
    const registry = createDownloadPluginRegistry({
      store: createMemoryDownloadPluginStore(),
      definitions: [],
    });
    const manager = createExternalPluginManager({
      registry,
      baseDir,
      allowUnsigned: true,
    });

    const result = await manager.install(source);

    expect(result.record.sourceType).toBe('directory');
    expect(result.plugin.manifest.main).toBe('main.js');
    const definition = registry.getDefinition('example.script');
    expect(definition?.beforeFinalize).toBeDefined();
    expect(definition?.commands?.refresh).toBeDefined();
    await fsp.rm(root, { recursive: true, force: true });
  });
});
