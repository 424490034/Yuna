// info useCodeCliCore / useToolPanelViewModel 契约测试
// info 用例 1：核心层强刷链（expandSignal 递增 → refreshConfigs + refreshProviders 同步触发）
// info 用例 2：视图模型隔离（同一 core 下不同 toolId 的协议过滤互不串扰）
import { act, renderHook, waitFor } from '@testing-library/react';
import { App } from 'antd';
import React from 'react';
import { I18nProvider } from '../../../i18n';
import type { CodeCliConfigs } from '../../../../../../../../../shared/types/codeCli';
import { CLI_API_GATEWAY_PROVIDER_ID } from '../../../../../../../../../shared/types/codeCli';
import type { ProviderAccount } from '../../../types/codeCli';
import { useCodeCliCore } from '../useCodeCliCore';
import { useToolPanelViewModel } from '../useToolPanelViewModel';

// info 配置存储 mock 返回值（refreshConfigs 供强刷链断言）
const mockRefreshConfigs = jest.fn();
// info 供应商账户 mock 返回值（refreshProviders 供强刷链断言）
const mockRefreshProviders = jest.fn();

// info 配置存储稳定空配置（引用稳定，避免核心层 effect 反复重启）
const stableConfigs: CodeCliConfigs = {};

// info Anthropic 协议供应商（claude-code 协议命中）
const anthropicAccount: ProviderAccount = {
  id: 'acct-anthropic',
  vendorId: 'anthropic',
  label: 'Anthropic 官方',
  authMode: 'api_key',
  apiProtocol: 'anthropic-messages',
  enabled: true,
  isDefault: false,
  createdAt: '',
  updatedAt: '',
};

// info OpenAI 兼容协议供应商（qwen-code 协议命中，claude-code 不命中）
const openaiAccount: ProviderAccount = {
  id: 'acct-openai',
  vendorId: 'openai',
  label: 'OpenAI 兼容',
  authMode: 'api_key',
  apiProtocol: 'openai-completions',
  enabled: true,
  isDefault: false,
  createdAt: '',
  updatedAt: '',
};

// info 供应商账户稳定列表（两种协议各一条，供协议过滤断言）
const stableAccounts: ProviderAccount[] = [anthropicAccount, openaiAccount];

// info mock Task 2 数据层（核心层仅消费这两个 hook 的返回面；引用保持稳定）
jest.mock('../useCodeCliSettings', () => ({
  useCodeCliSettings: () => ({
    configs: stableConfigs,
    refreshConfigs: mockRefreshConfigs,
    writeConfig: jest.fn(),
    clearConfig: jest.fn(),
  }),
}));

jest.mock('../useOpenClawProviderAccounts', () => ({
  useOpenClawProviderAccounts: () => ({
    accounts: stableAccounts,
    loading: false,
    refresh: mockRefreshProviders,
  }),
}));

// info 单点 mock ide 包 useRequest：全部 apis hooks 均经由它发请求，
// info jest 环境无 axios 引导（requestPromise 为 undefined 会崩溃），返回稳定空响应
jest.mock('../../../../../hooks/useRequest', () => ({
  useRequest: () => [
    { loading: false, data: undefined, requestBody: undefined },
    jest.fn(() => Promise.resolve({ data: undefined })),
    jest.fn(),
  ],
}));

// info AntdApp + I18nProvider 包裹（核心层 message 桥与视图模型文案依赖）
// info 文件为 .ts 扩展名，wrapper 用 createElement 构造（避免 JSX 语法）
const wrapper = ({ children }: { children: React.ReactNode }) =>
  React.createElement(App, null, React.createElement(I18nProvider, null, children));

describe('useCodeCliCore 强刷链', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('expandSignal 0→1 时 refreshConfigs 与 refreshProviders 各触发一次', async () => {
    const { rerender } = renderHook(
      ({ signal }: { signal: number }) => useCodeCliCore({ expandSignal: signal }),
      { initialProps: { signal: 0 }, wrapper },
    );

    // info 初始挂载不触发强刷（expandSignal 为 0 不进入强刷分支）
    expect(mockRefreshConfigs).not.toHaveBeenCalled();
    expect(mockRefreshProviders).not.toHaveBeenCalled();

    // info 展开信号递增：配置与供应商快照同步强刷
    rerender({ signal: 1 });

    await waitFor(() => {
      expect(mockRefreshConfigs).toHaveBeenCalledTimes(1);
    });
    await waitFor(() => {
      expect(mockRefreshProviders).toHaveBeenCalledTimes(1);
    });
  });
});

describe('useToolPanelViewModel 视图模型隔离', () => {
  // info 核心 handle（useCodeCliCore 真实实例，供两视图模型共享）
  let core: ReturnType<typeof useCodeCliCore>;

  beforeAll(() => {
    const rendered = renderHook(() => useCodeCliCore({ expandSignal: 0 }), { wrapper });
    core = rendered.result.current;
  });

  it('toolId=claude-code 与 toolId=qwen-code 的 supportedProviders 协议过滤互不串扰', async () => {
    // info 两个视图模型共享同一核心层实例（协议过滤各按 toolId 生效）
    const claude = renderHook(() => useToolPanelViewModel(core, { toolId: 'claude-code' }), {
      wrapper,
    });
    const qwen = renderHook(() => useToolPanelViewModel(core, { toolId: 'qwen-code' }), {
      wrapper,
    });

    // info 等待派生稳定一帧
    await act(async () => {
      await Promise.resolve();
    });

    // info claude 视图：网关虚拟条目 + anthropic 协议账户；openai 协议账户被协议过滤排除
    const claudeIds = claude.result.current.supportedProviders.map((p) => p.id);
    expect(claudeIds).toContain(CLI_API_GATEWAY_PROVIDER_ID);
    expect(claudeIds).toContain('acct-anthropic');
    expect(claudeIds).not.toContain('acct-openai');

    // info qwen 视图：网关虚拟条目 + openai 兼容协议账户；anthropic 协议账户被排除
    const qwenIds = qwen.result.current.supportedProviders.map((p) => p.id);
    expect(qwenIds).toContain(CLI_API_GATEWAY_PROVIDER_ID);
    expect(qwenIds).toContain('acct-openai');
    expect(qwenIds).not.toContain('acct-anthropic');

    // info 工具元信息按 toolId 独立派生
    expect(claude.result.current.activeMeta.id).toBe('claude-code');
    expect(qwen.result.current.activeMeta.id).toBe('qwen-code');
  });
});
