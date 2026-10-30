// info CustomAgentCard 测试 — 验证卡片渲染与交互事件
import React from 'react';
import { act, render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { SubagentConfig } from '../../../../../../../../main/utils/aiRuntime/agents/subagents/types';

import { CustomAgentCard } from '../CustomAgentCard';

// info 基础 mock agent
const mockAgent: SubagentConfig = {
  id: 'custom:test-agent',
  name: '测试智能体',
  source: 'custom',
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

// info 不可调用的 mock agent
const mockAgentNotCallable: SubagentConfig = {
  ...mockAgent,
  callableAsSubagent: false,
};

// info 支持 API 调用的 mock agent
const mockAgentApiCallable: SubagentConfig = {
  ...mockAgent,
  apiCallable: true,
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

describe('CustomAgentCard', () => {
  it('渲染 agent 名称、ID、whenToCall', () => {
    render(
      <CustomAgentCard
        agent={mockAgent}
        onEdit={jest.fn()}
        onDelete={jest.fn()}
        onShowDetail={jest.fn()}
        onChat={jest.fn()}
      />,
    );

    expect(screen.getByText('测试智能体')).toBeInTheDocument();
    expect(screen.getByText('custom:test-agent')).toBeInTheDocument();
    expect(screen.getByText('当用户需要测试时')).toBeInTheDocument();
  });

  it('显示 disabledTools.length 数量', () => {
    render(
      <CustomAgentCard
        agent={mockAgent}
        onEdit={jest.fn()}
        onDelete={jest.fn()}
        onShowDetail={jest.fn()}
        onChat={jest.fn()}
      />,
    );

    expect(screen.getByText('禁用工具：2 个')).toBeInTheDocument();
  });

  it('disabledTools 为空时显示 0 个', () => {
    const agentNoTools = { ...mockAgent, disabledTools: [] };
    render(
      <CustomAgentCard
        agent={agentNoTools}
        onEdit={jest.fn()}
        onDelete={jest.fn()}
        onShowDetail={jest.fn()}
        onChat={jest.fn()}
      />,
    );

    expect(screen.getByText('禁用工具：0 个')).toBeInTheDocument();
  });

  it('callableAsSubagent 为 true 时显示"子"标签', () => {
    render(
      <CustomAgentCard
        agent={mockAgent}
        onEdit={jest.fn()}
        onDelete={jest.fn()}
        onShowDetail={jest.fn()}
        onChat={jest.fn()}
      />,
    );

    expect(screen.getByText('子')).toBeInTheDocument();
  });

  it('callableAsSubagent 为 false 时不显示"子"标签', () => {
    render(
      <CustomAgentCard
        agent={mockAgentNotCallable}
        onEdit={jest.fn()}
        onDelete={jest.fn()}
        onShowDetail={jest.fn()}
        onChat={jest.fn()}
      />,
    );

    expect(screen.queryByText('子')).not.toBeInTheDocument();
  });

  it('apiCallable 为 true 时显示"API"标签', () => {
    render(
      <CustomAgentCard
        agent={mockAgentApiCallable}
        onEdit={jest.fn()}
        onDelete={jest.fn()}
        onShowDetail={jest.fn()}
        onChat={jest.fn()}
      />,
    );

    expect(screen.getByText('API')).toBeInTheDocument();
  });

  it('apiCallable 为 false 时不显示"API"标签', () => {
    render(
      <CustomAgentCard
        agent={mockAgent}
        onEdit={jest.fn()}
        onDelete={jest.fn()}
        onShowDetail={jest.fn()}
        onChat={jest.fn()}
      />,
    );

    expect(screen.queryByText('API')).not.toBeInTheDocument();
  });

  it('显示 avatar 表情', () => {
    render(
      <CustomAgentCard
        agent={mockAgent}
        onEdit={jest.fn()}
        onDelete={jest.fn()}
        onShowDetail={jest.fn()}
        onChat={jest.fn()}
      />,
    );

    expect(screen.getByText('🤖')).toBeInTheDocument();
  });

  it('avatar 为空时显示默认表情', () => {
    const agentNoAvatar = { ...mockAgent, avatar: '' };
    render(
      <CustomAgentCard
        agent={agentNoAvatar}
        onEdit={jest.fn()}
        onDelete={jest.fn()}
        onShowDetail={jest.fn()}
        onChat={jest.fn()}
      />,
    );

    expect(screen.getByText('🤖')).toBeInTheDocument();
  });

  it('点击"编辑"按钮触发 onEdit', () => {
    const onEdit = jest.fn();
    render(
      <CustomAgentCard
        agent={mockAgent}
        onEdit={onEdit}
        onDelete={jest.fn()}
        onShowDetail={jest.fn()}
        onChat={jest.fn()}
      />,
    );

    fireEvent.click(screen.getByText('编辑'));
    expect(onEdit).toHaveBeenCalledTimes(1);
    expect(onEdit).toHaveBeenCalledWith(mockAgent);
  });

  it('删除请求期间确认按钮 loading 且阻止重复触发', async () => {
    let resolveDelete: () => void = () => undefined;
    const pending = new Promise<void>((resolve) => {
      resolveDelete = resolve;
    });
    const onDelete = jest.fn(() => pending);

    render(
      <CustomAgentCard
        agent={mockAgent}
        onEdit={jest.fn()}
        onDelete={onDelete}
        onShowDetail={jest.fn()}
        onChat={jest.fn()}
      />,
    );

    fireEvent.click(screen.getByText('删除'));
    const confirmBtn = screen.getByText('删 除');
    fireEvent.click(confirmBtn);
    fireEvent.click(confirmBtn);

    expect(onDelete).toHaveBeenCalledTimes(1);
    // info loading 态由 antd 的 ant-btn-loading 表达，重复点击已被门闩拦截
    expect(confirmBtn.closest('button')).toHaveClass('ant-btn-loading');

    await act(async () => {
      resolveDelete();
      await pending;
    });
    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  it('点击"删除"按钮弹出确认后触发 onDelete', () => {
    const onDelete = jest.fn();
    render(
      <CustomAgentCard
        agent={mockAgent}
        onEdit={jest.fn()}
        onDelete={onDelete}
        onShowDetail={jest.fn()}
        onChat={jest.fn()}
      />,
    );

    // info 点击删除按钮显示 Popconfirm
    fireEvent.click(screen.getByText('删除'));

    // info Popconfirm 渲染后点击确认按钮（antd 按钮文字含空格分隔）
    const confirmBtn = screen.getByText('删 除');
    expect(confirmBtn).toBeInTheDocument();
    fireEvent.click(confirmBtn);
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(onDelete).toHaveBeenCalledWith('custom:test-agent');
  });
});