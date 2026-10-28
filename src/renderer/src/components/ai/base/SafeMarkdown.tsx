// info SafeMarkdown — XMarkdown 的错误边界包装
// info L8: 当 Markdown 渲染失败（不闭合代码块、异常 latex、非法语法）时降级为 <pre> 纯文本
// info 避免单条消息渲染失败导致整个 BubbleContent 崩溃
// info 主题 class 自动选择：优先使用 theme prop，未传入时跟随用户主题，消除调用方反转风险
import React, { Component, type JSX } from 'react';
import XMarkdown from '@ant-design/x-markdown';
import type { XMarkdownProps } from '@ant-design/x-markdown';
import Latex from '@ant-design/x-markdown/plugins/Latex';
import styled from 'styled-components';
// 用户主题上下文（中性依赖，不绑定 AI 局部主题）
import { useUserThemeContext } from '../../../providers/userThemeConfig';
import { Theme } from '../../../consts/theme';
// 等宽字体 token
import { FontFamily } from '../../../styles/FontFamily';
// 圆角 token
import { Radius } from '../../../styles/Radius';
// 间距 token
import { Spacing } from '../../../styles/Spacing';

// info XMarkdown 默认配置：支持数学公式渲染 + 标题 ID 注入
// info 标题 ID 用于 MessageOutline 目录导航（document.getElementById 匹配）
const DEFAULT_MARKDOWN_CONFIG = {
  extensions: Latex(),
  renderer: {
    // info 为 h1-h6 注入 ID：heading-{title-slug}，匹配 MessageOutline 生成的 anchorId
    heading({ tokens, depth }: { tokens: Array<{ text?: string }>; depth: number }) {
      const text = tokens.map((t: { text?: string }) => t.text || '').join('');
      const id = `heading-${text
        .toLowerCase()
        .replace(/[^a-z0-9\u4e00-\u9fa5\s-]/g, '')
        .replace(/\s+/g, '-')}`;
      // info 转义 HTML 特殊字符防止 XSS（标题内容来自模型输出，可能含恶意 HTML）
      const escapedText = text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
      return `<h${depth} id="${id}">${escapedText}</h${depth}>\n`;
    },
  },
};

// info 降级纯文本容器 — 保持等宽字体不丢失格式
const FallbackContainer = styled.pre`
  margin: 0;
  padding: ${Spacing.SM} ${Spacing.MD};
  background: var(--background-secondary);
  color: var(--text-primary);
  font-family: ${FontFamily.Mono};
  font-size: 13px;
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-word;
  border-radius: ${Radius.Medium};
  border: 1px solid var(--border-color);
`;

// info 错误边界状态
interface SafeMarkdownState {
  // info 是否处于错误状态（已降级渲染）
  hasError: boolean;
  // info 错误信息（用于日志/调试）
  errorMessage: string;
  // info 触发降级的内容快照（用于日志）
  contentSnapshot: string;
}

// info SafeMarkdown Props — 与 XMarkdown 主要 props 保持一致
export interface SafeMarkdownProps {
  // info Markdown 文本内容
  children: string;
  // info 是否流式输出（透传到 XMarkdown）
  streaming?: XMarkdownProps['streaming'];
  // info Markdown 配置（透传到 XMarkdown）
  config?: Partial<typeof DEFAULT_MARKDOWN_CONFIG>;
  // info 自定义组件映射（透传到 XMarkdown，兼容现有自定义渲染器签名）
  components?: Record<string, React.ElementType>;
  // info 额外 className（与自动主题 class 合并）
  className?: string;
  // info 是否在新标签打开链接（透传到 XMarkdown）
  openLinksInNewTab?: boolean;
  // info 段落标签（透传到 XMarkdown）
  paragraphTag?: XMarkdownProps['paragraphTag'];
  // info 显式主题（AI 局部主题场景由调用方传入，未传入时跟随用户主题）
  theme?: Theme;
}

// info SafeMarkdown 错误边界类（内部组件，不直接导出）
class SafeMarkdownInner extends Component<SafeMarkdownProps, SafeMarkdownState> {
  constructor(props: SafeMarkdownProps) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
      contentSnapshot: '',
    };
  }

  // info 捕获子组件渲染错误，记录并触发降级渲染
  static getDerivedStateFromError(error: Error): Partial<SafeMarkdownState> {
    return {
      hasError: true,
      errorMessage: error instanceof Error ? error.message : String(error),
    };
  }

  // info 内容变化时重置错误状态（让新的流式 chunk 尝试再次渲染）
  componentDidUpdate(prevProps: SafeMarkdownProps): void {
    if (this.state.hasError && prevProps.children !== this.props.children) {
      this.setState({
        hasError: false,
        errorMessage: '',
        contentSnapshot: '',
      });
    }
  }

  // info 错误日志（仅在开发环境输出，避免生产噪音）
  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    const snapshot = this.props.children.slice(0, 200);
    // info eslint 控制台 — 仅 dev 环境输出，避免渲染进程日志污染
    if (process.env.NODE_ENV === 'development') {
      // eslint-disable-next-line no-console
      console.warn(
        `[SafeMarkdown] 渲染失败，降级为纯文本: ${error.message}`,
        {
          componentStack: info.componentStack?.slice(0, 200),
          contentSnapshot: snapshot,
        },
      );
    }
    this.setState({ contentSnapshot: snapshot });
  }

  render(): JSX.Element {
    const { children, streaming, config, components, className, openLinksInNewTab, paragraphTag } = this.props;

    // info 降级渲染：纯文本 <pre>
    if (this.state.hasError) {
      return <FallbackContainer>{children}</FallbackContainer>;
    }

    // info 正常渲染：XMarkdown
    return (
      <XMarkdown
        paragraphTag={paragraphTag}
        config={(config ?? DEFAULT_MARKDOWN_CONFIG) as React.ComponentProps<typeof XMarkdown>['config']}
        streaming={streaming}
        openLinksInNewTab={openLinksInNewTab}
        components={components as XMarkdownProps['components']}
        className={className}
      >
        {children}
      </XMarkdown>
    );
  }
}

/**
 * SafeMarkdown 导出组件 — 自动注入主题 class 的函数式包装器
 * 优先使用 theme prop，未传入时跟随当前用户主题；消除调用方手动传入导致反转的风险
 */
export function SafeMarkdown(props: SafeMarkdownProps): JSX.Element {
  // 获取当前用户主题（中性上下文，AI 局部主题由调用方通过 theme prop 传入）
  const { theme: userTheme } = useUserThemeContext();
  // 解析最终主题：显式 prop 优先，否则跟随用户主题
  const theme = props.theme ?? userTheme;
  // 自动选择 Markdown 主题 class — 深色主题用 dark，浅色主题用 light
  const themeClass = theme === Theme.Dark ? 'x-markdown-dark' : 'x-markdown-light';
  // 合并主题 class 与外部传入的额外 class
  const mergedClassName = props.className
    ? `${themeClass} ${props.className}`
    : themeClass;

  return <SafeMarkdownInner {...props} className={mergedClassName} />;
}
