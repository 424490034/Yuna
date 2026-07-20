// info AgentDetailDrawer 测试 — 验证抽屉渲染与各字段展示
import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { SubagentConfig } from '../../../../../../../../main/utils/aiRuntime/agents/subagents/types';

// info Mock Drawer 组件（避免依赖 useWindowWrapperConfigContext）
jest.mock('../../../../../../components/Drawer', () => ({
  Drawer: ({ children, open }: { children: React.ReactNode; open: boolean }) =>
    open ? <div data-testid="drawer">{children}</div> : null,
}));

import { AgentDetailDrawer } from '../AgentDetailDrawer';

// info 基础 mock agent
const mockAgent: SubagentConfig = {
  id: 'builtin:test-agent',
  name: '测试智能体',
  source: 'builtin',
  avatar: '🤖',
  systemPrompt: 'You are a test agent.',
  whenToCall: '当用户需要测试时',
  modelRef: 'gpt-4',
  disabledTools: ['tool_a', 'tool_b'],
  mcps: ['mcp_server_1'],
  callableAsSubagent: true,
  apiCallable: false,
  heartbeatEnabled: false,
  permissionMode: 'default',
};

// info 空工具的 mock agent
const mockAgentNoTools: SubagentConfig = {
  ...mockAgent,
  disabledTools: [],
  mcps: [],
  callableAsSubagent: false,
};

// info ResizeObserver polyfill（antd Descriptions 依赖）
beforeEach(() => {
  if (typeof window !== 'undefined' && !window.ResizeObserver) {
    window.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
  }
});

describe('AgentDetailDrawer', () => {
  it('当 agent 为 null 时渲染 null', () => {
    const { container } = render(
      <AgentDetailDrawer agent={null} open={true} onClose={jest.fn()} />,
    );
    expect(container.innerHTML).toBe('');
  });

  it('显示 agent 的基本信息', () => {
    render(
      <AgentDetailDrawer agent={mockAgent} open={true} onClose={jest.fn()} />,
    );

    expect(screen.getByText('builtin:test-agent')).toBeInTheDocument();
    expect(screen.getByText('测试智能体')).toBeInTheDocument();
    expect(screen.getByText('预置')).toBeInTheDocument();
    expect(screen.getByText('当用户需要测试时')).toBeInTheDocument();
    expect(screen.getByText('gpt-4')).toBeInTheDocument();
  });

  it('agent.source 为 custom 时显示"自定义"', () => {
    const customAgent = { ...mockAgent, source: 'custom' as const };
    render(
      <AgentDetailDrawer agent={customAgent} open={true} onClose={jest.fn()} />,
    );

    expect(screen.getByText('自定义')).toBeInTheDocument();
  });

  it('modelRef 为 null 时显示"继承主 Agent"', () => {
    const agentNoModel = { ...mockAgent, modelRef: null };
    render(
      <AgentDetailDrawer agent={agentNoModel} open={true} onClose={jest.fn()} />,
    );

    expect(screen.getByText('继承主 Agent')).toBeInTheDocument();
  });

  it('显示 disabledTools 列表（有工具时显示 Tag）', () => {
    render(
      <AgentDetailDrawer agent={mockAgent} open={true} onClose={jest.fn()} />,
    );

    expect(screen.getByText('tool_a')).toBeInTheDocument();
    expect(screen.getByText('tool_b')).toBeInTheDocument();
  });

  it('disabledTools 为空时显示"无限制"', () => {
    render(
      <AgentDetailDrawer agent={mockAgentNoTools} open={true} onClose={jest.fn()} />,
    );

    expect(screen.getByText('无限制')).toBeInTheDocument();
  });

  it('显示 mcps 列表（有 MCP 时显示 Tag）', () => {
    render(
      <AgentDetailDrawer agent={mockAgent} open={true} onClose={jest.fn()} />,
    );

    expect(screen.getByText('mcp_server_1')).toBeInTheDocument();
  });

  it('mcps 为空时显示"无"', () => {
    render(
      <AgentDetailDrawer agent={mockAgentNoTools} open={true} onClose={jest.fn()} />,
    );

    expect(screen.getByText('无')).toBeInTheDocument();
  });

  it('callableAsSubagent 为 true 时显示"是"', () => {
    render(
      <AgentDetailDrawer agent={mockAgent} open={true} onClose={jest.fn()} />,
    );

    expect(screen.getByText('是')).toBeInTheDocument();
  });

  it('callableAsSubagent 为 false 时显示"否"', () => {
    render(
      <AgentDetailDrawer agent={mockAgentNoTools} open={true} onClose={jest.fn()} />,
    );

    expect(screen.getByText('否')).toBeInTheDocument();
  });
});