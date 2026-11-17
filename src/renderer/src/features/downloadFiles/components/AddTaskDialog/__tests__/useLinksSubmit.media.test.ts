import { act, renderHook } from '@testing-library/react';
import type { FormInstance } from 'antd';
import { useLinksSubmit } from '../hooks/useLinksSubmit';
import type { AddTaskFormValues } from '../types';

/** aria2 提交接口 */
const mockAddUri = jest.fn();

/** 媒体创建接口 */
const mockCreateMedia = jest.fn();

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

jest.mock('../../../../../apis/aria2/media', () => ({
  useCreateMediaDownload: () => [null, mockCreateMedia],
}));

jest.mock('../../../../../hooks/useMessage', () => ({
  useMessage: () => mockMessage,
}));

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

describe('useLinksSubmit 媒体分流', () => {
  beforeEach(() => {
    mockAddUri.mockReset();
    mockCreateMedia.mockReset();
    mockAddUri.mockResolvedValue({ data: ['gid-new'] });
    mockCreateMedia.mockResolvedValue({
      data: { task: { id: 'media-1' }, tasks: [], duplicated: false },
    });
    Object.values(mockMessage).forEach((handler) => handler.mockReset());
  });

  it('m3u8 走媒体创建，普通链接保持 aria2 提交', async () => {
    const onSubmitted = jest.fn();
    const { form, values } = createForm({
      urls: 'https://a.example.com/file.zip\nhttps://b.example.com/master.m3u8',
      dir: 'C:/downloads',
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
    expect(mockAddUri.mock.calls[0][0].data.uris).toEqual([
      'https://a.example.com/file.zip',
    ]);
    expect(mockCreateMedia).toHaveBeenCalledTimes(1);
    expect(mockCreateMedia.mock.calls[0][0].data).toMatchObject({
      url: 'https://b.example.com/master.m3u8',
      dir: 'C:/downloads',
      kind: 'hls',
    });
    expect(values.urls).toBe('');
    expect(onSubmitted).toHaveBeenCalledTimes(1);
  });

  it('媒体创建失败时保留该行输入并可重试', async () => {
    mockCreateMedia.mockRejectedValue({
      response: { data: { message: 'FFmpeg 不可用' } },
    });
    const onSubmitted = jest.fn();
    const { form, values } = createForm({
      urls: 'https://a.example.com/file.zip\nhttps://b.example.com/master.m3u8',
      dir: 'C:/downloads',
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

    expect(values.urls).toBe('https://b.example.com/master.m3u8');
    expect(result.current.error).toBe('FFmpeg 不可用');
    expect(onSubmitted).not.toHaveBeenCalled();
  });
});
