// info Markdown — Markdown 渲染组件，使用 react-markdown + remark-gfm
import React, { useMemo, type JSX } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import styled from 'styled-components';
import { FontSize } from '../../../../../styles/FontSize';
import { CodeBlock } from './CodeBlock';
import { Link } from './Link';
import type { Components } from 'react-markdown';

// info 组件 Props
export interface MarkdownProps {
  // info Markdown 文本内容
  content: string;
}

// info Markdown 内容容器
const MarkdownContainer = styled.div`
  font-size: ${FontSize.Medium};
  color: var(--text-primary);
  line-height: 1.7;
  word-break: break-word;
`;

// info 段落样式
const StyledParagraph = styled.p`
  font-size: ${FontSize.Medium};
  color: var(--text-primary);
  line-height: 1.7;
  margin: 0 0 8px 0;

  &:last-child {
    margin-bottom: 0;
  }
`;

// info 一级标题样式
const H1 = styled.h1`
  font-size: ${FontSize.XXXLarge};
  font-weight: 700;
  color: var(--text-primary);
  margin: 16px 0 8px 0;
  line-height: 1.4;

  &:first-child {
    margin-top: 0;
  }
`;

// info 二级标题样式
const H2 = styled.h2`
  font-size: ${FontSize.XXLarge};
  font-weight: 700;
  color: var(--text-primary);
  margin: 14px 0 6px 0;
  line-height: 1.4;
`;

// info 三级标题样式
const H3 = styled.h3`
  font-size: ${FontSize.XLarge};
  font-weight: 600;
  color: var(--text-primary);
  margin: 12px 0 6px 0;
  line-height: 1.4;
`;

// info 内联代码样式
const InlineCode = styled.code`
  font-family: 'Cascadia Code', 'Fira Code', 'Courier New', Courier, monospace;
  font-size: ${FontSize.Small};
  background: var(--background-secondary);
  color: var(--text-primary);
  padding: 2px 6px;
  border-radius: 6px;
  border: 0.5px solid var(--border-color);
`;

// info 无序列表样式
const UnorderedList = styled.ul`
  margin: 4px 0 8px 0;
  padding-left: 20px;
  line-height: 1.7;
`;

// info 有序列表样式
const OrderedList = styled.ol`
  margin: 4px 0 8px 0;
  padding-left: 20px;
  line-height: 1.7;
`;

// info 列表项样式
const ListItem = styled.li`
  font-size: ${FontSize.Medium};
  color: var(--text-primary);
  margin-bottom: 2px;
`;

// info 引用块样式
const Blockquote = styled.blockquote`
  margin: 8px 0;
  padding: 8px 14px;
  border-left: 3px solid var(--primary);
  background: var(--background-secondary);
  border-radius: 0 8px 8px 0;

  & p {
    margin: 0;
  }
`;

// info 表格样式
const Table = styled.table`
  width: 100%;
  border-collapse: collapse;
  margin: 10px 0;
  font-size: ${FontSize.Small};
`;

// info 表头单元格样式
const TableHeader = styled.th`
  border: 0.5px solid var(--border-color);
  padding: 8px 12px;
  text-align: left;
  background: var(--background-secondary);
  font-weight: 600;
  color: var(--text-primary);
`;

// info 表格数据单元格样式
const TableCell = styled.td`
  border: 0.5px solid var(--border-color);
  padding: 8px 12px;
  text-align: left;
  color: var(--text-primary);
`;

// info 分隔线样式
const HorizontalRule = styled.hr`
  border: none;
  border-top: 0.5px solid var(--border-color);
  margin: 12px 0;
`;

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
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          return extractCodeText((child as React.ReactElement<any>).props.children);
        }

        return '';
      })
      .join('');
  }

  return String(children ?? '');
}
