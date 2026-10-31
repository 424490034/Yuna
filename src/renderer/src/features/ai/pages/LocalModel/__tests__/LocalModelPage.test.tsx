// info LocalModel 页面回归测试
// info 校验本地模型状态查询、下载/取消/删除仍走宿主 local-model API，并覆盖 IPC 进度收尾

import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import { message } from 'antd';

// info 宿主状态查询触发器
const mockQueryStatus = jest.fn();
// info 宿主下载触发器
const mockDownload = jest.fn();
// info 宿主取消触发器
const mockCancel = jest.fn();
// info 宿主删除触发器
const mockRemove = jest.fn();
// info 宿主下载源读取触发器
const mockSettingsGet = jest.fn();
// info 宿主下载源保存触发器
const mockSettingsSave = jest.fn();

// info 隔离宿主本地模型 API hooks
jest.mock('../../../../../apis/aiRuntime/localModel', () => ({
  useLocalModelStatus: () => [{ loading: false }, mockQueryStatus],
  useLocalModelDownload: () => [{ loading: false }, mockDownload],
  useLocalModelCancel: () => [{ loading: false }, mockCancel],
  useLocalModelRemove: () => [{ loading: false }, mockRemove],
  useLocalModelReset: () => [{ loading: false }, jest.fn()],
  useLocalModelSettingsGet: () => [{ loading: false }, mockSettingsGet],
  useLocalModelSettingsSave: () => [{ loading: false }, mockSettingsSave],
}));

import { LocalModelPage } from '../index';

// info IPC 进度监听器
let progressHandler:
  | ((payload: unknown) => void)
  | undefined;
// info IPC 取消监听桩
const mockUnsubscribe = jest.fn();

// info 注入 Electron IPC 桥
const installElectronBridge = (): void => {
  Object.defineProperty(window, 'electron', {
    configurable: true,
    value: {
      ipcRenderer: {
        on: jest.fn((_channel: string, handler: (payload: unknown) => void) => {
          progressHandler = handler;
          return mockUnsubscribe;
        }),
      },
    },
  });
};

// info 清理 Electron IPC 桥
const clearElectronBridge = (): void => {
  delete (window as unknown as { electron?: unknown }).electron;
  progressHandler = undefined;
};

beforeEach(() => {
  jest.clearAllMocks();
  installElectronBridge();
  mockQueryStatus.mockResolvedValue({ data: { status: 'not_downloaded' } });
  mockDownload.mockResolvedValue({ data: { status: 'downloading' } });
  mockCancel.mockResolvedValue({ data: { status: 'not_downloaded' } });
  mockRemove.mockResolvedValue({ data: { removed: true } });
  mockSettingsGet.mockResolvedValue({ data: { hfMirror: '' } });
  mockSettingsSave.mockResolvedValue({ data: { hfMirror: 'https://hf-mirror.com' } });
});

afterEach(() => {
  clearElectronBridge();
});

describe('LocalModelPage 宿主源回归', () => {
  it('初始化串行查询两类模型状态', async () => {
    render(<LocalModelPage />);

    await waitFor(() => {
      expect(mockQueryStatus).toHaveBeenCalledWith({
        data: { kind: 'embedding' },
      });
      expect(mockQueryStatus).toHaveBeenCalledWith({ data: { kind: 'ocr' } });
    });
    expect(screen.getByText('本地 Embedding 模型')).toBeInTheDocument();
    expect(screen.getByText('本地 OCR 模型')).toBeInTheDocument();
  });

  it('未下载时展示下载按钮并调用宿主下载接口', async () => {
    render(<LocalModelPage />);

    const downloadButtons = await screen.findAllByRole('button', {
      name: /下\s*载/,
    });
    fireEvent.click(downloadButtons[0]);

    expect(mockDownload).toHaveBeenCalledWith({
      data: { kind: 'embedding' },
    });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /取\s*消/ })).toBeInTheDocument();
    });
  });

  it('取消下载调用宿主取消接口并刷新状态', async () => {
    mockQueryStatus.mockResolvedValue({ data: { status: 'downloading' } });
    render(<LocalModelPage />);

    const cancelButtons = await screen.findAllByRole('button', {
      name: /取\s*消/,
    });
    mockQueryStatus.mockClear();
    fireEvent.click(cancelButtons[0]);

    await waitFor(() => {
      expect(mockCancel).toHaveBeenCalledWith({ data: { kind: 'embedding' } });
      expect(mockQueryStatus).toHaveBeenCalledWith({
        data: { kind: 'embedding' },
      });
    });
  });

  it('已就绪时删除走宿主删除接口并刷新状态', async () => {
    mockQueryStatus.mockResolvedValue({ data: { status: 'ready' } });
    render(<LocalModelPage />);

    const deleteButtons = await screen.findAllByRole('button', {
      name: /删\s*除/,
    });
    mockQueryStatus.mockClear();
    fireEvent.click(deleteButtons[0]);

    await waitFor(() => {
      expect(mockRemove).toHaveBeenCalledWith({ data: { kind: 'embedding' } });
      expect(mockQueryStatus).toHaveBeenCalledWith({
        data: { kind: 'embedding' },
      });
    });
  });

  it('模型被引用无法删除时提示并刷新状态', async () => {
    const warningSpy = jest.spyOn(message, 'warning').mockImplementation(() => {
      return (() => undefined) as unknown as ReturnType<typeof message.warning>;
    });
    mockQueryStatus.mockResolvedValue({ data: { status: 'ready' } });
    mockRemove.mockResolvedValueOnce({ data: { removed: false } });
    render(<LocalModelPage />);

    const deleteButtons = await screen.findAllByRole('button', {
      name: /删\s*除/,
    });
    mockQueryStatus.mockClear();
    fireEvent.click(deleteButtons[0]);

    await waitFor(() => {
      expect(warningSpy).toHaveBeenCalledWith(
        '该模型正在被知识库引用，无法删除',
      );
      expect(mockQueryStatus).toHaveBeenCalled();
    });
    warningSpy.mockRestore();
  });

  it('下载失败状态展示重试并再次调用宿主下载接口', async () => {
    mockQueryStatus.mockImplementation(async ({ data }: { data: { kind: string } }) => ({
      data: {
        status: data.kind === 'embedding' ? 'error' : 'not_downloaded',
      },
    }));
    render(<LocalModelPage />);

    const retryButton = await screen.findByRole('button', { name: /重\s*试/ });
    fireEvent.click(retryButton);

    expect(mockDownload).toHaveBeenCalledWith({
      data: { kind: 'embedding' },
    });
  });

  it('IPC 进度结束后按权威状态切换操作按钮', async () => {
    mockQueryStatus.mockResolvedValue({ data: { status: 'downloading' } });
    render(<LocalModelPage />);

    await screen.findAllByRole('button', { name: /取\s*消/ });
    expect(progressHandler).toBeDefined();

    act(() => {
      progressHandler?.({ model: 'embedding', status: 'ready', percent: 100 });
    });

    await waitFor(() => {
      expect(
        screen.getAllByRole('button', { name: /删\s*除/ }).length,
      ).toBeGreaterThan(0);
    });
  });

  it('语音识别卡片按默认档位下载', async () => {
    render(<LocalModelPage />);

    const downloadButtons = await screen.findAllByRole('button', {
      name: /下\s*载/,
    });
    fireEvent.click(downloadButtons[2]);

    expect(mockDownload).toHaveBeenCalledWith({
      data: { kind: 'stt', tier: 'base' },
    });
  });

  it('保存模型下载源写入宿主设置', async () => {
    const successSpy = jest.spyOn(message, 'success').mockImplementation(() => {
      return (() => undefined) as unknown as ReturnType<typeof message.success>;
    });
    render(<LocalModelPage />);

    const input = await screen.findByPlaceholderText(/huggingface/i);
    fireEvent.change(input, {
      target: { value: 'https://hf-mirror.com' },
    });
    fireEvent.click(screen.getByRole('button', { name: /保\s*存/ }));

    await waitFor(() => {
      expect(mockSettingsSave).toHaveBeenCalledWith({
        data: { hfMirror: 'https://hf-mirror.com' },
      });
    });
    successSpy.mockRestore();
  });
});
