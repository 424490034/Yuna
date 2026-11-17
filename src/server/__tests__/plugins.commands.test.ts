/** @jest-environment node */
import fsp from 'node:fs/promises';
import path from 'node:path';
import { createHeadlessPluginManager } from '../core/plugins/manager';
import { createMemoryPluginStore } from '../core/plugins/store';
import {
  createManifest,
  createTempDir,
  createTestKeyPair,
  signPluginDirectory,
  toTrustedKey,
  writePluginDirectory,
} from './helpers/pluginFixtures';

/** 命令测试脚本 */
const commandScript = `
  yuna.commands.register('echo', function (payload) {
    yuna.storage.set('last', payload.text);
    return {
      text: payload.text,
      stored: yuna.storage.get('last'),
      digest: yuna.crypto.digest('sha256', payload.text),
      metadata: yuna.metadata.getAll()
    };
  });
  yuna.commands.register('private', function () { return { ok: true }; });
  yuna.commands.register('bad-result', function () { return { value: 42 }; });
`;

describe('headless plugin commands', () => {
  let root = '';
  const pair = createTestKeyPair();

  beforeEach(async () => {
    root = await createTempDir('plugin-commands');
  });

  afterEach(async () => {
    await fsp.rm(root, { recursive: true, force: true });
  });

  const createManager = (
    options: {
      maxCalls?: number;
      maxDepth?: number;
    } = {},
  ) =>
    createHeadlessPluginManager({
      baseDir: path.join(root, 'plugins'),
      store: createMemoryPluginStore(),
      trustedKeys: [toTrustedKey(pair)],
      now: () => 1_700_000_000_000,
      timeoutMs: 500,
      maxCommandDepth: options.maxDepth ?? 4,
      commandRateLimit: {
        maxCalls: options.maxCalls ?? 30,
        windowMs: 10_000,
      },
    });

  const install = async (manager: ReturnType<typeof createManager>) => {
    const manifest = createManifest({
      id: 'plugin.cmd',
      name: 'cmd',
      permissions: ['storage', 'crypto', 'metadata'],
      hooks: ['beforeCreate'],
      commands: [
        {
          id: 'echo',
          title: '回显',
          public: true,
          params: {
            type: 'object',
            properties: {
              text: { type: 'string', minLength: 1, maxLength: 32 },
            },
            required: ['text'],
            additionalProperties: false,
          },
          result: {
            type: 'object',
            properties: {
              text: { type: 'string' },
              stored: { type: 'string' },
              digest: { type: 'string' },
              metadata: {
                type: 'object',
                additionalProperties: true,
              },
            },
            required: ['text', 'stored', 'digest', 'metadata'],
            additionalProperties: false,
          },
        },
        {
          id: 'private',
          title: '内部命令',
          public: false,
        },
        {
          id: 'bad-result',
          title: '错误结果',
          public: true,
          result: { type: 'string' },
        },
      ],
    });
    const directory = await writePluginDirectory(
      path.join(root, 'plugin.cmd'),
      manifest,
      commandScript,
    );
    await signPluginDirectory(
      directory,
      { id: String(manifest.id), version: String(manifest.version) },
      pair,
    );
    await manager.install(directory);
  };

  it('按命名空间执行命令并校验参数、结果与审计日志', async () => {
    const manager = createManager();
    await install(manager);
    const result = await manager.executeCommand('plugin.cmd.echo', {
      text: 'hello',
    });
    expect(result.pluginId).toBe('plugin.cmd');
    expect(result.commandId).toBe('echo');
    expect(result.value).toMatchObject({
      text: 'hello',
      stored: 'hello',
      metadata: {},
    });
    expect(
      (result.value as { digest: string }).digest,
    ).toBe(
      '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824',
    );
    expect(
      manager
        .get('plugin.cmd')
        ?.logs.some((log) => log.message.includes('[audit] command=plugin.cmd.echo')),
    ).toBe(true);
    manager.dispose();
  });

  it('public 默认关闭且路由调用受限制', async () => {
    const manager = createManager();
    await install(manager);
    await expect(
      manager.executeCommand('plugin.cmd.private', {}, { caller: 'route' }),
    ).rejects.toMatchObject({ code: 'PLUGIN_COMMAND_NOT_PUBLIC' });
    await expect(
      manager.executeCommand('plugin.cmd.private', {}, { caller: 'internal' }),
    ).resolves.toMatchObject({ commandId: 'private' });
    manager.dispose();
  });

  it('拒绝非法参数与非法结果', async () => {
    const manager = createManager();
    await install(manager);
    await expect(
      manager.executeCommand('plugin.cmd.echo', { text: 1 }),
    ).rejects.toMatchObject({ code: 'PLUGIN_COMMAND_INVALID_ARGUMENTS' });
    await expect(
      manager.executeCommand('plugin.cmd.bad-result', {}),
    ).rejects.toMatchObject({ code: 'PLUGIN_COMMAND_INVALID_RESULT' });
    manager.dispose();
  });

  it('执行深度与限流生效', async () => {
    const manager = createManager({ maxCalls: 1, maxDepth: 1 });
    await install(manager);
    await expect(
      manager.executeCommand('plugin.cmd.private', {}, { depth: 2 }),
    ).rejects.toMatchObject({ code: 'PLUGIN_COMMAND_DEPTH_EXCEEDED' });
    await manager.executeCommand('plugin.cmd.echo', { text: 'once' });
    await expect(
      manager.executeCommand('plugin.cmd.echo', { text: 'twice' }),
    ).rejects.toMatchObject({ code: 'PLUGIN_COMMAND_RATE_LIMITED' });
    manager.dispose();
  });

  it('停用插件后拒绝命令并处理未知命名空间', async () => {
    const manager = createManager();
    await install(manager);
    manager.setEnabled('plugin.cmd', false);
    await expect(
      manager.executeCommand('plugin.cmd.private', {}),
    ).rejects.toMatchObject({ code: 'PLUGIN_DISABLED' });
    await expect(
      manager.executeCommand('unknown.plugin.run', {}),
    ).rejects.toMatchObject({ code: 'PLUGIN_COMMAND_NOT_FOUND' });
    manager.dispose();
  });
});
