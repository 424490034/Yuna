// info Markdown — Markdown 渲染组件，使用 react-markdown + remark-gfm
import React, { useMemo, type JSX } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { CodeBlock } from './CodeBlock';
import { Link } from './Link';
import {
  MarkdownContainer,
  StyledParagraph,
  H1,
  H2,
  H3,
  InlineCode,
  UnorderedList,
  OrderedList,
  ListItem,
  Blockquote,
  Table,
  TableHeader,
  TableCell,
  HorizontalRule,
} from './markdownStyles';
import type { Components } from 'react-markdown';

// info 组件 Props
export interface MarkdownProps {
  // info Markdown 文本内容
  content: string;
}

// info Markdown 组件 — 使用 react-markdown 渲染 Markdown 内容
export function Markdown(props: MarkdownProps): JSX.Element {
  const { content } = props;

  // info 确保内容为字符串
  const sanitizedContent = useMemo(() => {
    if (typeof content !== 'string') {
      return '';
    }

    return content;
  }, [content]);

  // info 自定义组件映射
  const components: Components = useMemo(
    () => ({
      // info 代码块 → CodeBlock 组件
      code: (codeProps) => {
        const { className, children } = codeProps;

        // info 检查是否为代码块（有 language-xxx className）还是内联代码
        const match = /language-(\w+)/.exec(className ?? '');

        if (match) {
          // info 多行代码块使用 CodeBlock 组件
          const lang = match[1];
          // info 从 children 中提取文本内容
          const codeText = extractCodeText(children);

          return <CodeBlock language={lang} code={codeText} />;
        }

        // info 内联代码使用 InlineCode 样式
        return <InlineCode className={className}>{children}</InlineCode>;
      },
      // info 链接 → Link 组件
      a: (aProps) => {
        const { href, children } = aProps;

        return <Link href={href ?? '#'}>{children}</Link>;
      },
      // info 段落 → 样式化段落
      p: (pProps) => {
        const { children } = pProps;

        return <StyledParagraph>{children}</StyledParagraph>;
      },
      // info 标题映射
      h1: (props) => {
        const { children } = props;

        return <H1>{children}</H1>;
      },
      h2: (props) => {
        const { children } = props;

        return <H2>{children}</H2>;
      },
      h3: (props) => {
        const { children } = props;

        return <H3>{children}</H3>;
      },
      // info 列表映射
      ul: (props) => {
        const { children } = props;

        return <UnorderedList>{children}</UnorderedList>;
      },
      ol: (props) => {
        const { children } = props;

        return <OrderedList>{children}</OrderedList>;
      },
      li: (props) => {
        const { children } = props;

        return <ListItem>{children}</ListItem>;
      },
      // info 引用块映射
      blockquote: (props) => {
        const { children } = props;

        return <Blockquote>{children}</Blockquote>;
      },
      // info 表格映射
      table: (props) => {
        const { children } = props;

        return <Table>{children}</Table>;
      },
      th: (props) => {
        const { children } = props;

        return <TableHeader>{children}</TableHeader>;
      },
      td: (props) => {
        const { children } = props;

        return <TableCell>{children}</TableCell>;
      },
      // info 分隔线映射
      hr: () => <HorizontalRule />,
    }),
    []
  );

  return (
    <MarkdownContainer>
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {sanitizedContent}
      </ReactMarkdown>
    </MarkdownContainer>
  );
}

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
          // info 递归提取元素子节点文本
          return extractCodeText(
            (child as React.ReactElement<{ children?: React.ReactNode }>).props.children,
          );
        }

        return '';
      })
      .join('');
  }

  return String(children ?? '');
}
