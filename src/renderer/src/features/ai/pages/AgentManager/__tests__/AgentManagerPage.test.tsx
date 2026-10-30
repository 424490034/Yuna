// info AgentManager 列表态测试：加载中不展示空态，失败展示错误与重试入口，yuna 空配置给出迁移提示
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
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

// info MessageChannel polyfill（antd Form/Tabs 依赖）
beforeAll(async () => {
  if (typeof globalThis.MessageChannel === 'undefined') {
    const { MessageChannel } = await import('node:worker_threads');
    globalThis.MessageChannel = MessageChannel as unknown as typeof globalThis.MessageChannel;
  }
});

// info 聊天视图引入完整 yuna 面板闭包（react-markdown ESM），列表态测试不需要渲染
jest.mock('../components/AgentChatContent', () => ({
  AgentChatContent: () => null,
}));

// info yuna 子智能体数据源桩（settings.agent.subagents）
jest.mock('../hooks/useYunaAgentConfigSource', () => ({
  useYunaAgentConfigSource: jest.fn(),
}));

import { useYunaAgentConfigSource } from '../hooks/useYunaAgentConfigSource';
import { AgentManagerPage } from '..';

// info yuna 数据源 hook mock
const mockedYunaSource = jest.mocked(useYunaAgentConfigSource);

// info 构造 yuna 数据源返回值
function makeSource(overrides: Record<string, unknown> = {}) {
  return {
    agents: [],
    loading: false,
    error: null,
    legacyEmpty: false,
    refresh: jest.fn(),
    createAgent: jest.fn(),
    updateAgent: jest.fn(),
    removeAgent: jest.fn(),
    setEnabled: jest.fn(),
    ...overrides,
  } as unknown as ReturnType<typeof useYunaAgentConfigSource>;
}

describe('AgentManagerPage 列表状态', () => {
  beforeEach(() => {
    mockedYunaSource.mockReset();
  });

  it('列表加载中展示加载态而不是空态文案', () => {
    mockedYunaSource.mockReturnValue(makeSource({ loading: true }));

    render(<AgentManagerPage />);

    expect(screen.getByTestId('agent-list-loading')).toBeInTheDocument();
    expect(screen.queryByText('暂无用户 Agent，点击「添加」创建')).toBeNull();
    // info 主 Agent Tab 已下线，页面只展示用户/内置 Agent
    expect(screen.queryByText(/主 Agent/)).toBeNull();
  });

  it('列表加载失败展示错误与重试入口', () => {
    const refresh = jest.fn();
    mockedYunaSource.mockReturnValue(
      makeSource({ error: new Error('boom'), refresh }),
    );

    render(<AgentManagerPage />);

    expect(screen.getByRole('alert')).toHaveTextContent('Agent 列表加载失败');
    fireEvent.click(screen.getByText(/重\s*试/));
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it('yuna 为空时提示旧数据不会自动迁移', () => {
    mockedYunaSource.mockReturnValue(makeSource({ legacyEmpty: true }));

    render(<AgentManagerPage />);

    expect(screen.getByTestId('yuna-subagents-empty-hint')).toHaveTextContent(
      '旧版子智能体数据不会自动迁移',
    );
  });
});
