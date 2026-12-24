/**
 * BuiltinToolsPanel.test — 内置工具设置面板契约测试
 * 覆盖：卡片渲染与展开 / 网页搜索源卡片 / 编辑抽屉开合与表单提交
 */
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import React from 'react';
import { message } from 'antd';
import { MessageChannel as NodeMessageChannel } from 'worker_threads';
import { I18nProvider } from '../../../../../../../../agent-chat/src/i18n';
import type { WebSearchStoreConfig } from '../../../../../../../../agent-chat/src/apis/builtinTools';
import { WEB_SEARCH_CONFIG_CHANGED_EVENT } from '../../../../../../../../agent-chat/src/hooks/useWebSearchAvailability';
import { BuiltinToolsPanel } from '../../../../../../../../agent-chat/src/components/settings/tools/BuiltinToolsPanel';

// info MessageChannel polyfill（jsdom 未提供，antd 调度依赖）
if (typeof globalThis.MessageChannel === 'undefined') {
  globalThis.MessageChannel = NodeMessageChannel as unknown as typeof MessageChannel;
}

// info 放宽单测超时（与 nodeServer 并行定向运行时避免资源竞争超时）
jest.setTimeout(120000);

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

// info 网页搜索配置默认替身（jina 已配置 key、tavily 未配置）
const DEFAULT_WEB_SEARCH_CONFIG: WebSearchStoreConfig = {
  enabled: true,
  defaultSearchProvider: 'jina',
  defaultFetchProvider: 'jina-reader',
  providers: [
    { id: 'jina', name: 'Jina AI', type: 'search', apiKey: 'jina-key', baseUrl: 'https://s.jina.ai', enabled: true },
    { id: 'tavily', name: 'Tavily', type: 'search', apiKey: '', baseUrl: 'https://api.tavily.com', enabled: false },
  ],
};

// info 当前网页搜索配置替身（用例可切换为空对象或缺失）
let mockWebSearchConfig: WebSearchStoreConfig | undefined = DEFAULT_WEB_SEARCH_CONFIG;

// info MCP 列表替身（GitHub CLI 初始未连接）
const MOCK_MCP_LIST = {
  data: {
    data: {
      servers: [
        { id: 'builtin.github', name: 'github', builtinId: 'builtin.github', autoStart: false },
      ],
      runtimes: {
        'builtin.github': { status: 'disconnected', toolCount: 0 },
      },
    },
  },
};

// info 内置设置更新 mock（resolve undefined 模拟成功）
const mockUpdateSettings = jest.fn(() => Promise.resolve({} as never));
// info 网页搜索保存 mock
const mockSaveWebSearch = jest.fn(() => Promise.resolve({} as never));
// info 网页搜索连接测试 mock
const mockTestProvider = jest.fn(() => Promise.resolve({ data: { data: { ok: true, latencyMs: 12 } } } as never));
// info 内置设置重查 mock
const mockRefetchSettings = jest.fn(() => Promise.resolve({} as never));
// info 网页搜索重查 mock
const mockRefetchWebSearch = jest.fn(() => Promise.resolve({} as never));
// info MCP 列表重查 mock
const mockRefetchMcpList = jest.fn(() => Promise.resolve({} as never));
// info 内置 server 启停 mock
const mockSetEnabled = jest.fn(() => Promise.resolve({} as never));

// info mock API hooks（数据由替身提供，写操作转 mock 函数）
jest.mock('../../../../../../../../agent-chat/src/apis/builtinTools', () => ({
  useBuiltinMcpSettings: () => [{ data: MOCK_SETTINGS.data }, mockRefetchSettings],
  useUpdateBuiltinMcpSettings: () => [{}, mockUpdateSettings],
  useWebSearchConfigQuery: () => [{ data: { data: mockWebSearchConfig } }, mockRefetchWebSearch],
  useWebSearchConfigSave: () => [{}, mockSaveWebSearch],
  useWebSearchTestProvider: () => [{}, mockTestProvider],
  useMcpServerList: () => [{ data: MOCK_MCP_LIST.data }, mockRefetchMcpList],
  useBuiltinMcpSetEnabled: () => [{}, mockSetEnabled],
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
    // info 每个用例恢复默认搜索配置替身
    mockWebSearchConfig = {
      ...DEFAULT_WEB_SEARCH_CONFIG,
      providers: DEFAULT_WEB_SEARCH_CONFIG.providers.map((provider) => ({ ...provider })),
    };
  });

  it('渲染引导文案与网页搜索源卡片及全部内置工具卡片', () => {
    renderPanel();
    expect(screen.getByText('查看平台内置工具与各工具的配置项，点卡片展开详情，点「编辑」修改配置')).toBeInTheDocument();
    expect(screen.getByText('网页搜索源')).toBeInTheDocument();
    // info 抽样内置工具卡片
    expect(screen.getByText('网页抓取')).toBeInTheDocument();
    expect(screen.getByText('GitHub CLI')).toBeInTheDocument();
    expect(screen.getByText('文件系统')).toBeInTheDocument();
  });

  it('点卡片内联展开配置详情，再点收起', () => {
    renderPanel();
    // info 初始未展开：无编辑按钮
    expect(screen.queryAllByRole('button', { name: 'edit-builtin-card' })).toHaveLength(0);
    // info 展开网页抓取卡片
    fireEvent.click(screen.getByRole('button', { name: /^网页抓取/ }));
    // info 展开后展示配置字段（超时/内容长度/内网开关）
    expect(screen.getByText('请求超时（毫秒）')).toBeInTheDocument();
    expect(screen.getByText('最大内容长度（字节）')).toBeInTheDocument();
    expect(screen.getByText('允许访问内网地址')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'edit-builtin-card' })).toBeInTheDocument();
    // info 再点收起
    fireEvent.click(screen.getByRole('button', { name: /^网页抓取/ }));
    expect(screen.queryAllByRole('button', { name: 'edit-builtin-card' })).toHaveLength(0);
  });

  it('展开的编辑抽屉填写并提交后走内置设置更新通道', async () => {
    renderPanel();
    // info 展开记忆卡片并打开抽屉
    fireEvent.click(screen.getByRole('button', { name: /^记忆/ }));
    fireEvent.click(screen.getByRole('button', { name: 'edit-builtin-card' }));
    // info 抽屉表单出现（知识图谱文件路径输入框）
    const dialog = await screen.findByRole('dialog', {}, { timeout: 3000 });
    const input = within(dialog).getByLabelText('知识图谱文件路径') as HTMLInputElement;
    // info 修改路径并提交（antd Form 提交按钮，限定在抽屉内避免命中 Find 卡片保存按钮）
    fireEvent.change(input, { target: { value: 'D:\\memory\\graph.json' } });
    fireEvent.click(within(dialog).getByRole('button', { name: /^保\s?存$/ }));
    await waitFor(() => {
      expect(mockUpdateSettings).toHaveBeenCalledWith({
        data: { patch: { memory: { graphFilePath: 'D:\\memory\\graph.json' } } },
      });
    }, { timeout: 3000 });
    // info 保存成功后重查数据并关闭抽屉
    expect(mockRefetchSettings).toHaveBeenCalled();
  }, 120000);

  it('网页搜索源卡片展开并编辑提交后走搜索配置保存通道', async () => {
    renderPanel();
    // info 展开网页搜索源卡片（仅已配置 Key 的 Jina 出现在卡片内并脱敏展示）
    fireEvent.click(screen.getByRole('button', { name: /网页搜索源/ }));
    expect(screen.getByText('jin****')).toBeInTheDocument();
    // info 未配置 Key 的 Tavily 不占用卡片列表展示
    expect(screen.queryByText('Tavily')).not.toBeInTheDocument();
    // info 打开抽屉
    fireEvent.click(screen.getByRole('button', { name: 'edit-builtin-card' }));
    const dialog = await screen.findByRole('dialog', {}, { timeout: 3000 });
    // info 抽屉内为预设并集：库中未配置的 Tavily / DeepSeek / 智谱等搜索源同样可配置
    expect(within(dialog).getByText('Tavily')).toBeInTheDocument();
    expect(within(dialog).getByText('DeepSeek 搜索')).toBeInTheDocument();
    expect(within(dialog).getByText('智谱 AI')).toBeInTheDocument();
    // info 修改 Tavily key（输入框以 provider 名作为可访问名）
    const tavilyInput = within(dialog).getByLabelText('Tavily') as HTMLInputElement;
    fireEvent.change(tavilyInput, { target: { value: 'tavily-key' } });
    fireEvent.click(within(dialog).getByRole('button', { name: /^保\s?存$/ }));
    await waitFor(() => {
      expect(mockSaveWebSearch).toHaveBeenCalled();
    }, { timeout: 3000 });
    // info 提交体：tavily key 更新、jina 保持原值、缺失预设行自动补齐
    const savedCall = mockSaveWebSearch.mock.calls[0] as unknown[] | undefined;
    const savedBody = (savedCall?.[0] ?? {}) as unknown as {
      data: { providers: { id: string; apiKey: string; baseUrl: string }[] };
    };
    const tavily = savedBody.data.providers.find((p) => p.id === 'tavily');
    const jina = savedBody.data.providers.find((p) => p.id === 'jina');
    const deepseek = savedBody.data.providers.find((p) => p.id === 'deepseek');
    expect(tavily?.apiKey).toBe('tavily-key');
    expect(jina?.apiKey).toBe('jina-key');
    expect(deepseek?.apiKey).toBe('');
    expect(deepseek?.baseUrl).toBe('https://api.deepseek.com');
    expect(mockRefetchWebSearch).toHaveBeenCalled();
  }, 120000);

  it('网页搜索保存成功后外层卡片值与徽标立即更新且抽屉关闭', async () => {
    // info 初始无任何 Key（徽标未配置）
    mockWebSearchConfig = {
      enabled: true,
      defaultSearchProvider: 'jina',
      defaultFetchProvider: 'jina-reader',
      providers: [
        { id: 'jina', name: 'Jina AI', type: 'search', apiKey: '', baseUrl: 'https://s.jina.ai', enabled: true },
      ],
    };
    // info 重查挂起：验证保存后乐观值立即生效
    let resolveRefetch: () => void = () => undefined;
    mockRefetchWebSearch.mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          resolveRefetch = resolve;
        }) as never,
    );
    // info 监听全局配置变更事件
    const changed = jest.fn();
    window.addEventListener(WEB_SEARCH_CONFIG_CHANGED_EVENT, changed);
    renderPanel();
    const head = screen.getByRole('button', { name: /网页搜索源/ });
    expect(within(head).getByText('未配置')).toBeInTheDocument();
    // info 打开抽屉并填写 Jina Key 后保存
    fireEvent.click(head);
    fireEvent.click(screen.getByRole('button', { name: 'edit-builtin-card' }));
    const dialog = await screen.findByRole('dialog', {}, { timeout: 3000 });
    const jinaInput = within(dialog).getByLabelText('Jina AI') as HTMLInputElement;
    fireEvent.change(jinaInput, { target: { value: 'new-jina-key' } });
    fireEvent.click(within(dialog).getByRole('button', { name: /^保\s?存$/ }));
    await waitFor(() => expect(mockSaveWebSearch).toHaveBeenCalled());
    // info 徽标与脱敏值立即更新
    await waitFor(() => expect(within(head).getByText('已配置')).toBeInTheDocument());
    expect(screen.getByText('new****')).toBeInTheDocument();
    // info 抽屉立即关闭
    await waitFor(() => expect(screen.queryByLabelText('Jina AI')).not.toBeInTheDocument());
    // info 已派发全局配置变更事件
    expect(changed).toHaveBeenCalled();
    // info 重查返回服务端数据后仍保持新值
    const savedCall = mockSaveWebSearch.mock.calls[0] as unknown[] | undefined;
    mockWebSearchConfig = (savedCall?.[0] as { data: WebSearchStoreConfig }).data;
    resolveRefetch();
    await waitFor(() => expect(within(head).getByText('已配置')).toBeInTheDocument());
    window.removeEventListener(WEB_SEARCH_CONFIG_CHANGED_EVENT, changed);
  }, 120000);

  it('保存失败时提示错误并保留抽屉', async () => {    // info 保存失败替身
    mockSaveWebSearch.mockRejectedValueOnce(new Error('save failed') as never);
    // info 错误提示监听
    const errorSpy = jest.spyOn(message, 'error').mockImplementation(() => ({} as never));
    renderPanel();
    // info 展开网页搜索源并打开抽屉
    fireEvent.click(screen.getByRole('button', { name: /网页搜索源/ }));
    fireEvent.click(screen.getByRole('button', { name: 'edit-builtin-card' }));
    const dialog = await screen.findByRole('dialog', {}, { timeout: 3000 });
    const tavilyInput = within(dialog).getByLabelText('Tavily') as HTMLInputElement;
    fireEvent.change(tavilyInput, { target: { value: 'bad-key' } });
    fireEvent.click(within(dialog).getByRole('button', { name: /^保\s?存$/ }));
    // info 失败后提示且抽屉仍保留
    await waitFor(() => {
      expect(errorSpy).toHaveBeenCalledWith('保存失败，请稍后重试');
    }, { timeout: 3000 });
    expect(within(dialog).getByLabelText('Tavily')).toBeInTheDocument();
    errorSpy.mockRestore();
  }, 120000);

  it('GitHub CLI 启用开关调用真实启停接口并刷新运行态', async () => {
    renderPanel();
    // info 展开 GitHub CLI 卡片
    fireEvent.click(screen.getByRole('button', { name: /GitHub CLI/ }));
    const toggle = screen.getByRole('switch', { name: 'toggle-builtin-enabled-builtin.github' });
    expect(toggle).not.toBeChecked();
    fireEvent.click(toggle);
    await waitFor(() => {
      expect(mockSetEnabled).toHaveBeenCalledWith({
        data: { serverId: 'builtin.github', enabled: true },
      });
    }, { timeout: 3000 });
    expect(mockRefetchMcpList).toHaveBeenCalled();
  }, 120000);

  it('GitHub CLI 启用失败时在卡片内联提示后端文案且不重复弹窗，开关恢复可点', async () => {
    // info 后端返回的 gh 安装引导文案
    const backendMessage =
      'GitHub CLI（gh）未安装或不可用。请前往 https://cli.github.com/ 安装 gh CLI 并完成 gh auth login 后重启应用再试。';
    // info 启停接口拒绝，响应体携带后端 message
    mockSetEnabled.mockRejectedValueOnce({
      response: { data: { code: 'TOOL_ERROR', message: backendMessage } },
    } as never);
    // info 弹窗监听（全局拦截器负责弹窗，hook 不应重复调用）
    const errorSpy = jest.spyOn(message, 'error').mockImplementation(() => ({} as never));
    renderPanel();
    // info 展开 GitHub CLI 卡片并点击开关
    fireEvent.click(screen.getByRole('button', { name: /GitHub CLI/ }));
    fireEvent.click(screen.getByRole('switch', { name: 'toggle-builtin-enabled-builtin.github' }));
    // info 卡片内出现后端引导文案
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(backendMessage);
    }, { timeout: 3000 });
    // info hook 不再重复弹窗，仅保留内联提示
    expect(errorSpy).not.toHaveBeenCalled();
    // info 失败后开关回弹为关闭且恢复可点
    await waitFor(() => {
      const toggle = screen.getByRole('switch', { name: 'toggle-builtin-enabled-builtin.github' });
      expect(toggle).not.toBeChecked();
      expect(toggle).not.toBeDisabled();
    }, { timeout: 3000 });
    errorSpy.mockRestore();
  }, 120000);

  it('GitHub CLI 启用失败且响应体无文案时内联回退通用失败提示且不弹窗', async () => {
    // info 启停接口拒绝但不携带可读文案
    mockSetEnabled.mockRejectedValueOnce({ response: { data: {} } } as never);
    // info 弹窗监听（hook 不应再弹窗）
    const errorSpy = jest.spyOn(message, 'error').mockImplementation(() => ({} as never));
    renderPanel();
    fireEvent.click(screen.getByRole('button', { name: /GitHub CLI/ }));
    fireEvent.click(screen.getByRole('switch', { name: 'toggle-builtin-enabled-builtin.github' }));
    // info 内联回退到 i18n 通用启用失败文案
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent('启用失败，请稍后重试');
    }, { timeout: 3000 });
    expect(errorSpy).not.toHaveBeenCalled();
    // info 失败后开关回弹为关闭且恢复可点
    await waitFor(() => {
      const toggle = screen.getByRole('switch', { name: 'toggle-builtin-enabled-builtin.github' });
      expect(toggle).not.toBeChecked();
      expect(toggle).not.toBeDisabled();
    }, { timeout: 3000 });
    errorSpy.mockRestore();
  }, 120000);

  it('无配置项卡片展开后提示暂无可配置项且无编辑按钮', () => {
    renderPanel();
    fireEvent.click(screen.getByRole('button', { name: /GitHub CLI/ }));
    expect(screen.getByText('该工具暂无可配置项')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'edit-builtin-card' })).not.toBeInTheDocument();
  });
});
