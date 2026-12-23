/**
 * BuiltinToolsPanelEmptyConfig.test — 网页搜索配置损坏/缺失时的保存容错
 * 覆盖：库内配置为空对象、整份配置缺失两种场景
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import React from 'react';
import { MessageChannel as NodeMessageChannel } from 'worker_threads';
import { I18nProvider } from '../../../../../../../../agent-chat/src/i18n';
import type { WebSearchStoreConfig } from '../../../../../../../../agent-chat/src/apis/builtinTools';
import { BuiltinToolsPanel } from '../../../../../../../../agent-chat/src/components/settings/tools/BuiltinToolsPanel';

// info MessageChannel polyfill（jsdom 未提供，antd 调度依赖）
if (typeof globalThis.MessageChannel === 'undefined') {
  globalThis.MessageChannel = NodeMessageChannel as unknown as typeof MessageChannel;
}

// info 放宽单测超时（与 nodeServer 并行定向运行时避免资源竞争超时）
jest.setTimeout(120000);

// info 当前网页搜索配置替身（用例可切换为空对象或缺失）
let mockWebSearchConfig: WebSearchStoreConfig | undefined;

// info 网页搜索保存 mock
const mockSaveWebSearch = jest.fn(() => Promise.resolve({} as never));
// info 网页搜索重查 mock
const mockRefetchWebSearch = jest.fn(() => Promise.resolve({} as never));
// info 内置设置重查 mock
const mockRefetchSettings = jest.fn(() => Promise.resolve({} as never));

// info mock API hooks（仅提供面板渲染所需最小数据）
jest.mock('../../../../../../../../agent-chat/src/apis/builtinTools', () => ({
  useBuiltinMcpSettings: () => [{ data: { data: {} } }, mockRefetchSettings],
  useUpdateBuiltinMcpSettings: () => [{}, jest.fn(() => Promise.resolve({} as never))],
  useWebSearchConfigQuery: () => [{ data: { data: mockWebSearchConfig } }, mockRefetchWebSearch],
  useWebSearchConfigSave: () => [{}, mockSaveWebSearch],
  useWebSearchTestProvider: () => [{}, jest.fn(() => Promise.resolve({} as never))],
  useMcpServerList: () => [
    { data: { data: { servers: [], runtimes: {} } } },
    jest.fn(() => Promise.resolve({} as never)),
  ],
  useBuiltinMcpSetEnabled: () => [{}, jest.fn(() => Promise.resolve({} as never))],
}));

// info 渲染辅助（I18nProvider 提供可见文案上下文）
function renderPanel() {
  return render(
    <I18nProvider>
      <BuiltinToolsPanel />
    </I18nProvider>,
  );
}

// info 打开网页搜索编辑抽屉并提交 Tavily key（调用前卡片需已展开）
async function submitTavilyKey(key: string): Promise<void> {
  fireEvent.click(screen.getByRole('button', { name: 'edit-builtin-card' }));
  const tavilyInput = await screen.findByLabelText('Tavily', {}, { timeout: 3000 });
  fireEvent.change(tavilyInput, { target: { value: key } });
  const saveButtons = screen.getAllByRole('button', { name: /保 ?存/ });
  fireEvent.click(saveButtons[saveButtons.length - 1]);
  await waitFor(() => {
    expect(mockSaveWebSearch).toHaveBeenCalled();
  }, { timeout: 3000 });
}

// info 读取最近一次保存请求体
function lastSavedConfig(): WebSearchStoreConfig {
  const calls = mockSaveWebSearch.mock.calls as unknown[][];
  const last = calls[calls.length - 1]?.[0] as { data: WebSearchStoreConfig } | undefined;
  return last?.data as WebSearchStoreConfig;
}

describe('BuiltinToolsPanel 网页搜索配置容错', () => {
  // info 每个用例重置替身与调用记录
  beforeEach(() => {
    jest.clearAllMocks();
    mockWebSearchConfig = undefined;
  });

  // info 空对象配置可正常渲染并保存
  it('库内配置为空对象时仍可渲染并保存补齐预设行', async () => {
    mockWebSearchConfig = {} as WebSearchStoreConfig;
    renderPanel();
    // info 展开卡片不应因缺 providers 崩溃，且未配置源不展示
    fireEvent.click(screen.getByRole('button', { name: /网页搜索源/ }));
    expect(screen.queryByText('DeepSeek 搜索')).not.toBeInTheDocument();
    expect(screen.getByText(/尚未配置可用的搜索源/)).toBeInTheDocument();
    await submitTavilyKey('tavily-empty');
    const saved = lastSavedConfig();
    expect(saved.enabled).toBe(true);
    expect(saved.defaultSearchProvider).toBe('jina');
    expect(saved.defaultFetchProvider).toBe('jina-reader');
    expect(saved.providers.find((provider) => provider.id === 'tavily')?.apiKey).toBe('tavily-empty');
    expect(saved.providers.find((provider) => provider.id === 'deepseek')).toBeTruthy();
    expect(mockRefetchWebSearch).toHaveBeenCalled();
  }, 120000);

  // info 已配置 Key 的搜索源才在展开区展示
  it('展开时仅展示已配置 Key 的搜索源', () => {
    mockWebSearchConfig = {
      enabled: true,
      defaultSearchProvider: 'tavily',
      defaultFetchProvider: 'jina-reader',
      providers: [
        {
          id: 'tavily',
          name: 'Tavily',
          type: 'search',
          apiKey: 'configured-key',
          baseUrl: '',
          enabled: true,
        },
      ],
    };
    renderPanel();
    fireEvent.click(screen.getByRole('button', { name: /网页搜索源/ }));
    expect(screen.getByText('Tavily')).toBeInTheDocument();
    expect(screen.queryByText(/尚未配置可用的搜索源/)).not.toBeInTheDocument();
  });

  // info 整份配置缺失时用默认骨架保存
  it('整份配置缺失时用默认骨架保存', async () => {
    renderPanel();
    fireEvent.click(screen.getByRole('button', { name: /网页搜索源/ }));
    expect(screen.queryByText('DeepSeek 搜索')).not.toBeInTheDocument();
    await submitTavilyKey('tavily-missing');
    const saved = lastSavedConfig();
    expect(saved.enabled).toBe(true);
    expect(saved.defaultSearchProvider).toBe('jina');
    expect(saved.defaultFetchProvider).toBe('jina-reader');
    expect(saved.providers.find((provider) => provider.id === 'tavily')?.apiKey).toBe('tavily-missing');
    expect(saved.providers.find((provider) => provider.id === 'deepseek')?.baseUrl).toBe(
      'https://api.deepseek.com',
    );
    expect(mockRefetchWebSearch).toHaveBeenCalled();
  }, 120000);
});
