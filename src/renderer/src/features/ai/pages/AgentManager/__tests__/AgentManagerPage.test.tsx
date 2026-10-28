// info AgentManager 列表态测试：加载中不展示空态，失败展示错误与重试入口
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

// info 只替换数据源 hooks，保留页面装配与子组件真实行为
jest.mock('../../../../../apis/aiRuntime/subagent', () => ({
  useSubagentList: jest.fn(),
  useSubagentCreate: () => [{}, jest.fn()],
  useSubagentUpdate: () => [{}, jest.fn()],
  useSubagentUpdateBuiltin: () => jest.fn(),
  useSubagentRemove: () => [{}, jest.fn()],
  useFeatureAgentList: jest.fn(),
}));

import {
  useFeatureAgentList,
  useSubagentList,
} from '../../../../../apis/aiRuntime/subagent';
import { AgentManagerPage } from '..';

// info 列表 hook mock
const mockedList = jest.mocked(useSubagentList);
// info 主 Agent 列表 hook mock
const mockedFeatureList = jest.mocked(useFeatureAgentList);

describe('AgentManagerPage 列表状态', () => {
  beforeEach(() => {
    mockedList.mockReset();
    mockedFeatureList.mockReset();
  });

  it('列表加载中展示加载态而不是空态文案', () => {
    mockedList.mockReturnValue([
      { loading: true },
      jest.fn(),
      jest.fn(),
    ] as unknown as ReturnType<typeof useSubagentList>);
    mockedFeatureList.mockReturnValue([
      { loading: true },
      jest.fn(),
      jest.fn(),
    ] as unknown as ReturnType<typeof useFeatureAgentList>);

    render(<AgentManagerPage />);

    expect(screen.getByTestId('agent-list-loading')).toBeInTheDocument();
    expect(screen.queryByText('暂无用户 Agent，点击「添加」创建')).toBeNull();
    expect(screen.queryByText('暂无主 Agent 数据')).toBeNull();
  });

  it('列表加载失败展示错误与重试入口', () => {
    const retry = jest.fn();
    mockedList.mockReturnValue([
      { loading: false, error: new Error('boom') },
      retry,
      jest.fn(),
    ] as unknown as ReturnType<typeof useSubagentList>);
    mockedFeatureList.mockReturnValue([
      { loading: false, data: { agents: [] }, error: null },
      jest.fn(),
      jest.fn(),
    ] as unknown as ReturnType<typeof useFeatureAgentList>);

    render(<AgentManagerPage />);

    expect(screen.getByRole('alert')).toHaveTextContent('Agent 列表加载失败');
    fireEvent.click(screen.getByText(/重\s*试/));
    expect(retry).toHaveBeenCalledTimes(1);
  });
});
