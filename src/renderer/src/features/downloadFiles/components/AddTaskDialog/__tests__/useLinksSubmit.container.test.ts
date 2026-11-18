import { act, renderHook } from '@testing-library/react';
import type { FormInstance } from 'antd';
import { useLinksSubmit } from '../hooks/useLinksSubmit';
import type { AddTaskFormValues } from '../types';
import type { DownloadTaskView } from '../../../pages/Downloads/types';

/** aria2 提交接口 */
const mockAddUri = jest.fn();

/** 消息提示 */
const mockMessage = {
  error: jest.fn(),
  warning: jest.fn(),
  info: jest.fn(),
  success: jest.fn(),
};

jest.mock('../../../../../apis/aria2/task', () => ({
  useAddUriTask: () => [null, mockAddUri],
}));

jest.mock('../../../../../hooks/useMessage', () => ({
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
  isBitTorrent: false,
  uris: ['https://a/f'],
  isSeeding: false,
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

describe('useLinksSubmit 容器冲突处理', () => {
  beforeEach(() => {
    mockAddUri.mockReset();
    mockAddUri.mockResolvedValue({ data: ['gid-new'] });
    Object.values(mockMessage).forEach((handler) => handler.mockReset());
  });

  it('容器冲突解决后保留 headers/cookie/authorization/proxy/filename', async () => {
    const onSubmitted = jest.fn();
    const { form, values } = createForm({
      urls:
        "curl 'https://a/f' 'https://b/f' -H 'X-Token: abc' -H 'Authorization: Bearer tok' -b 'sid=1' -x 'http://proxy.local:8080'",
      filename: 'saved.bin',
    });
    const { result } = renderHook(() =>
      useLinksSubmit({
        form,
        uriOwners: new Map([['https://a/f', createTask()]]),
        hashOwners: new Map(),
        onSubmitted,
      }),
    );

    await act(async () => {
      await result.current.submitLinks();
    });
    expect(result.current.conflict).not.toBeNull();
    expect(mockAddUri).not.toHaveBeenCalled();

    await act(async () => {
      await result.current.resolveConflict('view-existing');
    });

    expect(mockAddUri).toHaveBeenCalledTimes(1);
    expect(mockAddUri.mock.calls[0][0].data).toMatchObject({
      uris: ['https://b/f'],
      outs: ['saved.bin'],
      options: {
        'all-proxy': 'http://proxy.local:8080',
        cookie: 'sid=1',
        header: ['X-Token: abc', 'Authorization: Bearer tok'],
      },
    });
    expect(values.urls).toBe('');
    expect(result.current.conflict).toBeNull();
    expect(onSubmitted).toHaveBeenCalledTimes(1);
  });

  it('容器内地址全部解决后正常收尾且不提示无有效链接', async () => {
    const onSubmitted = jest.fn();
    const { form, values } = createForm({
      urls: "curl 'https://a/f' -H 'X-Token: abc'",
    });
    const { result } = renderHook(() =>
      useLinksSubmit({
        form,
        uriOwners: new Map([['https://a/f', createTask()]]),
        hashOwners: new Map(),
        onSubmitted,
      }),
    );

    await act(async () => {
      await result.current.submitLinks();
    });

    await act(async () => {
      await result.current.resolveConflict('view-existing');
    });

    expect(mockAddUri).not.toHaveBeenCalled();
    expect(mockMessage.error).not.toHaveBeenCalled();
    expect(values.urls).toBe('');
    expect(result.current.conflict).toBeNull();
    expect(onSubmitted).toHaveBeenCalledTimes(1);
  });
});
