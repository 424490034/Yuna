// info Gateway 页面回归测试
// info 校验 API Key / 模型别名的列表、创建、删除、错误与 loading 仍走宿主 gateway API

import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import { message } from 'antd';

// info 宿主 API Key 列表触发器
const mockApiKeyList = jest.fn();
// info 宿主 API Key 创建触发器
const mockApiKeyCreate = jest.fn();
// info 宿主 API Key 吊销触发器
const mockApiKeyRevoke = jest.fn();
// info 宿主模型别名列表触发器
const mockAliasList = jest.fn();
// info 宿主模型别名保存触发器
const mockAliasUpsert = jest.fn();
// info 宿主模型别名删除触发器
const mockAliasDelete = jest.fn();
// info 宿主用量查询触发器
const mockUsageQuery = jest.fn();

// info 隔离宿主网关 API hooks
jest.mock('../../../apis/gateway', () => ({
  useApiKeyList: () => [{ loading: false }, mockApiKeyList],
  useApiKeyCreate: () => [{ loading: false }, mockApiKeyCreate],
  useApiKeyRevoke: () => [{ loading: false }, mockApiKeyRevoke],
  useModelAliasList: () => [{ loading: false }, mockAliasList],
  useModelAliasUpsert: () => [{ loading: false }, mockAliasUpsert],
  useModelAliasDelete: () => [{ loading: false }, mockAliasDelete],
  useUsageQuery: () => [{ loading: false }, mockUsageQuery],
}));

import { Gateway } from '../index';

// info API Key 样例
const apiKey = {
  keyId: 'k1',
  name: '生产 Key',
  rateLimitPerMinute: 60,
  createdAt: 1700000000,
  revoked: false,
};

// info 模型别名样例
const alias = {
  externalModel: 'gpt-4o',
  provider: 'openai',
  modelId: 'gpt-4o-2024',
  displayName: 'GPT-4o',
  enabled: true,
};

// info 消息提示 spy
let messageErrorSpy: jest.SpyInstance;
let messageSuccessSpy: jest.SpyInstance;

beforeEach(() => {
  jest.clearAllMocks();
  mockApiKeyList.mockResolvedValue({
    data: { success: true, keys: [apiKey] },
  });
  mockAliasList.mockResolvedValue({
    data: { success: true, aliases: [alias] },
  });
  mockApiKeyCreate.mockResolvedValue({
    data: {
      success: true,
      result: { keyId: 'k2', rawKey: 'raw-key-value', name: '新 Key' },
    },
  });
  mockApiKeyRevoke.mockResolvedValue({ data: { success: true } });
  mockAliasUpsert.mockResolvedValue({ data: { success: true } });
  mockAliasDelete.mockResolvedValue({ data: { success: true } });
  mockUsageQuery.mockResolvedValue({
    data: {
      success: true,
      summary: {
        totalRequests: 1,
        totalInputTokens: 2,
        totalOutputTokens: 3,
        totalTokens: 5,
      },
    },
  });
  messageErrorSpy = jest.spyOn(message, 'error');
  messageSuccessSpy = jest.spyOn(message, 'success');
});

afterEach(() => {
  messageErrorSpy.mockRestore();
  messageSuccessSpy.mockRestore();
});

describe('Gateway 宿主源回归', () => {
  it('初始化 loading 后展示宿主 API Key 与模型别名', async () => {
    const { container } = render(<Gateway />);

    expect(container.querySelector('.ant-spin')).not.toBeNull();
    expect(screen.queryByText('API 网关')).toBeNull();

    expect(await screen.findByText('生产 Key')).toBeInTheDocument();
    expect(screen.getByText('API 网关')).toBeInTheDocument();

    fireEvent.click(screen.getByText('模型别名'));
    expect(await screen.findByText('gpt-4o')).toBeInTheDocument();
  });

  it('加载失败时提示错误并结束 loading', async () => {
    mockApiKeyList.mockRejectedValueOnce(new Error('host down'));

    render(<Gateway />);

    await waitFor(() => {
      expect(messageErrorSpy).toHaveBeenCalledWith('加载网关数据失败');
    });
    expect(screen.getByText('API 网关')).toBeInTheDocument();
  });

  it('创建 API Key 走宿主创建接口并展示一次性明文', async () => {
    render(<Gateway />);
    await screen.findByText('生产 Key');

    fireEvent.click(screen.getByRole('button', { name: /创建 API Key/ }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('名称'), {
      target: { value: '新 Key' },
    });

    fireEvent.click(within(dialog).getByRole('button', { name: /创\s*建/ }));

    await waitFor(() => {
      expect(mockApiKeyCreate).toHaveBeenCalledWith({
        data: { name: '新 Key', rateLimitPerMinute: 60 },
      });
    });
    expect(await screen.findByText('raw-key-value')).toBeInTheDocument();
  });

  // info 全量并行下重表单页渲染 + 确认弹层链路耗时上浮，放宽至 15s（断言语义不变）
  it('删除模型别名走宿主删除接口并刷新列表', async () => {
    render(<Gateway />);
    await screen.findByText('生产 Key');

    fireEvent.click(screen.getByText('模型别名'));
    await screen.findByText('gpt-4o');

    fireEvent.click(screen.getByRole('button', { name: /删\s*除/ }));
    const confirmButton = await screen.findByRole('button', {
      name: /OK|确\s*定/,
    });
    fireEvent.click(confirmButton);

    await waitFor(() => {
      expect(mockAliasDelete).toHaveBeenCalledWith({
        data: { externalModel: 'gpt-4o' },
      });
    });
    expect(messageSuccessSpy).toHaveBeenCalledWith('别名已删除');
  }, 15000);

  it('吊销 API Key 走宿主吊销接口', async () => {
    render(<Gateway />);
    await screen.findByText('生产 Key');

    fireEvent.click(screen.getByRole('button', { name: /吊\s*销/ }));
    const confirmButton = await screen.findByRole('button', {
      name: /OK|确\s*定/,
    });
    fireEvent.click(confirmButton);

    await waitFor(() => {
      expect(mockApiKeyRevoke).toHaveBeenCalledWith({
        data: { keyId: 'k1' },
      });
    });
    expect(messageSuccessSpy).toHaveBeenCalledWith('API Key 已吊销');
  }, 15000);
});
