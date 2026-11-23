import { act, renderHook, waitFor } from '@testing-library/react';
import { usePluginOperationActions } from '../usePluginOperationActions';
import type { DownloadTaskView } from '../../types';
import type { DownloadPluginDescriptor } from '../../../../../../../../main/utils/downloadPlugins/types';

/** 命令执行 mock */
const mockExecuteCommand = jest.fn().mockResolvedValue({ data: { result: null } });

/** 插件列表 mock */
const mockPlugins: DownloadPluginDescriptor[] = [
  {
    enabled: true,
    config: {},
    configFields: [],
    logs: [],
    manifest: {
      id: 'example.operations',
      name: '示例插件',
      version: '1.0.0',
      description: '',
      author: '',
      builtin: false,
      enabled: true,
      hooks: ['beforeCreate'],
      permissions: ['log'],
      config: [],
      commands: [{ id: 'inspect', title: '检查' }],
      operations: [
        {
          id: 'inspect-task',
          title: '检查任务',
          command: 'inspect',
        },
        {
          id: 'inspect-with-note',
          title: '带备注检查',
          command: 'inspect',
          params: {
            type: 'object',
            properties: { note: { type: 'string' } },
            additionalProperties: false,
          },
        },
      ],
    },
  },
];

jest.mock('../../../../../../apis/aria2/plugins', () => ({
  useDownloadPluginsList: () => [
    { loading: false, data: { plugins: mockPlugins } },
  ],
  useExecuteDownloadPluginCommand: () => [{}, mockExecuteCommand],
}));

/** 创建消息 mock */
const mockMessage = {
  loading: jest.fn(),
  success: jest.fn(),
  error: jest.fn(),
  info: jest.fn(),
  warning: jest.fn(),
  open: jest.fn(),
  confirm: jest.fn(),
};

jest.mock('../../../../../../hooks/useMessage', () => ({
  useMessage: () => mockMessage,
}));

/** 构造任务视图 */
const createTask = (): DownloadTaskView => ({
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
  uris: [],
  isSeeding: false,
});

describe('usePluginOperationActions', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('无参数操作立即执行并发送任务快照载荷', async () => {
    const refreshTasks = jest.fn();
    const { result } = renderHook(() =>
      usePluginOperationActions({ refreshTasks }),
    );

    await act(async () => {
      result.current.handleOperation(
        'example.operations',
        'inspect-task',
        createTask(),
      );
    });

    await waitFor(() => {
      expect(mockExecuteCommand).toHaveBeenCalledWith({
        data: {
          pluginId: 'example.operations',
          commandId: 'inspect',
          payload: {
            task: {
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
            },
            params: {},
          },
        },
      });
    });
    expect(refreshTasks).toHaveBeenCalled();
    expect(mockMessage.success).toHaveBeenCalled();
  });

  it('带参数操作打开参数对话框而不立即执行', () => {
    const { result } = renderHook(() =>
      usePluginOperationActions({ refreshTasks: jest.fn() }),
    );

    act(() => {
      result.current.handleOperation(
        'example.operations',
        'inspect-with-note',
        createTask(),
      );
    });

    expect(result.current.request?.operation.id).toBe('inspect-with-note');
    expect(mockExecuteCommand).not.toHaveBeenCalled();
  });
});
