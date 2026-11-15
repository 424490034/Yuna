import { t } from '../../i18n';
import React from 'react';
import styled from 'styled-components';
import { DownloaderButton } from '../ui/Button';
import { DownloaderTheme } from '../../styles/tokens';

/** 根容器 */
const Root = styled.div`
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 32px;
  text-align: center;
`;

/** 标题 */
const Title = styled.h2`
  margin: 0;
  font-size: ${DownloaderTheme.fontSize.panel};
  font-weight: ${DownloaderTheme.fontWeight.semibold};
`;

/** 描述 */
const Description = styled.p`
  margin: 0;
  max-width: 480px;
  color: var(--dl-muted-foreground);
  font-size: ${DownloaderTheme.fontSize.small};
  line-height: 1.6;
  overflow-wrap: anywhere;
`;

/** 属性 */
interface PageErrorBoundaryProps {
  /** 子元素 */
  children: React.ReactNode;
}

/** 状态 */
interface PageErrorBoundaryState {
  /** 错误 */
  error: Error | null;
}

/**
 * 页面错误边界
 * 避免单个页面异常导致整个下载中心白屏
 */
export class PageErrorBoundary extends React.Component<
  PageErrorBoundaryProps,
  PageErrorBoundaryState
> {
  /**
   * 初始化状态
   * @param props 属性
   */
  constructor(props: PageErrorBoundaryProps) {
    super(props);
    this.state = { error: null };
  }

  /**
   * 捕获错误后更新状态
   * @param error 错误
   * @returns 新状态
   */
  static getDerivedStateFromError(error: Error): PageErrorBoundaryState {
    return { error };
  }

  /**
   * 渲染
   * @returns 页面或错误提示
   */
  render() {
    if (!this.state.error) {
      return this.props.children;
    }
    return (
      <Root>
        <Title>{t("Failed to load page")}</Title>
        <Description>{this.state.error.message || t("Unknown error")}</Description>
        <DownloaderButton
          size="xs"
          variant="outline"
          onClick={() => this.setState({ error: null })}
        >
          {t("Retry")}
        </DownloaderButton>
      </Root>
    );
  }
}
