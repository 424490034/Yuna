import { act, renderHook } from '@testing-library/react';
import type { FormInstance } from 'antd';
import { useTorrentSubmit } from '../hooks/useTorrentSubmit';
import type { AddTaskFormValues, TorrentEntry } from '../types';
import type { DownloadTaskView } from '../../../pages/Downloads/types';

/** v1 infoHash */
const HASH = 'a03e3f9a05341aa336e9d9d3f06b33cddafe0bdc';

/** 添加种子接口 */
const mockAddTorrent = jest.fn();

/** 消息提示 */
const mockMessage = {
  error: jest.fn(),
  warning: jest.fn(),
  info: jest.fn(),
  success: jest.fn(),
};

jest.mock('../../../../../apis/aria2/task', () => ({
  useAddTorrentTask: () => [null, mockAddTorrent],
}));

jest.mock('../../../../../hooks/useMessage', () => ({
  useMessage: () => mockMessage,
}));

/** 构造任务视图 */
const createTask = (): DownloadTaskView => ({
  id: 'gid-bt',
  name: 'demo',
  type: 'bt',
  status: 'active',
  tone: 'downloading',
  statusText: '下载中',
  totalBytes: 100,
  completedBytes: 10,
  downloadSpeed: 10,
  uploadSpeed: 0,
  connections: 1,
  etaSeconds: 9,
  dir: 'C:/downloads',
  createdAt: 0,
  finishedAt: 0,
  errorMessage: '',
  isBitTorrent: true,
  uris: [],
  infoHash: HASH,
  isSeeding: false,
});

/** 构造种子条目 */
const createEntry = (): TorrentEntry => ({
  key: 'entry-1',
  name: 'demo.torrent',
  base64: 'YQ==',
  metadata: {
    name: 'demo',
    infoHash: HASH,
    totalLength: 1,
    multiFile: false,
    files: [{ index: 1, path: 'file.bin', length: 1 }],
  },
  selected: [1],
});

/** 构造表单 */
const createForm = (initial: AddTaskFormValues) => {
  const values: AddTaskFormValues = { ...initial };
  const form = {
    getFieldsValue: () => values,
    getFieldValue: (name: keyof AddTaskFormValues) => values[name],
    setFieldsValue: (patch: Partial<AddTaskFormValues>) => {
      Object.assign(values, patch);
    },
  } as unknown as FormInstance<AddTaskFormValues>;
  return { form, values };
};

describe('useTorrentSubmit 冲突处理', () => {
  beforeEach(() => {
    mockAddTorrent.mockReset();
    mockAddTorrent.mockResolvedValue({ data: ['gid-bt-new'] });
    Object.values(mockMessage).forEach((handler) => handler.mockReset());
  });

  it('命中活动种子时弹出冲突', async () => {
    const onSubmitted = jest.fn();
    const removeEntry = jest.fn();
    const { form } = createForm({ dir: 'C:/downloads' });
    const { result } = renderHook(() =>
      useTorrentSubmit({
        form,
        entries: [createEntry()],
        hashOwners: new Map([[HASH, createTask()]]),
        removeEntry,
        onSubmitted,
      }),
    );

    await act(async () => {
      await result.current.submitTorrent();
    });

    expect(mockAddTorrent).not.toHaveBeenCalled();
    expect(result.current.conflict).toMatchObject({
      source: 'torrent',
      existingTaskId: 'gid-bt',
      canUseExisting: true,
    });
  });

  it('使用已有文件时以 use-existing 提交并移除条目', async () => {
    const onSubmitted = jest.fn();
    const removeEntry = jest.fn();
    const { form } = createForm({ dir: 'C:/downloads' });
    const { result } = renderHook(() =>
      useTorrentSubmit({
        form,
        entries: [createEntry()],
        hashOwners: new Map([[HASH, createTask()]]),
        removeEntry,
        onSubmitted,
      }),
    );

    await act(async () => {
      await result.current.submitTorrent();
    });
    await act(async () => {
      await result.current.resolveConflict('use-existing');
    });

    expect(mockAddTorrent).toHaveBeenCalledTimes(1);
    expect(mockAddTorrent.mock.calls[0][0].data).toMatchObject({
      torrent: 'YQ==',
      duplicatePolicy: 'use-existing',
    });
    expect(removeEntry).toHaveBeenCalledWith('entry-1');
    expect(result.current.conflict).toBeNull();
    expect(onSubmitted).toHaveBeenCalledTimes(1);
  });
});
