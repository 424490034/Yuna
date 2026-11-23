import {
  buildOperationPayload,
  mapTaskToPluginSnapshot,
  parsePluginOperationKey,
} from '../pluginOperations';
import { normalizeOperationParams } from '../pluginOperationParams';
import type { DownloadTaskView } from '../../types';

/** 构造任务视图 */
const createTask = (
  overrides: Partial<DownloadTaskView> = {},
): DownloadTaskView => ({
  id: 'gid-1',
  name: 'demo.zip',
  type: 'http',
  status: 'active',
  tone: 'downloading',
  statusText: '下载中',
  totalBytes: 1000,
  completedBytes: 400,
  downloadSpeed: 100,
  uploadSpeed: 0,
  connections: 4,
  etaSeconds: 6,
  dir: 'C:/downloads',
  filePath: 'C:/downloads/demo.zip',
  errorCode: '0',
  createdAt: 1700000000000,
  finishedAt: 0,
  errorMessage: '',
  isBitTorrent: false,
  uris: ['https://example.com/demo.zip'],
  isSeeding: false,
  ...overrides,
});

describe('插件任务操作菜单键', () => {
  it('解析插件与操作标识', () => {
    expect(
      parsePluginOperationKey(
        'plugin-operation:example.operations:inspect-task',
      ),
    ).toEqual({
      pluginId: 'example.operations',
      operationId: 'inspect-task',
    });
  });

  it('忽略非插件操作键与非法键', () => {
    expect(parsePluginOperationKey('pause')).toBeNull();
    expect(parsePluginOperationKey('plugin-operation:only-plugin')).toBeNull();
  });
});

describe('插件任务操作载荷', () => {
  it('将任务视图映射为任务快照', () => {
    const snapshot = mapTaskToPluginSnapshot(createTask());
    expect(snapshot).toEqual({
      gid: 'gid-1',
      name: 'demo.zip',
      status: 'active',
      dir: 'C:/downloads',
      filePath: 'C:/downloads/demo.zip',
      infoHash: '',
      totalLength: 1000,
      completedLength: 400,
      errorCode: '0',
      errorMessage: '',
      createdAt: 1700000000000,
    });
  });

  it('构建包含任务快照与参数的执行载荷', () => {
    const payload = buildOperationPayload(createTask(), { note: 'hello' });
    expect(payload.task.gid).toBe('gid-1');
    expect(payload.params).toEqual({ note: 'hello' });
  });
});

describe('插件任务操作参数归一化', () => {
  it('转换数值、整数与枚举字段', () => {
    const result = normalizeOperationParams(
      {
        type: 'object',
        properties: {
          retries: { type: 'integer', minimum: 0, maximum: 5 },
          mode: {
            type: 'string',
            enum: ['fast', 'safe'],
          },
          enabled: { type: 'boolean' },
        },
        required: ['retries'],
        additionalProperties: false,
      },
      { retries: '3', mode: '"safe"', enabled: true },
    );
    expect(result.errors).toEqual([]);
    expect(result.values).toEqual({ retries: 3, mode: 'safe', enabled: true });
  });

  it('拒绝缺失必填、非法数值与越界值', () => {
    const schema = {
      type: 'object' as const,
      properties: {
        retries: { type: 'integer' as const, minimum: 1, maximum: 5 },
        label: { type: 'string' as const, minLength: 2 },
      },
      required: ['retries', 'label'],
      additionalProperties: false,
    };
    expect(normalizeOperationParams(schema, {}).errors).toHaveLength(2);
    expect(
      normalizeOperationParams(schema, { retries: 'abc', label: 'ok' }).errors,
    ).toHaveLength(1);
    expect(
      normalizeOperationParams(schema, { retries: '9', label: 'ok' }).errors,
    ).toHaveLength(1);
    expect(
      normalizeOperationParams(schema, { retries: '2', label: 'x' }).errors,
    ).toHaveLength(1);
  });
});
