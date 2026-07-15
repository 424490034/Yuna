// info MessageErrorBoundary - React ErrorBoundary 包裹每个 Bubble，捕获渲染异常降级为错误卡片
import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';
// antd 按钮
import { Button } from 'antd';
// antd 图标
import { WarningOutlined } from '@ant-design/icons';
// 类型定义
import type { MessageErrorBoundaryProps, MessageErrorBoundaryState } from './ErrorBlock.types';
// 样式组件
import { ErrorCard, ErrorHeader, ErrorIcon, ErrorLabel, ErrorMessage } from './ErrorBlock.styles';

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
    // info 捕获到错误时降级渲染
    if (this.state.hasError) {
      return (
        <ErrorCard>
          {/* 头部 - 警告图标 + 标签 */}
          <ErrorHeader>
            <ErrorIcon>
              <WarningOutlined />
            </ErrorIcon>
            <ErrorLabel>渲染异常</ErrorLabel>
          </ErrorHeader>
          {/* 错误消息 */}
          <ErrorMessage>
            {this.state.error?.message || '消息渲染失败'}
          </ErrorMessage>
          {/* 重试按钮 */}
          <Button size="small" type="primary" onClick={this.handleRetry}>
            重试
          </Button>
        </ErrorCard>
      );
    }

    // info 正常渲染子组件
    return this.props.children;
  }
}
