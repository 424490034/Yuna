// info [P4 待删除] 当前无引用：Edge 侧栏已切换 yuna 面板，Markdown 渲染器保留至 P4 清理
import { useMemo, type JSX } from 'react';
import styled from 'styled-components';
import XMarkdown from '@ant-design/x-markdown';
import { CodeHighlighter } from '@ant-design/x';
import { Color } from '../../../../../styles/Color';

// info 导入 @ant-design/x-markdown 暗色主题 CSS（必需，否则 XMarkdown 不应用暗色样式）
import '@ant-design/x-markdown/themes/dark.css';

// info 暗色主题 Markdown 容器（Edge 侧栏专用微调）
// info 基础暗色样式由 x-markdown-dark CSS 变量提供，此处仅做 Edge 特有的覆盖
const MarkdownContainer = styled.div`
  // info x-markdown-dark 的 CSS 变量覆盖为 Edge 面板色系
  .x-markdown-dark {
    --text-color: ${Color.EdgeWhiteAlpha82};
    --heading-color: ${Color.EdgeWhiteAlpha82};
    --dark-bg: ${Color.EdgeWhiteAlpha10};
    --border-color: ${Color.EdgeWhiteAlpha15};
    --line-color: ${Color.EdgeWhiteAlpha15};
    --table-head-bg: ${Color.EdgeWhiteAlpha10};
    --table-body-bg: ${Color.EdgePanelBackground};
    --cite-bg: ${Color.EdgeWhiteAlpha06};
    --cite-hover-bg: ${Color.EdgeWhiteAlpha10};
  }

  // info 行内代码使用 Edge 色系
  .x-markdown-dark code:not(pre code):not([class*='CodeHighlighter'] code) {
    background: ${Color.EdgeWhiteAlpha10} !important;
    color: #f97583 !important;
    border-color: ${Color.EdgeWhiteAlpha15};
    padding: 0.15em 0.35em;
    margin-inline: 0.1em;
    font-size: 0.9em;
  }
`;

// info EdgeMarkdownRenderer Props
interface EdgeMarkdownRendererProps {
  // info Markdown 文本内容
  content: string;
}

// info Markdown 自定义组件配置（Edge 侧栏专用）
const markdownComponents = {
  // info 代码块：使用 @ant-design/x CodeHighlighter 渲染语法高亮
  code: ({
    inline,
    className,
    children,
    ...props
  }: {
    inline?: boolean;
    className?: string;
    children?: React.ReactNode;
  }) => {
    const match = /language-(\w+)/.exec(className || '');
    const lang = match ? match[1] : '';
    const codeContent = String(children || '').replace(/\n$/, '');

    if (inline || !match) {
      return (
        <code className={className} {...props}>
          {children}
        </code>
      );
    }

    return (
      <CodeHighlighter
        lang={lang}
        style={{ maxWidth: '100%', overflow: 'auto' }}
        {...props}
      >
        {codeContent}
      </CodeHighlighter>
    );
  },
};

// info Edge Markdown 渲染组件
// info 使用 @ant-design/x-markdown + 暗色主题 CSS 将 AI 返回的 Markdown 渲染为富文本
export function EdgeMarkdownRenderer(
  props: EdgeMarkdownRendererProps,
): JSX.Element {
  const { content } = props;

  // info 确保内容为有效字符串
  const sanitizedContent = useMemo(() => {
    if (typeof content !== 'string') return '';
    return content;
  }, [content]);

  return (
    <MarkdownContainer>
      <XMarkdown
        rootClassName="x-markdown-dark"
        paragraphTag="div"
        openLinksInNewTab
        components={markdownComponents}
        className="x-markdown-dark"
      >
        {sanitizedContent}
      </XMarkdown>
    </MarkdownContainer>
  );
}
