/**
 * SettingsCodeCliPanel.test — 编码 CLI 设置面板外壳契约测试
 * 覆盖：搜索过滤工具面板 / 首次展开懒挂载展开体并触发全局强刷 / 面板头状态标签 / 下载源设置入口开合
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import React from 'react';
import { MessageChannel as NodeMessageChannel } from 'worker_threads';
import { I18nProvider } from '../../../../i18n';
import type { CodeCliCore } from '../../../../hooks/codeCli/useCodeCliCore';
import type { ToolViewModel } from '../../../../hooks/codeCli/panel/toolViewModel.types';
import type { CliToolOption } from '../../../../hooks/codeCli/types';
import { SettingsCodeCliPanel } from '../SettingsCodeCliPanel';

// info MessageChannel polyfill（jsdom 未提供，antd 调度依赖）
if (typeof globalThis.MessageChannel === 'undefined') {
  globalThis.MessageChannel = NodeMessageChannel as unknown as typeof MessageChannel;
}

// info 核心层强刷 spy（展开信号驱动，断言外壳联动）
const mockRefreshConfigs = jest.fn();
const mockRefreshProviders = jest.fn();

// info 核心层测试替身（beforeEach 重建；仅外壳与折叠项消费的字段）
let mockCore: CodeCliCore;

// info mock 核心层 hook：展开信号 > 0 时触发强刷（与真实实现语义一致）
jest.mock('../../../../hooks/codeCli/useCodeCliCore', () => ({
  useCodeCliCore: (options: { expandSignal: number }) => {
    React.useEffect(() => {
      if (options.expandSignal > 0) {
        mockRefreshConfigs();
        mockRefreshProviders();
      }
    }, [options.expandSignal]);
    return mockCore;
  },
}));

// info mock 每工具视图模型（返回最小视图模型，仅展开体挂载验证所需）
jest.mock('../../../../hooks/codeCli/useToolPanelViewModel', () => ({
  useToolPanelViewModel: (core: CodeCliCore, options: { toolId: string }) =>
    ({
      activeMeta: { id: options.toolId, label: options.toolId, icon: null },
    }) as unknown as ToolViewModel,
}));

// info mock 展开体组件（渲染可定位标记，外壳测试不展开真实内部树）
jest.mock('../CodeCliToolPanelBody', () => ({
  CodeCliToolPanelBody: ({ vm }: { vm: ToolViewModel }) => (
    <div data-testid={`panel-body-${vm.activeMeta.id}`} />
  ),
}));

// info mock 自定义工具管理组件（全局区嵌入位占位验证）
jest.mock('../CustomToolManager', () => ({
  CustomToolManager: () => <div data-testid="custom-tool-manager" />,
}));

// info mock 下载源设置对话框（开合状态经 data-open 断言）
jest.mock('../dialogs/InstallSettingsDialog', () => ({
  InstallSettingsDialog: ({ open }: { open: boolean }) => (
    <div data-testid="install-settings-dialog" data-open={String(open)} />
  ),
}));

// info 测试工具清单（两个内置工具）
const MOCK_TOOLS: CliToolOption[] = [
  { value: 'claude-code', label: 'Claude Code', icon: () => null },
  { value: 'openai-codex', label: 'OpenAI Codex', icon: () => null },
];

// info 构建核心层替身（statuses 按用例覆盖）
function buildMockCore(): CodeCliCore {
  return {
    statuses: {
      'claude-code': { installed: true, current: '1.2.0', latest: '1.3.0', canUpgrade: true },
      'openai-codex': { installed: false, current: null, latest: null, canUpgrade: false },
    },
    sidebarTools: MOCK_TOOLS,
    providerSummaries: {},
    installingTools: new Set<string>(),
    upgradingTools: new Set<string>(),
    onCustomToolsChanged: jest.fn(),
  } as unknown as CodeCliCore;
}

// info 渲染辅助（I18nProvider 提供可见文案上下文）
function renderPanel() {
  return render(
    <I18nProvider>
      <SettingsCodeCliPanel />
    </I18nProvider>,
  );
}

describe('SettingsCodeCliPanel 编码 CLI 设置面板外壳', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCore = buildMockCore();
  });

  it('输入搜索词后仅保留命中的工具面板头', () => {
    renderPanel();
    expect(screen.getByText('Claude Code')).toBeInTheDocument();
    expect(screen.getByText('OpenAI Codex')).toBeInTheDocument();
    // info 输入搜索词 claude：仅 Claude Code 面板头可见
    fireEvent.change(screen.getByPlaceholderText('搜索工具'), { target: { value: 'claude' } });
    expect(screen.getByText('Claude Code')).toBeInTheDocument();
    expect(screen.queryByText('OpenAI Codex')).not.toBeInTheDocument();
  });

  it('供应商摘要命中时面板保留（label 不含搜索词）', () => {
    mockCore = { ...buildMockCore(), providerSummaries: { 'openai-codex': 'my-claude-proxy' } };
    renderPanel();
    fireEvent.change(screen.getByPlaceholderText('搜索工具'), { target: { value: 'claude' } });
    expect(screen.getByText('Claude Code')).toBeInTheDocument();
    expect(screen.getByText('OpenAI Codex')).toBeInTheDocument();
  });

  it('首次展开懒挂载展开体并触发全局强刷', async () => {
    renderPanel();
    expect(screen.queryByTestId('panel-body-claude-code')).not.toBeInTheDocument();
    // info 点击面板头展开（aria-expanded 按钮范式）
    fireEvent.click(screen.getByRole('button', { name: /Claude Code/ }));
    // info 展开体挂载
    await waitFor(() => {
      expect(screen.getByTestId('panel-body-claude-code')).toBeInTheDocument();
    });
    // info 展开驱动核心层强刷（配置 + 供应商）
    await waitFor(() => {
      expect(mockRefreshConfigs).toHaveBeenCalled();
      expect(mockRefreshProviders).toHaveBeenCalled();
    });
  });

  it('面板头状态标签按版本状态渲染', () => {
    renderPanel();
    // info claude-code 已安装且可升级
    const claudeHead = screen.getByRole('button', { name: /Claude Code/ });
    expect(claudeHead).toHaveTextContent('可升级');
    // info codex 未安装
    const codexHead = screen.getByRole('button', { name: /OpenAI Codex/ });
    expect(codexHead).toHaveTextContent('未安装');
  });

  it('收起面板不卸载已挂载展开体（懒挂载保持）', async () => {
    renderPanel();
    const head = screen.getByRole('button', { name: /Claude Code/ });
    fireEvent.click(head);
    await waitFor(() => {
      expect(screen.getByTestId('panel-body-claude-code')).toBeInTheDocument();
    });
    // info 再次点击收起（aria-expanded 翻转）
    fireEvent.click(head);
    expect(head).toHaveAttribute('aria-expanded', 'false');
    // info 懒挂载保持：展开体仍在文档中
    expect(screen.getByTestId('panel-body-claude-code')).toBeInTheDocument();
  });

  it('下载源设置入口打开对话框', () => {
    renderPanel();
    expect(screen.getByTestId('install-settings-dialog')).toHaveAttribute('data-open', 'false');
    // info 入口按钮可访问名含 antd 图标 aria-label 前缀，用正则匹配
    fireEvent.click(screen.getByRole('button', { name: /设置/ }));
    expect(screen.getByTestId('install-settings-dialog')).toHaveAttribute('data-open', 'true');
  });
});
