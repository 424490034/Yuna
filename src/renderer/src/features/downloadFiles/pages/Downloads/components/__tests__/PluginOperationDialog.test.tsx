import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { t } from '../../../../i18n';
import { PluginOperationDialog } from '../PluginOperationDialog';
import type { DownloadTaskView } from '../../types';
import type { DownloadPluginOperation } from '../../../../../../../../main/utils/downloadPlugins/types';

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
  createdAt: 0,
  finishedAt: 0,
  errorMessage: '',
  isBitTorrent: false,
  uris: [],
  isSeeding: false,
});

/** 构造任务操作 */
const createOperation = (): DownloadPluginOperation => ({
  id: 'inspect-task',
  title: '检查任务',
  command: 'inspect',
  params: {
    type: 'object',
    properties: {
      count: { type: 'integer', title: 'Count', minimum: 1, maximum: 5 },
      note: { type: 'string', title: 'Note', maxLength: 20 },
    },
    required: ['count'],
    additionalProperties: false,
  },
});

describe('PluginOperationDialog', () => {
  it('按 schema 渲染参数并提交归一化结果', async () => {
    const onSubmit = jest.fn();
    render(
      <PluginOperationDialog
        open
        request={{
          pluginId: 'example.operations',
          pluginName: '示例插件',
          operation: createOperation(),
          task: createTask(),
        }}
        submitting={false}
        onCancel={jest.fn()}
        onSubmit={onSubmit}
      />,
    );

    fireEvent.change(screen.getByLabelText('Count'), {
      target: { value: '3' },
    });
    fireEvent.change(screen.getByLabelText('Note'), {
      target: { value: 'hello' },
    });
    fireEvent.click(screen.getByText(t('Run')));

    await waitFor(() => {
      expect(onSubmit).toHaveBeenCalledWith({ count: 3, note: 'hello' });
    });
  });

  it('必填参数缺失时阻止提交', async () => {
    const onSubmit = jest.fn();
    render(
      <PluginOperationDialog
        open
        request={{
          pluginId: 'example.operations',
          pluginName: '示例插件',
          operation: createOperation(),
          task: createTask(),
        }}
        submitting={false}
        onCancel={jest.fn()}
        onSubmit={onSubmit}
      />,
    );

    fireEvent.click(screen.getByText(t('Run')));

    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
