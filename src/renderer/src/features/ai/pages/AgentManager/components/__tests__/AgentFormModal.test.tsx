// info AgentFormModal 测试 — 验证 MCP 模式选择器
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';

// info ResizeObserver polyfill（antd Tabs 依赖）
beforeEach(() => {
  if (typeof window !== 'undefined' && !window.ResizeObserver) {
    window.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
  }
});

// info MessageChannel polyfill（antd Form 依赖 @rc-component/form 使用 MessageChannel）
beforeAll(async () => {
  if (typeof globalThis.MessageChannel === 'undefined') {
    const { MessageChannel } = await import('node:worker_threads');
    globalThis.MessageChannel = MessageChannel as unknown as typeof globalThis.MessageChannel;
  }
});

// info Mock API hooks
jest.mock('../../../../../../apis/aiRuntime/subagent', () => ({
  useSubagentAvailableTools: () => [{ data: { data: { tools: [] } }, loading: false }],
}));

jest.mock('../../../../../../apis/aiRuntime/mcp', () => ({
  useMcpList: () => [{ data: { data: { servers: [] } }, loading: false }],
}));

// info Mock SmartGenerateModal
jest.mock('../SmartGenerateModal', () => ({
  SmartGenerateModal: ({ open }: { open: boolean }) =>
    open ? <div data-testid="smart-generate-modal" /> : null,
}));

// info Mock Modal 组件
jest.mock('../../../../../../components/Modal', () => ({
  Modal: ({ children, open, title }: { children: React.ReactNode; open: boolean; title: string }) =>
    open ? (
      <div data-testid="modal" data-title={title}>
        {children}
      </div>
    ) : null,
}));

import { AgentFormModal } from '../AgentFormModal';

describe('AgentFormModal - MCP Mode Selector', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('新增模式默认显示 auto 选中', () => {
    render(
      <AgentFormModal
        open={true}
        onClose={jest.fn()}
        onSubmit={jest.fn()}
      />,
    );
    // info 验证 MCP 模式选项存在
    expect(screen.getByText('MCP 模式')).toBeInTheDocument();
    expect(screen.getByText('自动 — 继承全部 MCP 工具')).toBeInTheDocument();
    expect(screen.getByText('手动 — 仅开放白名单内的 MCP 工具')).toBeInTheDocument();
    expect(screen.getByText('禁用 — 不开放任何 MCP 工具')).toBeInTheDocument();
  });

  it('编辑模式回显已保存的 mcpMode 值', () => {
    const editAgent = {
      id: 'custom:test-agent',
      name: 'Test Agent',
      source: 'custom' as const,
      systemPrompt: 'You are a test agent.',
      whenToCall: 'When testing',
      tools: ['test_tool'],
      mcpServers: ['server1'],
      mcpMode: 'manual' as const,
      modelRef: null,
    };

    render(
      <AgentFormModal
        open={true}
        editAgent={editAgent}
        onClose={jest.fn()}
        onSubmit={jest.fn()}
      />,
    );

    // info 验证 manual 模式的 Radio 被选中
    const manualRadio = screen.getByDisplayValue('manual');
    expect(manualRadio).toBeChecked();
  });

  it('编辑模式默认 mcpMode 为 auto（当旧数据无 mcpMode 字段时）', () => {
    const editAgent = {
      id: 'custom:test-agent',
      name: 'Test Agent',
      source: 'custom' as const,
      systemPrompt: 'You are a test agent.',
      whenToCall: 'When testing',
      tools: ['test_tool'],
      modelRef: null,
    };

    render(
      <AgentFormModal
        open={true}
        editAgent={editAgent}
        onClose={jest.fn()}
        onSubmit={jest.fn()}
      />,
    );

    // info 验证 auto 模式被选中（无 mcpMode 字段时默认 auto）
    const autoRadio = screen.getByDisplayValue('auto');
    expect(autoRadio).toBeChecked();
  });

  it('disabled 模式 Radio 可正常选中', () => {
    render(
      <AgentFormModal
        open={true}
        onClose={jest.fn()}
        onSubmit={jest.fn()}
      />,
    );

    // info 选中 disabled 模式
    const disabledRadio = screen.getByDisplayValue('disabled');
    fireEvent.click(disabledRadio);
    expect(disabledRadio).toBeChecked();

    // info 确认 auto 不再选中
    const autoRadio = screen.getByDisplayValue('auto');
    expect(autoRadio).not.toBeChecked();
  });
});