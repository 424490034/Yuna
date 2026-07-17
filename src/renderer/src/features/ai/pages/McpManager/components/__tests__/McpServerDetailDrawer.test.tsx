// info McpServerDetailDrawer 测试 — 验证 Description Tab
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

// info Mock API hooks
const mockTools = { data: { data: { tools: [] } }, loading: false };
const mockResources = { data: { data: { resources: [] } }, loading: false };
const mockPrompts = { data: { data: { prompts: [] } }, loading: false };
const mockLogs = { data: { data: { logs: [] } }, loading: false };
const mockDescription = { data: { data: { description: '# Test Server\n\nThis is a test MCP server description.' } }, loading: false };

const mockFetch = jest.fn();
const mockFetchDesc = jest.fn();

jest.mock('../../../../../../apis/aiRuntime/mcp', () => ({
  useMcpListTools: () => [mockTools, mockFetch],
  useMcpListResources: () => [mockResources, mockFetch],
  useMcpListPrompts: () => [mockPrompts, mockFetch],
  useMcpGetServerLogs: () => [mockLogs, mockFetch],
  useMcpUpdateServer: () => [{}, mockFetch],
  useMcpGetDescription: () => [mockDescription, mockFetchDesc],
}));

// info Mock Markdown 组件（react-markdown 为 ESM 模块，Jest 无法解析）
jest.mock('../../../../../../components/ai/shared/Messages/Markdown/Markdown', () => ({
  Markdown: ({ content }: { content: string }) => (
    <div data-testid="mcp-markdown">
      {content.split('\n').map((line, i) => (
        <span key={i}>
          {line.replace(/^#+\s*/, '')}
          <br />
        </span>
      ))}
    </div>
  ),
}));

import { McpServerDetailDrawer } from '../McpServerDetailDrawer';

const sampleServer = {
  id: 'test-server-1',
  name: 'Test Server',
  transport: 'stdio' as const,
  command: 'npx',
  args: ['-y', '@modelcontextprotocol/server-test'],
  autoStart: false,
  autoApproveTools: [],
  disabledTools: [],
  disabledAutoApproveTools: [],
  isTrusted: false,
  sortOrder: 0,
  isActive: true,
  shareWithOpenclaw: false,
  createdAt: 1700000000000,
  updatedAt: 1700000000000,
};

const sampleRuntime = {
  serverId: 'test-server-1',
  status: 'connected' as const,
  toolCount: 3,
  version: '1.0.0',
};

describe('McpServerDetailDrawer - Description Tab', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('应渲染 Description Tab', () => {
    render(
      <McpServerDetailDrawer
        server={sampleServer}
        runtime={sampleRuntime}
        open={true}
        onClose={jest.fn()}
      />,
    );
    expect(screen.getByText('描述')).toBeInTheDocument();
  });

  it('点击 Description Tab 应显示 Markdown 描述内容', () => {
    render(
      <McpServerDetailDrawer
        server={sampleServer}
        runtime={sampleRuntime}
        open={true}
        onClose={jest.fn()}
      />,
    );
    // info 点击 Description Tab
    fireEvent.click(screen.getByText('描述'));
    // info 验证 Markdown 内容渲染（使用 data-testid 避免与标题冲突）
    expect(screen.getByTestId('mcp-markdown')).toBeInTheDocument();
    // info 验证 Markdown 内容包含描述文本
    expect(screen.getByTestId('mcp-markdown')).toHaveTextContent('Test Server');
    expect(screen.getByTestId('mcp-markdown')).toHaveTextContent('This is a test MCP server description.');
  });

  it('关闭抽屉时不应渲染内容', () => {
    const { container } = render(
      <McpServerDetailDrawer
        server={sampleServer}
        runtime={sampleRuntime}
        open={false}
        onClose={jest.fn()}
      />,
    );
    // info 关闭时 Drawer 不渲染内容
    expect(container.textContent).toBeFalsy();
  });
});