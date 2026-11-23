import { act, renderHook } from '@testing-library/react';
import type { FormInstance } from 'antd';
import { useLinksSubmit } from '../hooks/useLinksSubmit';
import type { AddTaskFormValues } from '../types';
import type { DownloadTaskView } from '../../../pages/Downloads/types';

/** 添加链接接口 */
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

describe('useLinksSubmit 冲突处理', () => {
  beforeEach(() => {
    mockAddUri.mockReset();
    mockAddUri.mockResolvedValue({ data: ['gid-new'] });
    Object.values(mockMessage).forEach((handler) => handler.mockReset());
  });

  it('命中活动任务时弹出冲突而不静默跳过', async () => {
    const onSubmitted = jest.fn();
    const { form } = createForm({
      urls: 'https://a/f\nhttps://b/f',
    });
    const { result } = renderHook(() =>
      useLinksSubmit({
        form,
        uriOwners: new Map([['https://a/f', createTask()]]),
        hashOwners: new Map(),
        onSubmitted,
      }),
    );

    let submitted = true;
    await act(async () => {
      submitted = await result.current.submitLinks();
    });

    expect(submitted).toBe(false);
    expect(mockAddUri).not.toHaveBeenCalled();
    expect(result.current.conflict).toMatchObject({
      source: 'links',
      line: 0,
      existingTaskId: 'gid-1',
    });
    expect(onSubmitted).not.toHaveBeenCalled();
  });

  it('查看已有任务后移除该行并继续提交其余链接', async () => {
    const onSubmitted = jest.fn();
    const { form, values } = createForm({
      urls: 'https://a/f\nhttps://b/f',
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

    expect(mockAddUri).toHaveBeenCalledTimes(1);
    expect(mockAddUri.mock.calls[0][0].data.uris).toEqual(['https://b/f']);
    expect(values.urls).toBe('');
    expect(result.current.conflict).toBeNull();
    expect(onSubmitted).toHaveBeenCalledTimes(1);
  });

  it('创建副本时带 duplicatePolicy 提交', async () => {
    const onSubmitted = jest.fn();
    const { form, values } = createForm({ urls: 'https://a/f' });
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
      await result.current.resolveConflict('create-copy');
    });

    expect(mockAddUri).toHaveBeenCalledTimes(1);
    expect(mockAddUri.mock.calls[0][0].data).toMatchObject({
      uris: ['https://a/f'],
      duplicatePolicy: 'create-copy',
    });
    expect(values.urls).toBe('');
    expect(onSubmitted).toHaveBeenCalledTimes(1);
  });

  it('同一输入内重复链接只创建一个任务并清理重复行', async () => {
    const onSubmitted = jest.fn();
    const { form, values } = createForm({
      urls: 'https://a/f\nhttps://a/f',
    });
    const { result } = renderHook(() =>
      useLinksSubmit({
        form,
        uriOwners: new Map(),
        hashOwners: new Map(),
        onSubmitted,
      }),
    );

    await act(async () => {
      await result.current.submitLinks();
    });

    expect(mockAddUri).toHaveBeenCalledTimes(1);
    expect(mockAddUri.mock.calls[0][0].data.uris).toEqual(['https://a/f']);
    expect(values.urls).toBe('');
    expect(onSubmitted).toHaveBeenCalledTimes(1);
  });

  it('重复链接只弹一次冲突，解决后移除全部重复行', async () => {
    const onSubmitted = jest.fn();
    const { form, values } = createForm({
      urls: 'https://a/f\nhttps://a/f',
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
    expect(result.current.conflictPosition?.total).toBe(1);

    await act(async () => {
      await result.current.resolveConflict('view-existing');
    });

    expect(mockAddUri).not.toHaveBeenCalled();
    expect(values.urls).toBe('');
    expect(result.current.conflict).toBeNull();
    expect(onSubmitted).toHaveBeenCalledTimes(1);
  });

  it('稍后处理时保留草稿且不提交', async () => {
    const onSubmitted = jest.fn();
    const { form, values } = createForm({ urls: 'https://a/f' });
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
    act(() => {
      result.current.dismissConflict();
    });

    expect(result.current.conflict).toBeNull();
    expect(values.urls).toBe('https://a/f');
    expect(mockAddUri).not.toHaveBeenCalled();
    expect(onSubmitted).not.toHaveBeenCalled();
  });
});
