// info ToolsManager 页面测试 — 验证 Skills 和 MCP Tab 切换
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

// info Mock 子页面组件
const mockSkillManagerContent = 'Mock-SkillManager-Content';
const mockMcpManagerContent = 'Mock-McpManager-Content';

jest.mock('../../SkillManager', () => ({
  SkillManagerPage: () => <div data-testid="skill-manager-page">{mockSkillManagerContent}</div>,
}));

jest.mock('../../McpManager', () => ({
  McpManagerPage: (_props: unknown) => <div data-testid="mcp-manager-page">{mockMcpManagerContent}</div>,
}));

// 定义窗口扩展类型，避免使用 any
interface WindowWithElectron {
  electron: {
    ipcRenderer: {
      on: jest.Mock;
    };
  };
}

// info Mock electron ipcRenderer（协议安装事件监听）
beforeEach(() => {
  if (typeof window !== 'undefined') {
    (window as unknown as WindowWithElectron).electron = {
      ipcRenderer: {
        on: jest.fn(() => jest.fn()),
      },
    };
  }
});

// info 导入被测组件（在 mock 之后）
import { ToolsManagerPage } from '../index';

describe('ToolsManagerPage', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('应渲染 Skills 和 MCP 两个 Tab', () => {
    render(<ToolsManagerPage />);

    // info 验证 Tab 标签存在
    expect(screen.getByText('Skills')).toBeInTheDocument();
    expect(screen.getByText('MCP')).toBeInTheDocument();
  });

  it('默认应显示 Skills Tab 内容', () => {
    render(<ToolsManagerPage />);

    // info 默认展示 Skills 内容（antd Tabs 默认只渲染 active TabPane）
    expect(screen.getByTestId('skill-manager-page')).toBeInTheDocument();
    expect(screen.queryByTestId('mcp-manager-page')).not.toBeInTheDocument();
  });

  it('点击 MCP Tab 应切换到 MCP 内容', () => {
    render(<ToolsManagerPage />);

    // info 先验证默认显示 Skills
    expect(screen.getByTestId('skill-manager-page')).toBeInTheDocument();
    expect(screen.queryByTestId('mcp-manager-page')).not.toBeInTheDocument();

    // info 点击 MCP Tab
    const mcpTab = screen.getByText('MCP');
    fireEvent.click(mcpTab);

    // info 验证 MCP 内容展示，Skills 内容隐藏
    expect(screen.getByTestId('mcp-manager-page')).toBeInTheDocument();
    // info antd Tabs 默认保留已渲染的 TabPane（不销毁），检查 Skills 是否可见
    const skillPage = screen.getByTestId('skill-manager-page');
    const skillTabPane = skillPage.closest('.ant-tabs-tabpane');
    if (skillTabPane) {
      expect(skillTabPane).toHaveStyle('display: none');
    }
  });

  it('点击 Skills Tab 应切换回 Skills 内容', () => {
    render(<ToolsManagerPage />);

    // info 先切换到 MCP
    fireEvent.click(screen.getByText('MCP'));
    expect(screen.getByTestId('mcp-manager-page')).toBeInTheDocument();

    // info 再切换回 Skills
    fireEvent.click(screen.getByText('Skills'));
    expect(screen.getByTestId('skill-manager-page')).toBeInTheDocument();

    // info 验证 MCP 内容隐藏
    const mcpPage = screen.getByTestId('mcp-manager-page');
    const mcpTabPane = mcpPage.closest('.ant-tabs-tabpane');
    if (mcpTabPane) {
      expect(mcpTabPane).toHaveStyle('display: none');
    }
  });

  it('应包含页面标题', () => {
    render(<ToolsManagerPage />);

    // info 验证页面标题
    expect(screen.getByText('工具管理')).toBeInTheDocument();
  });
});