/** @jest-environment node */
import fsp from 'node:fs/promises';
import path from 'node:path';
import { createHeadlessPluginManager } from '../core/plugins/manager';
import { createMemoryPluginStore } from '../core/plugins/store';
import type { DownloadPluginNotifyEvent } from '../../main/utils/downloadPlugins/types';
import {
  createManifest,
  createTempDir,
  createTestKeyPair,
  signPluginDirectory,
  toTrustedKey,
  writePluginDirectory,
} from './helpers/pluginFixtures';

/** 记录通知顺序 */
interface NotifyRecord {
  /** 插件标识 */
  pluginId: string;
  /** 通知标题 */
  title: string;
  /** 通知内容 */
  body: string;
}

/** 构造钩子脚本 */
const hookScript = (label: string): string => `
  yuna.registerHook('beforeCreate', function (context) {
    yuna.notify({ title: '${label}.beforeCreate', body: context.uris.length + '' });
    return { uris: context.uris.concat('https://mirror.example/${label}') };
  });
  yuna.registerHook('beforeFinalize', function (context) {
    yuna.notify({ title: '${label}.beforeFinalize', body: context.filePath });
    return { filePath: context.filePath + '.${label}' };
  });
  yuna.registerHook('afterComplete', function (context) {
    yuna.notify({ title: '${label}.afterComplete', body: context.filePath });
  });
  yuna.registerHook('onError', function (context) {
    yuna.notify({ title: '${label}.onError', body: context.error.code });
  });
`;

describe('headless plugin runtime hooks', () => {
  let root = '';
  const pair = createTestKeyPair();
  const records: NotifyRecord[] = [];

  beforeEach(async () => {
    root = await createTempDir('plugin-runtime');
    records.length = 0;
  });

  afterEach(async () => {
    await fsp.rm(root, { recursive: true, force: true });
  });

  const createManager = () =>
    createHeadlessPluginManager({
      baseDir: path.join(root, 'plugins'),
      store: createMemoryPluginStore(),
      trustedKeys: [toTrustedKey(pair)],
      now: () => 1_700_000_000_000,
      timeoutMs: 500,
      notify: (pluginId: string, event: DownloadPluginNotifyEvent) => {
        records.push({
          pluginId,
          title: event.title,
          body: event.body,
        });
      },
    });

  const install = async (
    manager: ReturnType<typeof createManager>,
    id: string,
    source: string,
    overrides: Record<string, unknown> = {},
  ) => {
    const manifest = createManifest({
      id,
      name: id,
      permissions: ['notify'],
      hooks: ['beforeCreate', 'beforeFinalize', 'afterComplete', 'onError'],
      ...overrides,
    });
    const directory = await writePluginDirectory(
      path.join(root, id),
      manifest,
      source,
    );
    await signPluginDirectory(
      directory,
      { id: String(manifest.id), version: String(manifest.version) },
      pair,
    );
    await manager.install(directory);
  };

  it('按插件标识顺序执行钩子并隔离异常', async () => {
    const manager = createManager();
    await install(manager, 'plugin.a', hookScript('a'));
    await install(manager, 'plugin.b', hookScript('b'));
    await install(
      manager,
      'plugin.bad',
      'yuna.registerHook("beforeCreate", function () { throw new Error("boom"); });',
    );

    const before = await manager.dispatchBeforeCreate({
      taskType: 'uri',
      uris: ['https://example.com/file.bin'],
      saveDir: '/downloads',
    });
    expect(before.errors.map((item) => item.pluginId)).toEqual([
      'plugin.bad',
    ]);
    expect(before.appliedPlugins).toEqual(['plugin.a', 'plugin.b']);
    expect(before.request.uris).toEqual([
      'https://example.com/file.bin',
      'https://mirror.example/a',
      'https://mirror.example/b',
    ]);
    expect(records.map((item) => item.title)).toEqual([
      'a.beforeCreate',
      'b.beforeCreate',
    ]);

    records.length = 0;
    const completed = await manager.dispatchAfterComplete({
      task: {
        gid: '0123456789abcdef',
        name: 'file.bin',
        status: 'complete',
        dir: '/downloads',
        filePath: '/downloads/file.bin',
        infoHash: '',
        totalLength: 1,
        completedLength: 1,
        errorCode: '',
        errorMessage: '',
        createdAt: 1,
      },
      filePath: '/downloads/file.bin',
    });
    expect(completed.errors).toEqual([]);
    expect(completed.context.filePath).toBe(
      '/downloads/file.bin.a.b',
    );
    expect(records.map((item) => item.title)).toEqual([
      'a.beforeFinalize',
      'b.beforeFinalize',
      'a.afterComplete',
      'b.afterComplete',
    ]);
    expect(records[2].body).toBe('/downloads/file.bin.a.b');
    expect(records[3].body).toBe('/downloads/file.bin.a.b');

    records.length = 0;
    const failed = await manager.dispatchOnError({
      task: {
        gid: '0123456789abcdef',
        name: 'file.bin',
        status: 'error',
        dir: '/downloads',
        filePath: '',
        infoHash: '',
        totalLength: 1,
        completedLength: 0,
        errorCode: 'HTTP_ERROR',
        errorMessage: '下载失败',
        createdAt: 1,
      },
      filePath: '/downloads',
      error: { code: 'HTTP_ERROR', message: '下载失败' },
    });
    expect(failed.errors).toEqual([]);
    expect(records.map((item) => item.title)).toEqual([
      'a.onError',
      'b.onError',
    ]);
    expect(records[0].body).toBe('HTTP_ERROR');
    manager.dispose();
  });

  it('沙箱超时被隔离并记录日志', async () => {
    const manager = createManager();
    await install(
      manager,
      'plugin.loop',
      'yuna.registerHook("beforeCreate", function () { while (true) {} });',
    );
    const result = await manager.dispatchBeforeCreate({
      taskType: 'uri',
      uris: ['https://example.com/file.bin'],
      saveDir: '/downloads',
    });
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0].message).toContain('超时');
    expect(
      manager
        .get('plugin.loop')
        ?.logs.some((log) => log.message.includes('beforeCreate')),
    ).toBe(true);
    manager.dispose();
  });

  it('支持声明式规则参与创建前钩子', async () => {
    const manager = createManager();
    const manifest = createManifest({
      id: 'plugin.declarative',
      name: 'declarative',
      main: undefined,
      permissions: [],
      hooks: ['beforeCreate'],
      rules: [
        {
          id: 'mirror',
          type: 'urlRewrite',
          match: { type: 'host', value: 'example.com' },
          replacement: 'https://mirror.example.net',
        },
      ],
    });
    const directory = await writePluginDirectory(
      path.join(root, 'plugin.declarative'),
      manifest,
    );
    await signPluginDirectory(
      directory,
      { id: String(manifest.id), version: String(manifest.version) },
      pair,
    );
    await manager.install(directory);
    const result = await manager.dispatchBeforeCreate({
      taskType: 'uri',
      uris: ['https://example.com/a.bin'],
      saveDir: '/downloads',
    });
    expect(result.request.uris).toEqual([
      'https://mirror.example.net/a.bin',
    ]);
    manager.dispose();
  });
});
