// info CodeBlock 组件测试 - 验证 CodeHighlighter 重构后的代码块渲染与复制功能
import React from 'react';
import { render, screen, fireEvent, act } from '@testing-library/react';
import '@testing-library/jest-dom';

// info Mock @ant-design/x 的 CodeHighlighter - 渲染 header 和 children 便于断言
interface MockCodeHighlighterProps {
  lang?: string;
  children: string;
  header?: false | React.ReactNode | (() => React.ReactNode | false);
  [key: string]: unknown;
}

jest.mock('@ant-design/x', () => {
  const React = jest.requireActual('react');
  // info Mock CodeHighlighter - 透传 lang/children/header 便于断言
  const CodeHighlighter = jest.fn(({ lang, children, header }: MockCodeHighlighterProps) => {
    // info 渲染 header（支持函数形式和 ReactNode 形式）
    const headerContent = typeof header === 'function' ? header() : header;
    return React.createElement(
      'div',
      { 'data-testid': 'mock-code-highlighter', 'data-lang': lang },
      headerContent !== false && headerContent !== null && headerContent,
      React.createElement('pre', { 'data-testid': 'mock-code-content' }, children),
    );
  });
  return { CodeHighlighter };
});

import { CodeBlock } from '../CodeBlock';

// info 每个测试前清除 mock 调用记录并设置 clipboard mock
beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers();
  // info Mock navigator.clipboard.writeText - 返回已 resolved 的 Promise
  const mockWriteText = jest.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: mockWriteText },
    writable: true,
    configurable: true,
  });
});

// info 每个测试后恢复真实定时器
afterEach(() => {
  jest.useRealTimers();
});

describe('CodeBlock', () => {
  // info 测试 1: 渲染代码内容
  it('渲染代码内容', () => {
    render(<CodeBlock language="typescript" code="const x = 1;" />);
    // info 验证代码内容被传递给 CodeHighlighter 的 children
    expect(screen.getByTestId('mock-code-content').textContent).toBe('const x = 1;');
  });

  // info 测试 2: 显示语言标签
  it('显示语言标签', () => {
    render(<CodeBlock language="javascript" code="console.log(1)" />);
    // info 验证语言标签出现在 header 区域
    expect(screen.getByText('javascript')).toBeInTheDocument();
  });

  // info 测试 3: 点击复制按钮调用 clipboard.writeText
  it('点击复制按钮调用 clipboard.writeText', async () => {
    render(<CodeBlock language="python" code="print('hello')" />);
    // info 点击复制按钮并刷新微任务
    await act(async () => {
      fireEvent.click(screen.getByText('复制'));
      // info 刷新 Promise 微任务以避免 act 警告
      await Promise.resolve();
    });
    // info 验证 clipboard.writeText 被调用了正确的代码内容
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith("print('hello')");
  });

  // info 测试 4: 复制成功后显示"已复制"
  it('复制成功后显示已复制', async () => {
    render(<CodeBlock language="go" code="fmt.Println()" />);
    // info 点击复制按钮并刷新微任务
    await act(async () => {
      fireEvent.click(screen.getByText('复制'));
      // info 刷新 Promise 微任务以触发 .then 回调
      await Promise.resolve();
    });
    // info 验证按钮文字变为"已复制"
    expect(screen.getByText('已复制')).toBeInTheDocument();
  });

  // info 测试 5: 未指定语言时显示"plaintext"
  it('未指定语言时显示 plaintext', () => {
    render(<CodeBlock language="" code="some code" />);
    // info 验证语言标签降级为 plaintext
    expect(screen.getByText('plaintext')).toBeInTheDocument();
  });
});
