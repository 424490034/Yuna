// info ChatShellHeader 组件测试
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom';
import { ChatShellHeader } from '../ChatShellHeader';
import { Theme } from '../../../../../consts/theme';
import { RightPanelProvider } from '../../RightPanel/RightPanelProvider';

// info mock useAiSharedThemeContext
jest.mock('../../providers/AiSharedThemeProvider', () => ({
  useAiSharedThemeContext: jest.fn(),
}));

// info 获取 mock 引用
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { useAiSharedThemeContext } = require('../../providers/AiSharedThemeProvider');

// info 测试用包装组件——提供 RightPanelProvider 上下文
const WithProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <RightPanelProvider capabilities={[]}>{children}</RightPanelProvider>
);

describe('ChatShellHeader', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // info 默认返回浅色主题
    useAiSharedThemeContext.mockReturnValue({
      theme: Theme.White,
      themeClassName: 'theme-white',
      updateTheme: jest.fn(),
    });
  });

  describe('渲染', () => {
    it('应渲染传入的标题', () => {
      render(<ChatShellHeader title="测试标题" />, { wrapper: WithProvider });
      expect(screen.getByText('测试标题')).toBeInTheDocument();
    });

    it('标题为空时应显示默认标题', () => {
      render(<ChatShellHeader title="" />, { wrapper: WithProvider });
      expect(screen.getByText('AI 助手')).toBeInTheDocument();
    });

    it('标题应正确设置 title 属性（用于 tooltip）', () => {
      const longTitle = '这是一个很长的标题，用于测试省略号效果';
      render(<ChatShellHeader title={longTitle} />, { wrapper: WithProvider });
      const titleEl = screen.getByText(longTitle);
      expect(titleEl).toHaveAttribute('title', longTitle);
    });
  });

  describe('主题切换按钮', () => {
    it('浅色模式下应显示月亮图标（切换到深色）', () => {
      render(<ChatShellHeader title="测试" />, { wrapper: WithProvider });
      const themeBtn = screen.getByLabelText('切换到深色模式');
      expect(themeBtn).toBeInTheDocument();
    });

    it('深色模式下应显示太阳图标（切换到浅色）', () => {
      useAiSharedThemeContext.mockReturnValue({
        theme: Theme.Dark,
        themeClassName: 'theme-dark',
        updateTheme: jest.fn(),
      });
      render(<ChatShellHeader title="测试" />, { wrapper: WithProvider });
      expect(screen.getByLabelText('切换到浅色模式')).toBeInTheDocument();
    });

    it('点击主题切换按钮应调用 updateTheme', () => {
      const mockUpdateTheme = jest.fn();
      useAiSharedThemeContext.mockReturnValue({
        theme: Theme.White,
        themeClassName: 'theme-white',
        updateTheme: mockUpdateTheme,
      });
      render(<ChatShellHeader title="测试" />, { wrapper: WithProvider });
      fireEvent.click(screen.getByLabelText('切换到深色模式'));
      expect(mockUpdateTheme).toHaveBeenCalledTimes(1);
    });
  });

  describe('关闭按钮', () => {
    it('未传入 onClose 时不渲染关闭按钮', () => {
      render(<ChatShellHeader title="测试" />, { wrapper: WithProvider });
      expect(screen.queryByLabelText('关闭面板')).not.toBeInTheDocument();
    });

    it('传入 onClose 时渲染关闭按钮', () => {
      render(<ChatShellHeader title="测试" onClose={jest.fn()} />, {
        wrapper: WithProvider,
      });
      expect(screen.getByLabelText('关闭面板')).toBeInTheDocument();
    });

    it('点击关闭按钮应调用 onClose', () => {
      const handleClose = jest.fn();
      render(<ChatShellHeader title="测试" onClose={handleClose} />, {
        wrapper: WithProvider,
      });
      fireEvent.click(screen.getByLabelText('关闭面板'));
      expect(handleClose).toHaveBeenCalledTimes(1);
    });
  });
});