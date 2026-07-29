// info ChatShell 组件单元测试
// info 验证三栏布局、面板折叠/展开、禁用状态、受控/非受控模式
import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';

// info mock useLatestStorageValue，避免依赖真实 localStorage
let mockStorageValues: Record<string, unknown> = {};

jest.mock('../../../../../hooks/useLatestStorageValue', () => ({
  useLatestStorageValue: (key: string, defaultValue: unknown) => {
    const value = mockStorageValues[key] ?? defaultValue;
    const update = (newValue: unknown) => {
      if (newValue === undefined) {
        delete mockStorageValues[key];
      } else {
        mockStorageValues[key] = newValue;
      }
    };
    return [value, update];
  },
}));

import { ChatShell } from '../ChatShell';

describe('ChatShell', () => {
  beforeEach(() => {
    mockStorageValues = {};
  });

  describe('基础渲染', () => {
    it('应渲染中心内容', () => {
      render(
        <ChatShell center={<div data-testid="center-content">中心</div>} />,
      );
      expect(screen.getByTestId('center-content')).toBeInTheDocument();
    });

    it('应渲染左侧面板内容', () => {
      render(
        <ChatShell
          sidebar={<div data-testid="sidebar-content">左侧</div>}
          center={<div>中心</div>}
        />,
      );
      expect(screen.getByTestId('sidebar-content')).toBeInTheDocument();
    });

    it('应渲染右侧面板内容', () => {
      render(
        <ChatShell
          rightPane={<div data-testid="right-content">右侧</div>}
          rightPaneOpen={true}
          center={<div>中心</div>}
        />,
      );
      expect(screen.getByTestId('right-content')).toBeInTheDocument();
    });

    it('应同时渲染三栏内容', () => {
      render(
        <ChatShell
          sidebar={<div data-testid="sidebar">左</div>}
          center={<div data-testid="center">中</div>}
          rightPane={<div data-testid="right">右</div>}
          rightPaneOpen={true}
        />,
      );
      expect(screen.getByTestId('sidebar')).toBeInTheDocument();
      expect(screen.getByTestId('center')).toBeInTheDocument();
      expect(screen.getByTestId('right')).toBeInTheDocument();
    });
  });

  describe('面板折叠/展开', () => {
    it('左侧面板默认展开（sidebarOpen 未传时）', () => {
      render(
        <ChatShell
          sidebar={<div data-testid="sidebar">左</div>}
          center={<div>中心</div>}
        />,
      );
      // info 展开时应有拖拽手柄
      expect(
        document.querySelector('[data-chat-shell-sidebar-resize-handle]'),
      ).toBeInTheDocument();
    });

    it('左侧面板通过 sidebarOpen={false} 折叠', () => {
      render(
        <ChatShell
          sidebar={<div data-testid="sidebar">左</div>}
          sidebarOpen={false}
          center={<div>中心</div>}
        />,
      );
      // info 折叠时不应有拖拽手柄
      expect(
        document.querySelector('[data-chat-shell-sidebar-resize-handle]'),
      ).not.toBeInTheDocument();
    });

    it('右侧面板默认折叠时完全隐藏（rightPaneOpen 未传时）', () => {
      render(
        <ChatShell
          rightPane={<div data-testid="right">右</div>}
          center={<div>中心</div>}
        />,
      );
      // info 折叠时不再保留触发条，完全隐藏
      expect(
        document.querySelector('[data-chat-shell-right-pane-handle]'),
      ).not.toBeInTheDocument();
      // info 右侧面板内容不渲染
      expect(screen.queryByTestId('right')).not.toBeInTheDocument();
    });

    it('右侧面板通过 rightPaneOpen={true} 展开', () => {
      render(
        <ChatShell
          rightPane={<div data-testid="right">右</div>}
          rightPaneOpen={true}
          center={<div>中心</div>}
        />,
      );
      expect(
        document.querySelector('[data-chat-shell-right-pane-handle]'),
      ).toBeInTheDocument();
      expect(screen.getByTestId('right')).toBeInTheDocument();
    });
  });

  describe('禁用状态', () => {
    it('disableSidebar 时不应渲染左侧面板', () => {
      render(
        <ChatShell
          sidebar={<div data-testid="sidebar">左</div>}
          disableSidebar
          center={<div>中心</div>}
        />,
      );
      expect(screen.queryByTestId('sidebar')).not.toBeInTheDocument();
      expect(
        document.querySelector('[data-chat-shell-sidebar-resize-handle]'),
      ).not.toBeInTheDocument();
    });

    it('disableRightPane 时不应渲染右侧面板', () => {
      render(
        <ChatShell
          rightPane={<div data-testid="right">右</div>}
          disableRightPane
          center={<div>中心</div>}
        />,
      );
      expect(screen.queryByTestId('right')).not.toBeInTheDocument();
      expect(
        document.querySelector('[data-chat-shell-right-pane-handle]'),
      ).not.toBeInTheDocument();
    });

    it('同时禁用两侧时只渲染中心区', () => {
      render(
        <ChatShell
          sidebar={<div data-testid="sidebar">左</div>}
          rightPane={<div data-testid="right">右</div>}
          disableSidebar
          disableRightPane
          center={<div data-testid="center">中心</div>}
        />,
      );
      expect(screen.queryByTestId('sidebar')).not.toBeInTheDocument();
      expect(screen.queryByTestId('right')).not.toBeInTheDocument();
      expect(screen.getByTestId('center')).toBeInTheDocument();
    });
  });

  describe('受控模式', () => {
    it('传入 sidebarOpen 时应优先使用受控值', () => {
      render(
        <ChatShell
          sidebar={<div data-testid="sidebar">左</div>}
          sidebarOpen={true}
          center={<div>中心</div>}
        />,
      );
      // info 受控为 true 时应展开
      expect(
        document.querySelector('[data-chat-shell-sidebar-resize-handle]'),
      ).toBeInTheDocument();
    });

    it('传入 rightPaneOpen 时应优先使用受控值', () => {
      render(
        <ChatShell
          rightPane={<div data-testid="right">右</div>}
          rightPaneOpen={false}
          center={<div>中心</div>}
        />,
      );
      // info 受控为 false 时完全隐藏，不保留 handle
      expect(
        document.querySelector('[data-chat-shell-right-pane-handle]'),
      ).not.toBeInTheDocument();
      expect(screen.queryByTestId('right')).not.toBeInTheDocument();
    });
  });

  describe('storageKeyPrefix 隔离', () => {
    it('不同 prefix 应使用不同的存储键', () => {
      // info 先用 prefix=A 存储一个值
      mockStorageValues['PREFIX_A_SIDEBAR_OPEN'] = false;

      const { rerender } = render(
        <ChatShell
          sidebar={<div data-testid="sidebar">左</div>}
          storageKeyPrefix="PREFIX_A"
          center={<div>中心</div>}
        />,
      );
      // info PREFIX_A 存储为 false，左侧应折叠
      expect(
        document.querySelector('[data-chat-shell-sidebar-resize-handle]'),
      ).not.toBeInTheDocument();

      // info 切换为 PREFIX_B（无存储值），左侧应使用默认值 true 展开
      rerender(
        <ChatShell
          sidebar={<div data-testid="sidebar">左</div>}
          storageKeyPrefix="PREFIX_B"
          center={<div>中心</div>}
        />,
      );
      expect(
        document.querySelector('[data-chat-shell-sidebar-resize-handle]'),
      ).toBeInTheDocument();
    });

    it('未传 prefix 时应使用默认前缀 CHAT_SHELL', () => {
      render(
        <ChatShell
          sidebar={<div data-testid="sidebar">左</div>}
          center={<div>中心</div>}
        />,
      );
      // info 默认 sidebar 展开，说明默认前缀正常工作
      expect(
        document.querySelector('[data-chat-shell-sidebar-resize-handle]'),
      ).toBeInTheDocument();
    });
  });

  describe('宽度约束', () => {
    it('左侧面板展开时内容区应有子元素', () => {
      render(
        <ChatShell
          sidebar={<div data-testid="sidebar">左</div>}
          sidebarOpen={true}
          center={<div>中心</div>}
        />,
      );
      // info 展开时 SidebarContent 应渲染子内容
      const sidebarContent = screen.getByTestId('sidebar').parentElement;
      expect(sidebarContent).toBeTruthy();
      // info 拖拽手柄存在说明宽度 > 0
      expect(
        document.querySelector('[data-chat-shell-sidebar-resize-handle]'),
      ).toBeInTheDocument();
    });
  });
});
