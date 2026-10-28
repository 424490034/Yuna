// info 抽屉渲染错误边界：捕获子组件渲染错误，防止整个抽屉白屏
import { Component, type ErrorInfo, type ReactNode } from 'react';
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';

// info 错误边界兜底视图 — 壳内渲染失败时的错误文案（跟随主题错误色）
const DrawerErrorSurface = styled.div`
  padding: 16px;
  color: ${Color.Error};
  font-size: ${FontSize.Small};
  font-family: monospace;
  white-space: pre-wrap;
  word-break: break-all;
`;

// info 错误标题
const DrawerErrorTitle = styled.strong`
  font-weight: ${FontWeight.SemiBold};
`;

// info 错误边界 Props
interface DrawerErrorBoundaryProps {
  // info 日志标签（如 TerminalAiDrawer）
  featureLabel: string;
  // info 被保护的抽屉内容
  children: ReactNode;
}

// info 错误边界状态
interface DrawerErrorBoundaryState {
  // info 是否已捕获渲染错误
  hasError: boolean;
  // info 错误文案
  errorMessage: string;
}

// info React 错误边界 — 捕获子组件渲染错误，防止整个抽屉白屏
export class DrawerErrorBoundary extends Component<
  DrawerErrorBoundaryProps,
  DrawerErrorBoundaryState
> {
  constructor(props: DrawerErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, errorMessage: error.message };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    // info 打印到 console 便于排查（打包环境 DevTools 可能不显示错误）
    console.error(
      `[${this.props.featureLabel}] 渲染错误:`,
      error.message,
      errorInfo.componentStack,
    );
  }

  render() {
    if (this.state.hasError) {
      return (
        <DrawerErrorSurface>
          <DrawerErrorTitle>抽屉渲染错误:</DrawerErrorTitle>
          {'\n'}
          {this.state.errorMessage}
        </DrawerErrorSurface>
      );
    }
    return this.props.children;
  }
}
