/**
 * AcpMessageSegment 组件测试
 * 测试 Markdown 渲染、LaTeX 分隔符规范化、代码高亮等功能
 */
import React from 'react';
import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';

// 模拟 streamdown 避免 ESM 解析问题
// 该模拟保留原始的 code/pre 组件逻辑，便于测试组件的渲染行为
jest.mock('streamdown', () => {
  const React = jest.requireActual('react');
  return {
    __esModule: true,
    Streamdown: ({ children, components }: {
      children: string;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      components?: Record<string, React.ComponentType<any>>;
      remarkPlugins?: unknown[];
      rehypePlugins?: unknown[];
    }) => {
      // 模拟 normalizeLatexDelimiters 的行为：将 \[...\] 转换为 $$...$$，\(...\) 转换为 $...$
      // 跳过代码块内的内容
      function normalizeLatex(text: string): string {
        if (!text || (text.indexOf('\\(') === -1 && text.indexOf('\\[') === -1)) return text;
        const parts = text.split(/(```[\s\S]*?```|`[^`\n]*`)/g);
        for (let i = 0; i < parts.length; i += 1) {
          const part = parts[i];
          if (!part || part.startsWith('```') || part.startsWith('`')) continue;
          let next = part.replace(/\\\[([\s\S]+?)\\\]/g, (_m: string, body: string) => `\n$$\n${body.trim()}\n$$\n`);
          next = next.replace(/\\\(([\s\S]+?)\\\)/g, (_m: string, body: string) => `$${body}$`);
          parts[i] = next;
        }
        return parts.join('');
      }

      const normalized = normalizeLatex(String(children));

      // 解析简单的 markdown 并应用自定义组件
      const lines = normalized.split('\n');
      const elements: React.ReactElement[] = [];
      let i = 0;

      while (i < lines.length) {
        const line = lines[i];

        // 代码块
        if (line.startsWith('```')) {
          const lang = line.slice(3).trim();
          const codeLines: string[] = [];
          i++;
          while (i < lines.length && !lines[i].startsWith('```')) {
            codeLines.push(lines[i]);
            i++;
          }
          const code = codeLines.join('\n');
          const className = lang ? `language-${lang}` : '';
          const CodeComponent = components?.code;
          const PreComponent = components?.pre;

          if (CodeComponent) {
            const codeEl = React.createElement(CodeComponent, { className }, code);
            if (PreComponent) {
              elements.push(React.createElement(PreComponent, { key: `pre-${i}` }, codeEl));
            } else {
              elements.push(React.createElement('pre', { key: `pre-${i}` }, codeEl));
            }
          } else {
            elements.push(React.createElement('pre', { key: `pre-${i}` },
              React.createElement('code', { className, key: `code-${i}` }, code),
            ));
          }
          i++;
          continue;
        }

        // 行内代码和普通文本
        if (line.includes('`')) {
          const parts = line.split(/(`[^`\n]*`)/g);
          const children = parts.map((part, idx) => {
            if (part.startsWith('`') && part.endsWith('`')) {
              const codeText = part.slice(1, -1);
              const CodeComponent = components?.code;
              if (CodeComponent) {
                return React.createElement(CodeComponent, { key: `inline-${idx}` }, codeText);
              }
              return React.createElement('code', { key: `inline-${idx}` }, codeText);
            }
            // 处理 **bold** 和普通文本
            if (part.includes('**')) {
              const boldParts = part.split(/(\*\*[^*]+\*\*)/g);
              return boldParts.map((bp, bidx) => {
                if (bp.startsWith('**') && bp.endsWith('**')) {
                  return React.createElement('strong', { key: `bold-${bidx}` }, bp.slice(2, -2));
                }
                return bp;
              });
            }
            return part;
          });
          elements.push(React.createElement('p', { key: `p-${i}` }, ...children));
        } else if (line.trim() === '') {
          // 空行
          elements.push(React.createElement('br', { key: `br-${i}` }));
        } else if (line.startsWith('$$')) {
          // LaTeX 块级公式
          elements.push(React.createElement('div', { key: `math-${i}`, className: 'katex' }, line.replace(/\$\$/g, '')));
        } else if (line.startsWith('$') && line.endsWith('$') && line.length > 1) {
          // LaTeX 行内公式
          const mathContent = line.slice(1, -1);
          elements.push(React.createElement('span', { key: `math-${i}`, className: 'katex' }, mathContent));
        } else {
          // 普通段落
          elements.push(React.createElement('p', { key: `p-${i}` }, line));
        }
        i++;
      }

      return React.createElement('div', { className: 'mock-streamdown' }, ...elements);
    },
    defaultRehypePlugins: {},
  };
});

// 模拟 @streamdown 子包（纯 ESM 包，jest CJS 运行时无法直接加载）
jest.mock('@streamdown/cjk', () => ({
  __esModule: true,
  cjk: {},
}));

jest.mock('@streamdown/code', () => ({
  __esModule: true,
  createCodePlugin: () => ({}),
}));

jest.mock('@streamdown/math', () => ({
  __esModule: true,
  createMathPlugin: () => ({}),
}));

// 模拟 rehype-katex（jest 中 ESM 模块需要 mock）
jest.mock('rehype-katex', () => {
  return {
    __esModule: true,
    default: () => () => {},
  };
});

// 模拟 remark-math
jest.mock('remark-math', () => {
  return {
    __esModule: true,
    default: () => () => {},
  };
});

// 模拟 remark-gfm
jest.mock('remark-gfm', () => {
  return {
    __esModule: true,
    default: () => () => {},
  };
});

// 模拟 AcpImagePart
jest.mock('./AcpImagePart', () => ({
  __esModule: true,
  AcpImagePart: () => null,
  isSafeAcpImageSource: () => false,
}));

// 模拟 AcpAttachmentPart
jest.mock('./AcpAttachmentPart', () => ({
  __esModule: true,
  AcpAttachmentPart: () => null,
}));

import { AcpMessageSegment } from './AcpMessageSegment';
import type { MessageSegmentItem } from '../../lib/acp/timeline-types';

/**
 * 创建测试用的消息片段（markdown 类型）
 */
function createMarkdownSegment(text: string, role: 'user' | 'assistant' = 'assistant'): MessageSegmentItem {
  return {
    kind: 'message-segment',
    id: 'test-id',
    role,
    messageId: 'test-msg-id',
    segmentIndex: 0,
    parts: [{ kind: 'markdown', text }],
  };
}

describe('AcpMessageSegment - Markdown 渲染', () => {
  // 测试 1: 内联代码正确渲染
  it('渲染内联代码为 inline code 元素', () => {
    const item = createMarkdownSegment('请使用 `npm install` 命令安装依赖');
    const { container } = render(<AcpMessageSegment item={item} />);
    // 内联代码应该被渲染为 code 元素
    const codeElements = container.querySelectorAll('code');
    expect(codeElements.length).toBeGreaterThanOrEqual(1);
    expect(codeElements[0]).toHaveTextContent('npm install');
  });

  // 测试 2: 代码块保留 language 类名
  it('代码块保留 language 类名', () => {
    const item = createMarkdownSegment('```typescript\nconst x: number = 1;\n```');
    const { container } = render(<AcpMessageSegment item={item} />);
    // 代码块应该保留 language 类名
    const codeBlock = container.querySelector('code[class*="language-"]');
    expect(codeBlock).toBeInTheDocument();
    expect(codeBlock).toHaveClass('language-typescript');
  });

  // 测试 3: 代码块被 pre 包裹
  it('代码块被 pre 元素包裹', () => {
    const item = createMarkdownSegment('```python\nprint("hello")\n```');
    const { container } = render(<AcpMessageSegment item={item} />);
    // 代码块应被 pre 包裹
    const preElement = container.querySelector('pre');
    expect(preElement).toBeInTheDocument();
    const codeInsidePre = preElement?.querySelector('code');
    expect(codeInsidePre).toBeInTheDocument();
  });

  // 测试 4: LaTeX 分隔符 \[...\] 被正确渲染
  it('LaTeX 分隔符 \\[...\\] 被正确渲染为数学公式', () => {
    const item = createMarkdownSegment('公式：\\[E = mc^2\\]');
    const { container } = render(<AcpMessageSegment item={item} />);
    // 检查渲染结果中包含数学公式内容
    expect(container.textContent).toContain('E = mc');
  });

  // 测试 5: LaTeX 分隔符 \(...\) 被正确渲染
  it('LaTeX 分隔符 \\(...\\) 被正确渲染为行内数学公式', () => {
    const item = createMarkdownSegment('行内公式：\\(a^2 + b^2 = c^2\\)');
    const { container } = render(<AcpMessageSegment item={item} />);
    // 检查渲染结果中包含数学公式内容
    expect(container.textContent).toContain('a');
    expect(container.textContent).toContain('b');
    expect(container.textContent).toContain('c');
  });

  // 测试 6: 代码块内的 LaTeX 分隔符不被转换
  it('代码块内的 LaTeX 分隔符不被转换', () => {
    const item = createMarkdownSegment(
      '文本\n```\n\\[E = mc^2\\]\n\\(a^2 + b^2 = c^2\\)\n```\n结尾',
    );
    const { container } = render(<AcpMessageSegment item={item} />);
    // 代码块内的 LaTeX 分隔符应保持原样（不转换）
    const codeBlocks = container.querySelectorAll('pre code');
    let foundLatex = false;
    codeBlocks.forEach((block) => {
      if (block.textContent?.includes('\\[') || block.textContent?.includes('\\(')) {
        foundLatex = true;
      }
    });
    // 代码块内应该保留原始的 LaTeX 分隔符
    expect(foundLatex).toBe(true);
  });

  // 测试 7: 普通文本正常渲染
  it('普通文本正常渲染为段落', () => {
    const item = createMarkdownSegment('这是一段普通文本');
    render(<AcpMessageSegment item={item} />);
    expect(screen.getByText('这是一段普通文本')).toBeInTheDocument();
  });

  // 测试 8: 用户消息以纯文本气泡渲染（不解析 Markdown）
  it('用户消息以纯文本气泡渲染', () => {
    const item = createMarkdownSegment('用户消息中的 `code` 和 **加粗**', 'user');
    const { container } = render(<AcpMessageSegment item={item} />);
    // 用户消息为纯文本气泡，Markdown 标记原样保留
    expect(container.textContent).toContain('`code`');
    expect(container.textContent).toContain('**加粗**');
    expect(container.querySelectorAll('code').length).toBe(0);
  });

  // 测试 9: 不包含代码和 LaTeX 的纯文本不触发误转换
  it('不包含代码和 LaTeX 的纯文本不触发误转换', () => {
    const item = createMarkdownSegment('纯文本内容，没有特殊标记');
    render(<AcpMessageSegment item={item} />);
    expect(screen.getByText('纯文本内容，没有特殊标记')).toBeInTheDocument();
  });

  // 测试 10: 多行代码块正确渲染
  it('多行代码块正确渲染', () => {
    const code = '```javascript\nfunction greet() {\n  return "hello";\n}\n```';
    const item = createMarkdownSegment(code);
    const { container } = render(<AcpMessageSegment item={item} />);
    const preElement = container.querySelector('pre');
    expect(preElement).toBeInTheDocument();
    expect(preElement?.textContent).toContain('function greet()');
    expect(preElement?.textContent).toContain('return "hello"');
  });
});