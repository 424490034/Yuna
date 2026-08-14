/* eslint-disable @typescript-eslint/no-unused-vars */
// info Markdown 自定义渲染组件映射
// info 供 SafeMarkdown / XMarkdown 的 components prop 使用
// info code 组件按 lang 分发：mermaid → MermaidBlock / folder → FolderTree / sources → SourcesList
// info 其余语言走 @ant-design/x CodeHighlighter 渲染语法高亮

import React from 'react';
import { CodeHighlighter } from '@ant-design/x';
import { Link } from '../Messages/Markdown/Link';
import { MermaidBlock } from '../Messages/Markdown/MermaidBlock';
import { FolderTree } from '../Messages/Markdown/FolderTree';
import { SourcesList } from '../Messages/Markdown/SourcesList';

// info 从 React children 中提取纯文本（用于代码块）
function extractCodeText(children: React.ReactNode): string {
  if (typeof children === 'string') {
    return children;
  }

  if (Array.isArray(children)) {
    return children
      .map((child) => {
        if (typeof child === 'string') return child;
        if (typeof child === 'object' && child !== null && 'props' in child) {
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          return extractCodeText((child as React.ReactElement<any>).props.children);
        }

        return '';
      })
      .join('');
  }

  return String(children ?? '');
}

// info Markdown 自定义组件映射
export const markdownComponents = {
  // info 代码块：按语言路由到对应组件，默认使用 CodeHighlighter 渲染语法高亮
  code: ({
    inline,
    className,
    children,
    streamStatus,
    block,
    ...props
  }: {
    inline?: boolean;
    className?: string;
    children?: React.ReactNode;
    streamStatus?: 'loading' | 'done';
    block?: boolean;
  }) => {
    // info 从 className 中提取语言标识（格式：language-javascript）
    const match = /language-(\w+)/.exec(className ?? '');
    const lang = match ? match[1] : '';
    const codeContent = extractCodeText(children);
    const status = streamStatus ?? 'done';

    // info 内联代码直接渲染
    if (inline || !match) {
      return (
        <code className={className} {...props}>
          {children}
        </code>
      );
    }

    // info 根据语言分发到专用组件
    if (lang === 'mermaid') {
      return <MermaidBlock content={codeContent} streamStatus={status} />;
    }

    if (lang === 'folder') {
      return <FolderTree content={codeContent} streamStatus={status} />;
    }

    if (lang === 'sources') {
      return <SourcesList content={codeContent} streamStatus={status} />;
    }

    // info 默认：使用 CodeHighlighter 渲染语法高亮
    return (
      <CodeHighlighter
        lang={lang || 'plaintext'}
        style={{ maxWidth: '100%', overflow: 'auto', margin: 0 }}
        {...props}
      >
        {codeContent}
      </CodeHighlighter>
    );
  },
  // info 标题元素 — 过滤掉 markdown 解析器注入的非 DOM 属性
  h1: ({
    children,
    streamStatus,
    domNode,
    ...props
  }: {
    children?: React.ReactNode;
    streamStatus?: string;
    domNode?: unknown;
  }) => <h1 {...props}>{children}</h1>,
  h2: ({
    children,
    streamStatus,
    domNode,
    ...props
  }: {
    children?: React.ReactNode;
    streamStatus?: string;
    domNode?: unknown;
  }) => <h2 {...props}>{children}</h2>,
  h3: ({
    children,
    streamStatus,
    domNode,
    ...props
  }: {
    children?: React.ReactNode;
    streamStatus?: string;
    domNode?: unknown;
  }) => <h3 {...props}>{children}</h3>,
  // info 链接（新窗口打开）
  a: Link,
};
