/**
 * SettingsCodeCliPanel.test — 编码 CLI 设置面板外壳契约测试
 * 覆盖：搜索过滤工具面板 / 首次展开懒挂载展开体并触发全局强刷 / 面板头状态标签 / 下载源设置入口开合
 */
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import React from 'react';
import { MessageChannel as NodeMessageChannel } from 'worker_threads';
import { I18nProvider } from '../../../../../../../../agent-chat/src/i18n';
import type { ToolViewModel } from '../../../../../../../../agent-chat/src/hooks/codeCli/panel/toolViewModel.types';
import type { CliToolOption, VersionStatus } from '../../../../../../../../agent-chat/src/hooks/codeCli/types';
import { SettingsCodeCliPanel } from '../../../../../../../../agent-chat/src/components/settings/codeCli/SettingsCodeCliPanel';

// info MessageChannel polyfill（jsdom 未提供，antd 调度依赖）
if (typeof globalThis.MessageChannel === 'undefined') {
  globalThis.MessageChannel = NodeMessageChannel as unknown as typeof MessageChannel;
}

// info 全局强刷 spy（展开信号驱动，断言外壳联动）
const mockRefreshConfigs = jest.fn();
const mockRefreshProviders = jest.fn();

// info 面板头状态切片（beforeEach 重建）
let mockStatuses: Record<string, VersionStatus>;
// info 供应商摘要（用例可覆盖）
let mockSummaries: Record<string, string>;
// info 侧栏工具清单
const MOCK_TOOLS: CliToolOption[] = [
  { value: 'claude-code', label: 'Claude Code', icon: () => null },
  { value: 'openai-codex', label: 'OpenAI Codex', icon: () => null },
];

// info mock 核心层 Provider：展开信号 > 0 时触发强刷（与真实实现语义一致）
jest.mock('../../../../../../../../agent-chat/src/hooks/codeCli/store/CodeCliCoreProvider', () => ({
  CodeCliCoreProvider: ({
    expandSignal,
    children,
  }: {
    expandSignal: number;
    children: React.ReactNode;
  }) => {
    React.useEffect(() => {
      if (expandSignal > 0) {
        mockRefreshConfigs();
        mockRefreshProviders();
      }
    }, [expandSignal]);
    return <>{children}</>;
  },
}));

// info mock store 切片选择器（外壳/折叠项消费面）
jest.mock('../../../../../../../../agent-chat/src/hooks/codeCli/store/codeCliStoreHooks', () => ({
  useCodeCliActions: () => ({ onCustomToolsChanged: jest.fn() }),
  useCodeCliSidebarTools: () => MOCK_TOOLS,
  useCodeCliProviderSummaries: () => mockSummaries,
  useCodeCliToolBusy: () => ({ installing: false, upgrading: false }),
  useCodeCliToolStatus: (toolId: string) => mockStatuses[toolId],
}));

// info mock 每工具视图模型（返回最小视图模型，仅展开体挂载验证所需）
jest.mock('../../../../../../../../agent-chat/src/hooks/codeCli/useToolPanelViewModel', () => ({
  useToolPanelViewModel: (toolId: string) =>
    ({
      activeMeta: { id: toolId, label: toolId, icon: null },
    }) as unknown as ToolViewModel,
}));

// info mock 展开体组件（外壳测试不展开真实内部树）
jest.mock('../../../../../../../../agent-chat/src/components/settings/codeCli/CodeCliToolPanelBody', () => ({
  CodeCliToolPanelBody: ({ vm }: { vm: ToolViewModel }) => (
    <div data-testid={`panel-body-${vm.activeMeta.id}`} />
  ),
}));

// info mock 自定义工具管理组件
jest.mock('../../../../../../../../agent-chat/src/components/settings/codeCli/CustomToolManager', () => ({
  CustomToolManager: () => <div data-testid="custom-tool-manager" />,
}));

// info mock 下载源设置对话框
jest.mock('../../../../../../../../agent-chat/src/components/settings/codeCli/dialogs/InstallSettingsDialog', () => ({
  InstallSettingsDialog: ({ open }: { open: boolean }) => (
    <div data-testid="install-settings-dialog" data-open={String(open)} />
  ),
}));

// info 渲染辅助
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
    mockSummaries = {};
    mockStatuses = {
      'claude-code': { installed: true, current: '1.2.0', latest: '1.3.0', canUpgrade: true },
      'openai-codex': { installed: false, current: null, latest: null, canUpgrade: false },
    };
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
    mockSummaries = { 'openai-codex': 'my-claude-proxy' };
    renderPanel();
    fireEvent.change(screen.getByPlaceholderText('搜索工具'), { target: { value: 'claude' } });
    expect(screen.getByText('Claude Code')).toBeInTheDocument();
    expect(screen.getByText('OpenAI Codex')).toBeInTheDocument();
  });

  it('首次展开懒挂载展开体并触发全局强刷', async () => {
    renderPanel();
    expect(screen.queryByTestId('panel-body-claude-code')).not.toBeInTheDocument();
    // info 点击面板头展开
    fireEvent.click(screen.getByRole('button', { name: /Claude Code/ }));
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
    const claudeHead = screen.getByRole('button', { name: /Claude Code/ });
    expect(claudeHead).toHaveTextContent('可升级');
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
    // info 再次点击收起
    fireEvent.click(head);
    expect(head).toHaveAttribute('aria-expanded', 'false');
    // info 懒挂载保持：展开体仍在文档中
    expect(screen.getByTestId('panel-body-claude-code')).toBeInTheDocument();
  });

  it('下载源设置入口打开对话框', () => {
    renderPanel();
    expect(screen.getByTestId('install-settings-dialog')).toHaveAttribute('data-open', 'false');
    fireEvent.click(screen.getByRole('button', { name: /设置/ }));
    expect(screen.getByTestId('install-settings-dialog')).toHaveAttribute('data-open', 'true');
  });
});
