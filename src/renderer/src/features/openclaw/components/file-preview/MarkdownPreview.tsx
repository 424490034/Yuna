/**
 * Markdown 预览组件
 * 使用 react-markdown 渲染 Markdown 内容，支持 GFM 扩展语法、LaTeX 数学公式
 */
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';
import { BrowserLink } from '../common/BrowserLink';

/* Markdown 内容容器 */
const MarkdownContainer = styled.div`
  font-size: ${FontSize.Medium};
  line-height: 1.7;
  color: ${Color.TextPrimary};

  /* 标题样式 */
  h1, h2, h3, h4, h5, h6 {
    margin: 16px 0 8px;
    font-weight: ${FontWeight.Bold};
    color: ${Color.TextColor};
    line-height: 1.3;
  }

  h1 { font-size: ${FontSize.XXXLarge}; }
  h2 { font-size: ${FontSize.XXLarge}; }
  h3 { font-size: ${FontSize.XLarge}; }
  h4 { font-size: ${FontSize.Large}; }
  h5, h6 { font-size: ${FontSize.Medium}; }

  /* 段落样式 */
  p {
    margin: 8px 0;
    color: ${Color.TextPrimary};
  }

  /* 行内代码样式 */
  code {
    font-family: 'Consolas', 'Monaco', 'Courier New', monospace;
    font-size: ${FontSize.XSmall};
    background: ${Color.BackgroundSecondary};
    color: ${Color.TextRed};
    padding: 2px 6px;
    border-radius: 4px;
  }

  /* 代码块样式 */
  pre {
    background: ${Color.BackgroundSecondary};
    border-radius: 6px;
    padding: 14px;
    overflow-x: auto;
    font-size: ${FontSize.XSmall};
    line-height: 1.5;
    margin: 12px 0;
    border: 1px solid ${Color.BorderColorTwo};

    code {
      background: none;
      color: ${Color.TextColor};
      padding: 0;
      border-radius: 0;
    }
  }

  /* 列表样式 */
  ul, ol {
    margin: 8px 0;
    padding-left: 24px;
    color: ${Color.TextPrimary};
  }

  li {
    margin: 4px 0;
  }

  /* 引用块样式 */
  blockquote {
    margin: 12px 0;
    padding: 8px 16px;
    border-left: 3px solid ${Color.Primary};
    background: ${Color.BackgroundBlue};
    color: ${Color.TextDarkGray};
    border-radius: 0 4px 4px 0;

    p {
      margin: 4px 0;
    }
  }

  /* 表格样式 */
  table {
    width: 100%;
    border-collapse: collapse;
    margin: 12px 0;
    font-size: ${FontSize.Small};
  }

  th, td {
    padding: 8px 12px;
    border: 1px solid ${Color.BorderPrimary};
    text-align: left;
  }

  th {
    background: ${Color.BackgroundSecondary};
    font-weight: ${FontWeight.Bold};
    color: ${Color.TextColor};
  }

  td {
    color: ${Color.TextPrimary};
  }

  /* 分割线 */
  hr {
    border: none;
    border-top: 1px solid ${Color.BorderColor};
    margin: 16px 0;
  }

  /* 链接样式 */
  a {
    color: ${Color.Primary};
    text-decoration: none;

    &:hover {
      text-decoration: underline;
    }
  }

  /* 图片样式 */
  img {
    max-width: 100%;
    border-radius: 4px;
  }
`;

/**
 * 规范化 LaTeX 分隔符
 * 将 \[ \] 转换为 $$...$$，\( \) 转换为 $...$
 * 跳过代码块内的内容，避免误转换
 */
function normalizeLatexDelimiters(input: string): string {
  if (!input || (input.indexOf('\\(') === -1 && input.indexOf('\\[') === -1)) {
    return input;
  }
  const parts = input.split(/(```[\s\S]*?```|`[^`\n]*`)/g);
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    if (!part) continue;
    if (part.startsWith('```') || part.startsWith('`')) continue;
    let next = part.replace(
      /\\\[([\s\S]+?)\\\]/g,
      (_m, body: string) => `\n$$\n${body.trim()}\n$$\n`,
    );
    next = next.replace(
      /\\\(([\s\S]+?)\\\)/g,
      (_m, body: string) => `$${body}$`,
    );
    parts[i] = next;
  }
  return parts.join('');
}

/* MarkdownPreview 属性 */
interface MarkdownPreviewProps {
  /* Markdown 文本内容 */
  content: string;
}

/* Markdown 预览组件 */
export function MarkdownPreview({ content }: MarkdownPreviewProps) {
  return (
    <MarkdownContainer>
      <ReactMarkdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[[rehypeKatex, { strict: false, throwOnError: false, output: 'html' }]]}
        components={{
          a: ({ children, href }) => href ? (
            <BrowserLink href={href}>{children}</BrowserLink>
          ) : (
            <>{children}</>
          ),
        }}
      >
        {normalizeLatexDelimiters(content)}
      </ReactMarkdown>
    </MarkdownContainer>
  );
}
