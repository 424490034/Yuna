// info MessageErrorBoundary - React ErrorBoundary 包裹每个 Bubble，捕获渲染异常降级为错误卡片
import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
// Task 6: 使用 BlockErrorFallback 作为降级回退组件
import { BlockErrorFallback } from '../BlockErrorFallback/BlockErrorFallback';
// 类型定义
import type { MessageErrorBoundaryProps, MessageErrorBoundaryState } from './ErrorBlock.types';

/** MessageErrorBoundary 组件 - 捕获子组件渲染异常，降级为错误卡片 */
export class MessageErrorBoundary extends Component<MessageErrorBoundaryProps, MessageErrorBoundaryState> {
  /** 初始化状态 */
  constructor(props: MessageErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  /** 静态方法 - 捕获错误时更新状态 */
  static getDerivedStateFromError(error: Error): MessageErrorBoundaryState {
    return { hasError: true, error };
  }

  /** 错误边界捕获 - 记录错误信息（不输出到 console 以避免测试噪音） */
  componentDidCatch(error: Error, _errorInfo: ErrorInfo): void {
    // info 错误信息存储在 state 中，此处可扩展为上报日志
    void error;
    void _errorInfo;
  }

  /** 重试 - 重置状态重新渲染子组件 */
  handleRetry = (): void => {
    this.setState({ hasError: false, error: null });
    this.props.onRetry?.();
  };

  /** 渲染 - 正常时渲染子组件，异常时降级为错误卡片 */
  render(): ReactNode {
    // info 捕获到错误时降级渲染 — 使用 BlockErrorFallback 组件
    if (this.state.hasError && this.state.error) {
      return (
        <BlockErrorFallback
          error={this.state.error}
          resetErrorBoundary={this.handleRetry}
        />
      );
    }

    // info 正常渲染子组件
    return this.props.children;
  }
}