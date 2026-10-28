// info SafeMarkdown 回归测试 — 验证主题解析与渲染失败降级行为
import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { SafeMarkdown } from '../SafeMarkdown';
import { Theme } from '../../../../consts/theme';
import { UserThemeProvider, useUserThemeContext } from '../../../../providers/userThemeConfig';

/** Mock XMarkdown 渲染容器，并回传 className 供主题断言 */
jest.mock('@ant-design/x-markdown', () => {
  const ReactActual = jest.requireActual('react');
  // info 传递内容的轻量渲染器；content 为 boom 时模拟渲染崩溃
  const MockXMarkdown = ({
    children,
    className,
  }: {
    children: string;
    className?: string;
  }) => {
    if (children === 'boom') {
      throw new Error('mock render crash');
    }
    return ReactActual.createElement(
      'div',
      { 'data-testid': 'x-markdown', 'data-class': className },
      children,
    );
  };
  return { __esModule: true, default: MockXMarkdown };
});

// info Mock Latex 插件，避免真实依赖加载
jest.mock('@ant-design/x-markdown/plugins/Latex', () => ({
  __esModule: true,
  default: () => ({ name: 'mock-latex' }),
}));

// info 切换用户主题的测试按钮
const ThemeToggle: React.FC = () => {
  const { updateTheme } = useUserThemeContext();
  return <button onClick={updateTheme}>toggle</button>;
};

describe('SafeMarkdown', () => {
  // info 显式 theme prop 优先于上下文主题
  it('theme prop 决定主题 class', () => {
    render(<SafeMarkdown theme={Theme.Dark}>hello</SafeMarkdown>);

    expect(screen.getByTestId('x-markdown')).toHaveAttribute('data-class', 'x-markdown-dark');
  });

  // info 未传入 theme prop 时跟随用户主题
  it('未传入 theme 时跟随用户主题', () => {
    render(
      <UserThemeProvider>
        <ThemeToggle />
        <SafeMarkdown>hello</SafeMarkdown>
      </UserThemeProvider>,
    );

    expect(screen.getByTestId('x-markdown')).toHaveAttribute('data-class', 'x-markdown-light');

    fireEvent.click(screen.getByText('toggle'));

    expect(screen.getByTestId('x-markdown')).toHaveAttribute('data-class', 'x-markdown-dark');
  });

  // info 渲染异常时降级为纯文本，且不向外抛出
  it('渲染失败时降级为纯文本', () => {
    const consoleError = jest.spyOn(console, 'error').mockImplementation(() => {});
    const consoleWarn = jest.spyOn(console, 'warn').mockImplementation(() => {});

    render(<SafeMarkdown>boom</SafeMarkdown>);

    expect(screen.getByText('boom')).toBeInTheDocument();
    expect(screen.queryByTestId('x-markdown')).not.toBeInTheDocument();

    consoleError.mockRestore();
    consoleWarn.mockRestore();
  });
});
