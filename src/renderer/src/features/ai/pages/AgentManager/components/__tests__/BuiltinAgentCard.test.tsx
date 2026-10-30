// info BuiltinAgentCard 测试 — 验证卡片渲染与交互事件
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { SubagentConfig } from '../../../../../../../../main/utils/aiRuntime/agents/subagents/types';

import { BuiltinAgentCard } from '../BuiltinAgentCard';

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
  mcps: [],
  callableAsSubagent: true,
  apiCallable: false,
  heartbeatEnabled: false,
  permissionMode: 'default',
};

// info ResizeObserver polyfill
beforeEach(() => {
  if (typeof window !== 'undefined' && !window.ResizeObserver) {
    window.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
  }
});

describe('BuiltinAgentCard', () => {
  it('渲染 agent 名称、ID、whenToCall', () => {
    render(
      <BuiltinAgentCard
        agent={mockAgent}
        onEdit={jest.fn()}
        onShowDetail={jest.fn()}
        onChat={jest.fn()}
      />,
    );

    expect(screen.getByText('测试智能体')).toBeInTheDocument();
    expect(screen.getByText('builtin:test-agent')).toBeInTheDocument();
    expect(screen.getByText('当用户需要测试时')).toBeInTheDocument();
  });

  it('显示 disabledTools.length 数量', () => {
    render(
      <BuiltinAgentCard
        agent={mockAgent}
        onEdit={jest.fn()}
        onShowDetail={jest.fn()}
        onChat={jest.fn()}
      />,
    );

    expect(screen.getByText('禁用工具：2 个')).toBeInTheDocument();
  });

  it('disabledTools 为空时显示 0 个', () => {
    const agentNoTools = { ...mockAgent, disabledTools: [] };
    render(
      <BuiltinAgentCard
        agent={agentNoTools}
        onEdit={jest.fn()}
        onShowDetail={jest.fn()}
        onChat={jest.fn()}
      />,
    );

    expect(screen.getByText('禁用工具：0 个')).toBeInTheDocument();
  });

  it('callableAsSubagent 为 true 时显示"子"标签', () => {
    render(
      <BuiltinAgentCard
        agent={mockAgent}
        onEdit={jest.fn()}
        onShowDetail={jest.fn()}
        onChat={jest.fn()}
      />,
    );

    expect(screen.getByText('子')).toBeInTheDocument();
  });

  it('callableAsSubagent 为 false 时不显示"子"标签', () => {
    const agentNotCallable = { ...mockAgent, callableAsSubagent: false };
    render(
      <BuiltinAgentCard
        agent={agentNotCallable}
        onEdit={jest.fn()}
        onShowDetail={jest.fn()}
        onChat={jest.fn()}
      />,
    );

    expect(screen.queryByText('子')).not.toBeInTheDocument();
  });

  it('显示 avatar 表情', () => {
    render(
      <BuiltinAgentCard
        agent={mockAgent}
        onEdit={jest.fn()}
        onShowDetail={jest.fn()}
        onChat={jest.fn()}
      />,
    );

    expect(screen.getByText('🤖')).toBeInTheDocument();
  });

  it('avatar 为空时显示默认表情', () => {
    const agentNoAvatar = { ...mockAgent, avatar: '' };
    render(
      <BuiltinAgentCard
        agent={agentNoAvatar}
        onEdit={jest.fn()}
        onShowDetail={jest.fn()}
        onChat={jest.fn()}
      />,
    );

    expect(screen.getByText('🤖')).toBeInTheDocument();
  });

  it('点击"详情"按钮触发 onShowDetail', () => {
    const onShowDetail = jest.fn();
    render(
      <BuiltinAgentCard
        agent={mockAgent}
        onEdit={jest.fn()}
        onShowDetail={onShowDetail}
        onChat={jest.fn()}
      />,
    );

    fireEvent.click(screen.getByText('详情'));
    expect(onShowDetail).toHaveBeenCalledTimes(1);
    expect(onShowDetail).toHaveBeenCalledWith(mockAgent);
  });

  it('enabled=false 时展示已停用标签', () => {
    render(
      <BuiltinAgentCard
        agent={{ ...mockAgent, enabled: false }}
        onEdit={jest.fn()}
        onShowDetail={jest.fn()}
        onChat={jest.fn()}
      />,
    );

    expect(screen.getByText('已停用')).toBeInTheDocument();
  });

  it('点击启停开关触发 onToggleEnabled', async () => {
    const onToggleEnabled = jest.fn(async () => undefined);
    render(
      <BuiltinAgentCard
        agent={mockAgent}
        onEdit={jest.fn()}
        onShowDetail={jest.fn()}
        onChat={jest.fn()}
        onToggleEnabled={onToggleEnabled}
      />,
    );

    fireEvent.click(screen.getByRole('switch'));
    await waitFor(() =>
      expect(onToggleEnabled).toHaveBeenCalledWith('builtin:test-agent', false),
    );
  });

  it('点击"编辑"按钮触发 onEdit', () => {
    const onEdit = jest.fn();
    render(
      <BuiltinAgentCard
        agent={mockAgent}
        onEdit={onEdit}
        onShowDetail={jest.fn()}
        onChat={jest.fn()}
      />,
    );

    // info 使用 getByRole + 函数匹配器处理 antd 按纽中文渲染的空格问题
    const editBtn = screen.getByRole('button', { name: (name) => name.includes('编辑') || name.includes('编 辑') });
    fireEvent.click(editBtn);
    expect(onEdit).toHaveBeenCalledTimes(1);
    expect(onEdit).toHaveBeenCalledWith(mockAgent);
  });
});