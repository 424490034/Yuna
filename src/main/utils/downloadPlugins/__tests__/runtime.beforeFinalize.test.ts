import { createDownloadPluginRegistry } from '../registry';
import { createDownloadPluginRuntime } from '../runtime';
import type {
  DownloadPluginDefinition,
  DownloadPluginTaskSnapshot,
} from '../types';
import { createMemoryDownloadPluginStore } from './helpers/memoryStore';

/** 创建任务快照 */
const createTask = (status: string): DownloadPluginTaskSnapshot => ({
  gid: 'g1',
  name: '示例任务',
  status,
  dir: 'C:/downloads',
  filePath: 'C:/downloads/file.bin',
  infoHash: '',
  totalLength: 100,
  completedLength: 100,
  errorCode: '',
  errorMessage: '',
  createdAt: 1700000000000,
});

/** 等待异步钩子完成 */
const flushAsync = () => new Promise((resolve) => setTimeout(resolve, 20));

/** 创建插件清单 */
const createManifest = (id: string): DownloadPluginDefinition['manifest'] => ({
  id,
  name: id,
  version: '1.0.0',
  description: '',
  author: 'test',
  builtin: true,
  enabled: true,
  hooks: ['beforeFinalize', 'afterComplete'],
  permissions: ['log'],
  config: [],
});

describe('download plugin beforeFinalize runtime', () => {
  it('完成前钩子先于完成钩子执行并传递文件路径', async () => {
    const order: string[] = [];
    let receivedPath = '';
    const definition: DownloadPluginDefinition = {
      manifest: createManifest('builtin.before-finalize'),
      beforeFinalize: () => {
        order.push('beforeFinalize');
        return { filePath: 'C:/downloads/done.bin' };
      },
      afterComplete: (context) => {
        order.push('afterComplete');
        receivedPath = context.filePath;
      },
    };
    const registry = createDownloadPluginRegistry({
      store: createMemoryDownloadPluginStore(),
      definitions: [definition],
    });
    const runtime = createDownloadPluginRuntime({ registry });

    runtime.handleTasks([createTask('active')]);
    runtime.handleTasks([createTask('complete')]);
    await flushAsync();

    expect(order).toEqual(['beforeFinalize', 'afterComplete']);
    expect(receivedPath).toBe('C:/downloads/done.bin');
  });

  it('执行已声明的插件命令并拒绝未启用插件', async () => {
    const definition: DownloadPluginDefinition = {
      manifest: {
        ...createManifest('builtin.command'),
        hooks: ['beforeCreate'],
        commands: [{ id: 'refresh', title: '刷新' }],
      },
      commands: {
        refresh: (payload) => ({ payload, ok: true }),
      },
    };
    const registry = createDownloadPluginRegistry({
      store: createMemoryDownloadPluginStore(),
      definitions: [definition],
    });
    const runtime = createDownloadPluginRuntime({ registry });

    await expect(
      runtime.executeCommand('builtin.command', 'refresh', { force: true }),
    ).resolves.toEqual({ payload: { force: true }, ok: true });

    registry.setEnabled('builtin.command', false);
    await expect(
      runtime.executeCommand('builtin.command', 'refresh', {}),
    ).rejects.toThrow('未启用');
  });

  it('完成前钩子异常被隔离且不阻断完成钩子', async () => {
    const afterComplete = jest.fn();
    const definition: DownloadPluginDefinition = {
      manifest: createManifest('builtin.before-finalize-error'),
      beforeFinalize: () => {
        throw new Error('boom');
      },
      afterComplete,
    };
    const registry = createDownloadPluginRegistry({
      store: createMemoryDownloadPluginStore(),
      definitions: [definition],
    });
    const runtime = createDownloadPluginRuntime({ registry });

    runtime.handleTasks([createTask('active')]);
    runtime.handleTasks([createTask('complete')]);
    await flushAsync();

    expect(afterComplete).toHaveBeenCalledTimes(1);
    expect(
      registry
        .getLogs('builtin.before-finalize-error')
        .some((log) => log.message.includes('beforeFinalize')),
    ).toBe(true);
  });
});
