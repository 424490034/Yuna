// info MermaidBlock 组件测试 - 验证 @ant-design/x Mermaid 组件重构后的渲染逻辑
import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';

// info Mock mermaid 库 - 避免 ES module 解析问题（当前实现直接导入 mermaid）
jest.mock('mermaid', () => ({
  __esModule: true,
  default: {
    initialize: jest.fn(),
    render: jest.fn().mockResolvedValue({ svg: '<svg></svg>' }),
  },
}));

// info Mock @ant-design/x 的 Mermaid 组件 - 渲染为简单 div 便于断言
interface MockMermaidProps {
  children: string;
  config?: Record<string, unknown>;
  actions?: { enableZoom?: boolean; enableDownload?: boolean; enableCopy?: boolean };
  [key: string]: unknown;
}

jest.mock('@ant-design/x', () => {
  const React = jest.requireActual('react');
  // info Mock Mermaid - 透传 children/config/actions 便于断言
  const Mermaid = jest.fn(({ children, config, actions }: MockMermaidProps) =>
    React.createElement(
      'div',
      {
        'data-testid': 'mock-mermaid',
        'data-config': JSON.stringify(config ?? {}),
        'data-actions': JSON.stringify(actions ?? {}),
      },
      children,
    ),
  );
  return { Mermaid };
});

import { MermaidBlock } from '../MermaidBlock';
import { Mermaid } from '@ant-design/x';

// info 每个测试前清除 mock 调用记录
beforeEach(() => {
  jest.clearAllMocks();
});

describe('MermaidBlock', () => {
  // info 测试 1: streamStatus='loading' 时显示加载占位
  it('streamStatus=loading 时显示加载占位', () => {
    render(<MermaidBlock content="graph TD\n  A --> B" streamStatus="loading" />);
    // info 验证显示加载提示文本
    expect(screen.getByText('正在生成图表…')).toBeInTheDocument();
    // info 验证 Mermaid 组件未被渲染
    expect(screen.queryByTestId('mock-mermaid')).not.toBeInTheDocument();
  });

  // info 测试 2: streamStatus='done' 时渲染 Mermaid 组件
  it('streamStatus=done 时渲染 Mermaid 组件', () => {
    render(<MermaidBlock content="graph TD\n  A --> B" streamStatus="done" />);
    // info 验证 Mermaid 组件被渲染
    expect(screen.getByTestId('mock-mermaid')).toBeInTheDocument();
  });

  // info 测试 3: 传入 content 作为 children
  it('传入 content 作为 children', () => {
    const content = 'graph TD\n  A --> B\n  B --> C';
    render(<MermaidBlock content={content} streamStatus="done" />);
    // info 验证 Mermaid 收到 content 作为 children
    expect(Mermaid).toHaveBeenCalledWith(
      expect.objectContaining({
        children: content,
      }),
      expect.anything(),
    );
  });

  // info 测试 4: 配置 actions 启用缩放/下载/复制
  it('配置 actions 启用缩放/下载/复制', () => {
    render(<MermaidBlock content="graph TD" streamStatus="done" />);
    // info 验证 Mermaid 收到 actions 配置，启用缩放/下载/复制
    expect(Mermaid).toHaveBeenCalledWith(
      expect.objectContaining({
        actions: {
          enableZoom: true,
          enableDownload: true,
          enableCopy: true,
        },
      }),
      expect.anything(),
    );
  });
});
