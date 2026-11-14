import { BUILTIN_DOWNLOAD_PLUGINS } from '../builtin';
import { createDownloadPluginRegistry } from '../registry';
import { createDownloadPluginRuntime } from '../runtime';
import type {
  DownloadPluginDefinition,
  DownloadPluginTaskSnapshot,
} from '../types';
import { createMemoryDownloadPluginStore } from './helpers/memoryStore';

/**
 * 创建任务快照
 * @param status 任务状态
 * @returns 任务快照
 */
const createTask = (
  status: string,
): DownloadPluginTaskSnapshot => ({
  gid: 'g1',
  name: '示例任务',
  status,
  dir: 'C:/downloads',
  filePath: 'C:/downloads/file.bin',
  infoHash: '',
  totalLength: 100,
  completedLength: 100,
  errorCode: status === 'error' ? '1' : '',
  errorMessage: status === 'error' ? '网络错误' : '',
  createdAt: 1700000000000,
});

/**
 * 等待异步终止态钩子完成
 */
const flushAsync = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('download plugin terminal hooks', () => {
  it('任务状态迁移只触发一次完成或失败钩子', async () => {
    const afterComplete = jest.fn();
    const onError = jest.fn();
    const definition: DownloadPluginDefinition = {
      manifest: {
        id: 'builtin.terminal-test',
        name: 'terminal',
        version: '1.0.0',
        description: '',
        author: 'test',
        builtin: true,
        enabled: true,
        hooks: ['afterComplete', 'onError'],
        permissions: ['log'],
        config: [],
      },
      afterComplete,
      onError,
    };
    const registry = createDownloadPluginRegistry({
      store: createMemoryDownloadPluginStore(),
      definitions: [definition],
    });
    const runtime = createDownloadPluginRuntime({ registry });

    runtime.handleTasks([createTask('active')]);
    await flushAsync();
    expect(afterComplete).not.toHaveBeenCalled();
    expect(onError).not.toHaveBeenCalled();

    runtime.handleTasks([createTask('complete')]);
    await flushAsync();
    runtime.handleTasks([createTask('complete')]);
    await flushAsync();
    expect(afterComplete).toHaveBeenCalledTimes(1);
    expect(onError).not.toHaveBeenCalled();

    runtime.handleTasks([createTask('error')]);
    await flushAsync();
    expect(onError).toHaveBeenCalledTimes(1);
  });

  it('终止态元数据不可写', async () => {
    let setMethod: unknown = 'not-checked';
    const definition: DownloadPluginDefinition = {
      manifest: {
        id: 'builtin.readonly-test',
        name: 'readonly',
        version: '1.0.0',
        description: '',
        author: 'test',
        builtin: true,
        enabled: true,
        hooks: ['afterComplete'],
        permissions: ['metadata'],
        config: [],
      },
      afterComplete: (_context, api) => {
        setMethod = api.capabilities.metadata?.set;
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
    expect(setMethod).toBeUndefined();
  });

  it('内置任务通知插件发送站内通知并记录日志', async () => {
    const broadcast = jest.fn();
    const registry = createDownloadPluginRegistry({
      store: createMemoryDownloadPluginStore(),
      definitions: BUILTIN_DOWNLOAD_PLUGINS,
    });
    registry.setEnabled('builtin.filename-template', false);
    registry.setEnabled('builtin.url-resolver', false);
    const runtime = createDownloadPluginRuntime({ registry, broadcast });

    runtime.handleTasks([createTask('active')]);
    runtime.handleTasks([createTask('complete')]);
    await flushAsync();

    expect(broadcast).toHaveBeenCalledWith(
      'builtin.task-notifier',
      expect.objectContaining({ title: '下载完成', body: '示例任务' }),
    );
    expect(
      registry
        .getLogs('builtin.task-notifier')
        .some((log) => log.message.includes('示例任务')),
    ).toBe(true);
  });
});
