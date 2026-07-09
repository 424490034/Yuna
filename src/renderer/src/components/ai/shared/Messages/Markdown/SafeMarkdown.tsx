// info SafeMarkdown — XMarkdown 的错误边界包装
// info L8: 当 Markdown 渲染失败（不闭合代码块、异常 latex、非法语法）时降级为 <pre> 纯文本
// info 避免单条消息渲染失败导致整个 BubbleContent 崩溃
import React, { Component } from 'react';
import XMarkdown from '@ant-design/x-markdown';
import Latex from '@ant-design/x-markdown/plugins/Latex';
import styled from 'styled-components';
import { Color } from '../../../../../styles/Color';

// info XMarkdown 默认配置：支持数学公式渲染
const DEFAULT_MARKDOWN_CONFIG = { extensions: Latex() };

// info 降级纯文本容器 — 保持等宽字体不丢失格式
const FallbackContainer = styled.pre`
  margin: 0;
  padding: 8px 12px;
  background: ${Color.BackgroundSecondary};
  color: ${Color.TextPrimary};
  font-family: 'Cascadia Code', 'Fira Code', 'Courier New', monospace;
  font-size: 13px;
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-word;
  border-radius: 6px;
  border: 1px solid ${Color.BorderColor};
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

// info SafeMarkdown Props — 与 XMarkdown 主要 props 对齐
export interface SafeMarkdownProps {
  // info Markdown 文本内容
  children: string;
  // info 是否流式输出（透传到 XMarkdown）
  streaming?: { hasNextChunk: boolean; enableAnimation: boolean };
  // info Markdown 配置（透传到 XMarkdown）
  config?: typeof DEFAULT_MARKDOWN_CONFIG;
  // info 自定义组件映射（透传到 XMarkdown）
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  components?: Record<string, any>;
  // info className（透传到 XMarkdown）
  className?: string;
  // info 是否在新标签打开链接（透传到 XMarkdown）
  openLinksInNewTab?: boolean;
  // info 段落标签（透传到 XMarkdown，类型需与 XMarkdown paragraphTag 兼容）
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  paragraphTag?: any;
}

// info SafeMarkdown 错误边界类
export class SafeMarkdown extends Component<SafeMarkdownProps, SafeMarkdownState> {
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
        config={config ?? DEFAULT_MARKDOWN_CONFIG}
        streaming={streaming}
        openLinksInNewTab={openLinksInNewTab}
        components={components}
        className={className}
      >
        {children}
      </XMarkdown>
    );
  }
}
