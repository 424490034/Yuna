// info AgentFormModal 测试 — 验证 4-Tab 布局和基础字段渲染
import React from 'react';
import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';

// info 提交失败提示桩：验证失败时错误可见且按钮恢复
const mockErrorToast = jest.fn();
jest.mock('../../../../../../hooks/useMessage', () => ({
  useMessage: () => ({ error: mockErrorToast }),
}));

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

// info Mock 模型目录 API
jest.mock('../../../../../openclaw/apis/model', () => ({
  useModelsCatalog: () => [{ data: { result: [] }, loading: false }, jest.fn()],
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

describe('AgentFormModal - 4-Tab Layout', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockErrorToast.mockReset();
  });

  it('新增模式默认渲染 4 个 Tab', () => {
    render(
      <AgentFormModal
        open={true}
        onClose={jest.fn()}
        onSubmit={jest.fn()}
      />,
    );

    // info 验证 4 个 Tab 标签存在
    expect(screen.getByText('基础信息')).toBeInTheDocument();
    expect(screen.getByText('提示词')).toBeInTheDocument();
    expect(screen.getByText('工具')).toBeInTheDocument();
    expect(screen.getByText('高级')).toBeInTheDocument();
  });

  it('基础信息 Tab 包含名称/英文标识/能力标志', () => {
    render(
      <AgentFormModal
        open={true}
        onClose={jest.fn()}
        onSubmit={jest.fn()}
      />,
    );

    // info 基础信息 Tab 中的字段
    expect(screen.getByText('名称')).toBeInTheDocument();
    expect(screen.getByText('英文标识名称')).toBeInTheDocument();
    expect(screen.getByText('可调子智能体')).toBeInTheDocument();
  });

  it('编辑模式渲染保存的值', () => {
    const editAgent = {
      id: 'custom:test-agent',
      name: 'Test Agent',
      source: 'custom' as const,
      avatar: '🤖',
      systemPrompt: 'You are a test agent.',
      whenToCall: 'When testing',
      disabledTools: ['test_tool'],
      mcps: ['server1'],
      modelRef: null,
      permissionMode: 'default' as const,
      callableAsSubagent: true,
      apiCallable: false,
      heartbeatEnabled: false,
    };

    render(
      <AgentFormModal
        open={true}
        editAgent={editAgent}
        onClose={jest.fn()}
        onSubmit={jest.fn()}
      />,
    );

    // info 验证 callableAsSubagent 开关渲染
    expect(screen.getByText('可调子智能体')).toBeInTheDocument();
  });

  it('工具 Tab 包含禁用工具 Select 和 MCP 服务 Select', () => {
    render(
      <AgentFormModal
        open={true}
        onClose={jest.fn()}
        onSubmit={jest.fn()}
      />,
    );

    // info 点击工具 Tab
    fireEvent.click(screen.getByText('工具'));

    // info 验证禁用工具字段存在
    expect(screen.getByText('禁用工具（选填）')).toBeInTheDocument();
    expect(screen.getByText('MCP 服务器（选填）')).toBeInTheDocument();
    // info 旧路由残留必须在 UI 上可见
    expect(screen.getByTestId('legacy-available-tools-hint')).toBeInTheDocument();
  });

  it('表单标注智能生成仍走旧路由', () => {
    render(
      <AgentFormModal
        open={true}
        onClose={jest.fn()}
        onSubmit={jest.fn()}
      />,
    );

    expect(screen.getByTestId('legacy-subagent-route-hint')).toHaveTextContent(
      '/ai/subagent',
    );
  });

  it('高级 Tab 包含环境变量和最大轮次', () => {
    render(
      <AgentFormModal
        open={true}
        onClose={jest.fn()}
        onSubmit={jest.fn()}
      />,
    );

    // info 点击高级 Tab
    fireEvent.click(screen.getByText('高级'));

    // info 验证高级字段存在
    expect(screen.getByText('环境变量')).toBeInTheDocument();
    expect(screen.getByText('最大对话轮次（选填）')).toBeInTheDocument();
  });

  it('保存请求期间按钮 loading 且阻止重复提交', async () => {
    let resolveSubmit: () => void = () => undefined;
    const pending = new Promise<void>((resolve) => {
      resolveSubmit = resolve;
    });
    const onSubmit = jest.fn(() => pending);

    render(
      <AgentFormModal
        open={true}
        onClose={jest.fn()}
        onSubmit={onSubmit}
      />,
    );

    // info 填写必填字段（名称/英文标识/何时调用）
    fireEvent.change(screen.getByPlaceholderText('如 项目分析员'), {
      target: { value: '测试智能体' },
    });
    fireEvent.change(screen.getByPlaceholderText('project-analyzer'), {
      target: { value: 'test-agent' },
    });

    fireEvent.click(screen.getByText('添 加'));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    // info 请求期间保存按钮处于 loading，重复点击不会再提交
    const submitButton = screen.getByText('添 加').closest('button');
    expect(submitButton).toHaveClass('ant-btn-loading');
    fireEvent.click(screen.getByText('添 加'));
    expect(onSubmit).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveSubmit();
      await pending;
    });
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it('保存失败时展示错误提示并恢复按钮', async () => {
    const onSubmit = jest.fn(async () => {
      throw new Error('boom');
    });

    render(
      <AgentFormModal
        open={true}
        onClose={jest.fn()}
        onSubmit={onSubmit}
      />,
    );

    fireEvent.change(screen.getByPlaceholderText('如 项目分析员'), {
      target: { value: '测试智能体' },
    });
    fireEvent.change(screen.getByPlaceholderText('project-analyzer'), {
      target: { value: 'test-agent' },
    });

    fireEvent.click(screen.getByText('添 加'));

    await waitFor(() => expect(mockErrorToast).toHaveBeenCalledWith('保存失败：boom'));
    const submitButton = screen.getByText('添 加').closest('button');
    expect(submitButton).not.toHaveClass('ant-btn-loading');
  });

  it('提示词 Tab 包含系统提示词和何时调用', () => {
    render(
      <AgentFormModal
        open={true}
        onClose={jest.fn()}
        onSubmit={jest.fn()}
      />,
    );

    // info 点击提示词 Tab
    fireEvent.click(screen.getByText('提示词'));

    // info 验证提示词字段存在
    expect(screen.getByText('系统提示词（选填）')).toBeInTheDocument();
    expect(screen.getByText('何时调用')).toBeInTheDocument();
  });
});