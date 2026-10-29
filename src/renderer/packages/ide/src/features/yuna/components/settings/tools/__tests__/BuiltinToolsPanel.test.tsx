/**
 * BuiltinToolsPanel.test — 内置工具设置面板契约测试
 * 覆盖：卡片渲染与展开 / 网页搜索源卡片 / 编辑抽屉开合与表单提交
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import React from 'react';
import { MessageChannel as NodeMessageChannel } from 'worker_threads';
import { I18nProvider } from '../../../../i18n';
import { BuiltinToolsPanel } from '../BuiltinToolsPanel';

// info MessageChannel polyfill（jsdom 未提供，antd 调度依赖）
if (typeof globalThis.MessageChannel === 'undefined') {
  globalThis.MessageChannel = NodeMessageChannel as unknown as typeof MessageChannel;
}

// info 内置设置查询替身数据（含 brave/dify/滴滴/fetch/memory/filesystem 配置）
const MOCK_SETTINGS = {
  data: {
    data: {
      braveSearch: { apiKey: 'brave-key-123' },
      difyKnowledge: { apiKey: '', apiHost: 'https://dify.example.com' },
      didiMcp: { apiKey: '' },
      fetch: { timeoutMs: 30000, maxContentLength: 5242880, allowPrivateNetwork: false },
      memory: { graphFilePath: '' },
      filesystem: { allowedRoots: ['C:\\a', 'C:\\b'] },
    },
  },
};

// info 网页搜索配置替身（jina 已配置 key、tavily 未配置）
const MOCK_WEB_SEARCH = {
  data: {
    data: {
      enabled: true,
      defaultSearchProvider: 'jina',
      defaultFetchProvider: 'jina-reader',
      providers: [
        { id: 'jina', name: 'Jina AI', type: 'search', apiKey: 'jina-key', baseUrl: 'https://s.jina.ai', enabled: true },
        { id: 'tavily', name: 'Tavily', type: 'search', apiKey: '', baseUrl: 'https://api.tavily.com', enabled: false },
      ],
    },
  },
};

// info 内置设置更新 mock（resolve undefined 模拟成功）
const mockUpdateSettings = jest.fn(() => Promise.resolve({} as never));
// info 网页搜索保存 mock
const mockSaveWebSearch = jest.fn(() => Promise.resolve({} as never));
// info 内置设置重查 mock
const mockRefetchSettings = jest.fn(() => Promise.resolve({} as never));
// info 网页搜索重查 mock
const mockRefetchWebSearch = jest.fn(() => Promise.resolve({} as never));

// info mock API hooks（数据由替身提供，写操作转 mock 函数）
jest.mock('../../../../apis/builtinTools', () => ({
  useBuiltinMcpSettings: () => [{ data: MOCK_SETTINGS.data }, mockRefetchSettings],
  useUpdateBuiltinMcpSettings: () => [{}, mockUpdateSettings],
  useWebSearchConfigQuery: () => [{ data: MOCK_WEB_SEARCH.data }, mockRefetchWebSearch],
  useWebSearchConfigSave: () => [{}, mockSaveWebSearch],
}));

// info 渲染辅助（I18nProvider 提供可见文案上下文）
function renderPanel() {
  return render(
    <I18nProvider>
      <BuiltinToolsPanel />
    </I18nProvider>,
  );
}

describe('BuiltinToolsPanel 内置工具设置面板', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('渲染引导文案与网页搜索源卡片及全部内置工具卡片', () => {
    renderPanel();
    expect(screen.getByText('查看平台内置工具与各工具的配置项，点卡片展开详情，点「编辑」修改配置')).toBeInTheDocument();
    expect(screen.getByText('网页搜索源')).toBeInTheDocument();
    // info 抽样内置工具卡片
    expect(screen.getByText('Brave 搜索')).toBeInTheDocument();
    expect(screen.getByText('GitHub CLI')).toBeInTheDocument();
    expect(screen.getByText('文件系统')).toBeInTheDocument();
  });

  it('点卡片内联展开配置详情，再点收起', () => {
    renderPanel();
    // info 初始未展开：无编辑按钮
    expect(screen.queryAllByRole('button', { name: 'edit-builtin-card' })).toHaveLength(0);
    // info 展开 Brave 搜索卡片
    fireEvent.click(screen.getByRole('button', { name: /Brave 搜索/ }));
    // info 展开 API Key（脱敏展示）
    expect(screen.getByText('bra****')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'edit-builtin-card' })).toBeInTheDocument();
    // info 再点收起
    fireEvent.click(screen.getByRole('button', { name: /Brave 搜索/ }));
    expect(screen.queryAllByRole('button', { name: 'edit-builtin-card' })).toHaveLength(0);
  });

  it('展开的编辑抽屉填写并提交后走内置设置更新通道', async () => {
    renderPanel();
    // info 展开 Brave 搜索卡片并打开抽屉
    fireEvent.click(screen.getByRole('button', { name: /Brave 搜索/ }));
    fireEvent.click(screen.getByRole('button', { name: 'edit-builtin-card' }));
    // info 抽屉表单出现（API Key 输入框，用 findAll 兼容卡片+抽屉同名标签）
    const inputs = await screen.findAllByLabelText('API Key', {}, { timeout: 3000 });
    expect(inputs.length).toBeGreaterThan(0);
    // info 修改 key 并提交（antd Form 提交按钮）
    const input = inputs[inputs.length - 1] as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'new-key' } });
    fireEvent.click(screen.getByRole('button', { name: /保 ?存/ }));
    await waitFor(() => {
      expect(mockUpdateSettings).toHaveBeenCalledWith({ data: { patch: { braveSearch: { apiKey: 'new-key' } } } });
    }, { timeout: 3000 });
    // info 保存成功后重查数据并关闭抽屉
    expect(mockRefetchSettings).toHaveBeenCalled();
  }, 15000);

  it('网页搜索源卡片展开并编辑提交后走搜索配置保存通道', async () => {
    renderPanel();
    // info 展开网页搜索源卡片（Jina 已配置 key 脱敏展示）
    fireEvent.click(screen.getByRole('button', { name: /网页搜索源/ }));
    expect(screen.getByText('jin****')).toBeInTheDocument();
    expect(screen.getByText('Tavily')).toBeInTheDocument();
    // info 打开抽屉并修改 Tavily key
    fireEvent.click(screen.getByRole('button', { name: 'edit-builtin-card' }));
    // info 抽屉表单出现（Tavily 输入框以 label 定位）
    const tavilyInput = await screen.findByLabelText('Tavily', {}, { timeout: 3000 });
    fireEvent.change(tavilyInput, { target: { value: 'tavily-key' } });
    fireEvent.click(screen.getByRole('button', { name: /保 ?存/ }));
    await waitFor(() => {
      expect(mockSaveWebSearch).toHaveBeenCalled();
    }, { timeout: 3000 });
    // info 提交体：tavily key 更新、jina 保持原值
    const savedCall = mockSaveWebSearch.mock.calls[0] as unknown[] | undefined;
    const savedBody = (savedCall?.[0] ?? {}) as unknown as {
      data: { providers: { id: string; apiKey: string }[] };
    };
    const tavily = savedBody.data.providers.find((p) => p.id === 'tavily');
    const jina = savedBody.data.providers.find((p) => p.id === 'jina');
    expect(tavily?.apiKey).toBe('tavily-key');
    expect(jina?.apiKey).toBe('jina-key');
    expect(mockRefetchWebSearch).toHaveBeenCalled();
  }, 15000);

  it('无配置项卡片展开后提示暂无可配置项且无编辑按钮', () => {
    renderPanel();
    fireEvent.click(screen.getByRole('button', { name: /GitHub CLI/ }));
    expect(screen.getByText('该工具暂无可配置项')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'edit-builtin-card' })).not.toBeInTheDocument();
  });
});
