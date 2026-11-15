/**
 * @jest-environment node
 */
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createDownloadPluginRegistry } from '../../registry';
import { createMemoryDownloadPluginStore } from '../../__tests__/helpers/memoryStore';
import type { DownloadPluginManifest } from '../../types';
import { updatePluginPermissions } from '../../permissionsStore';
import { createExternalPluginManager } from '../manager';
import { PluginConsentRequiredError } from '../lifecycle';

/** 创建临时目录 */
const createTempDir = (): Promise<string> =>
  fsp.mkdtemp(path.join(os.tmpdir(), 'yuna-plugin-consent-'));

/** 写入插件目录 */
const writePlugin = async ({
  root,
  version,
  permissions,
  optionalPermissions,
  hooks,
  commands,
}: {
  root: string;
  version: string;
  permissions: string[];
  optionalPermissions: string[];
  hooks: string[];
  commands: string[];
}): Promise<string> => {
  const directory = path.join(root, `plugin-${version}`);
  await fsp.mkdir(directory, { recursive: true });
  await fsp.writeFile(path.join(directory, 'main.js'), '// plugin', 'utf8');
  await fsp.writeFile(
    path.join(directory, 'plugin.json'),
    JSON.stringify({
      apiVersion: 2,
      id: 'example.consent',
      name: '权限升级示例',
      version,
      description: '权限变更示例',
      author: 'test',
      hooks,
      permissions,
      optionalPermissions,
      config: [],
      main: 'main.js',
      commands: commands.map((id) => ({ id, title: id })),
    }),
    'utf8',
  );
  return directory;
};

/** 创建注册表 */
const createRegistry = () =>
  createDownloadPluginRegistry({
    store: createMemoryDownloadPluginStore(),
    definitions: [],
  });

/** 构造用于授权测试的清单 */
const createManifest = (): DownloadPluginManifest => ({
  id: 'example.consent',
  name: '权限升级示例',
  version: '1.0.0',
  description: '',
  author: 'test',
  builtin: false,
  enabled: true,
  hooks: ['beforeCreate'],
  permissions: ['log'],
  optionalPermissions: ['notify'],
  config: [],
});

describe('外部插件权限二次确认', () => {
  let root = '';
  let baseDir = '';

  beforeEach(async () => {
    root = await createTempDir();
    baseDir = path.join(root, 'data');
  });

  afterEach(async () => {
    await fsp.rm(root, { recursive: true, force: true });
  });

  it('更新时列出新增权限并保留用户拒绝记录', async () => {
    const manager = createExternalPluginManager({
      registry: createRegistry(),
      baseDir,
      allowUnsigned: true,
    });
    const first = await writePlugin({
      root,
      version: '1.0.0',
      permissions: ['log'],
      optionalPermissions: ['notify'],
      hooks: ['beforeCreate'],
      commands: ['refresh'],
    });
    await manager.install(first);
    updatePluginPermissions(createManifest(), { notify: 'denied' }, { baseDir });

    const second = await writePlugin({
      root,
      version: '1.1.0',
      permissions: ['log', 'http'],
      optionalPermissions: ['notify', 'storage'],
      hooks: ['beforeCreate', 'afterComplete'],
      commands: ['refresh', 'cleanup'],
    });
    const preview = await manager.inspectUpdate('example.consent', second);
    expect(preview.diff.permissionsAdded).toEqual(['http']);
    expect(preview.diff.optionalPermissionsAdded).toEqual(['storage']);
    expect(preview.diff.commandsAdded).toEqual(['cleanup']);
    expect(preview.diff.hooksAdded).toEqual(['afterComplete']);
    expect(preview.requiresConfirmation).toBe(true);
    expect(preview.grants).toEqual({
      notify: 'denied',
      storage: 'denied',
    });

    await expect(
      manager.update('example.consent', second, { requireConsent: true }),
    ).rejects.toBeInstanceOf(PluginConsentRequiredError);

    const updated = await manager.update('example.consent', second, {
      requireConsent: true,
      confirm: true,
      grants: { storage: 'granted' },
    });
    expect(updated.record.grants).toEqual({
      notify: 'denied',
      storage: 'granted',
    });
    expect(updated.record.consentSnapshot?.permissions).toEqual([
      'http',
      'log',
    ]);
  });

  it('首次安装默认拒绝可选权限', async () => {
    const manager = createExternalPluginManager({
      registry: createRegistry(),
      baseDir,
      allowUnsigned: true,
    });
    const source = await writePlugin({
      root,
      version: '1.0.0',
      permissions: ['log'],
      optionalPermissions: ['notify', 'http'],
      hooks: ['beforeCreate'],
      commands: [],
    });
    const preview = await manager.inspectInstall(source);
    expect(preview.requiresConfirmation).toBe(true);
    const installed = await manager.install(source, {
      requireConsent: true,
      confirm: true,
    });
    expect(installed.record.grants).toEqual({
      notify: 'denied',
      http: 'denied',
    });
  });
});
