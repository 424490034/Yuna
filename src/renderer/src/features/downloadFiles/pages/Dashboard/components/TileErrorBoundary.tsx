import { t } from '../../../i18n';
import React, { Component, type ErrorInfo, type ReactNode } from 'react';
import styled from 'styled-components';
import { DownloaderTheme } from '../../../styles/tokens';

/** 降级容器 */
const Fallback = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  height: 100%;
  min-height: 112px;
  padding: 16px;
  border-radius: var(--dl-tile-radius);
  border: 1px dashed color-mix(in srgb, var(--dl-destructive) 45%, transparent);
  background: color-mix(in srgb, var(--dl-destructive) 6%, var(--dl-card));
  text-align: center;
`;

/** 降级标题 */
const Title = styled.span`
  font-size: ${DownloaderTheme.fontSize.small};
  font-weight: ${DownloaderTheme.fontWeight.medium};
  color: var(--dl-foreground);
`;

/** 降级说明 */
const Hint = styled.span`
  font-size: ${DownloaderTheme.fontSize.tiny};
  line-height: 1.5;
  color: var(--dl-muted-foreground);
`;

/** 重试按钮 */
const RetryButton = styled.button`
  border: 1px solid var(--dl-border);
  border-radius: 6px;
  padding: 3px 10px;
  background: var(--dl-secondary);
  color: var(--dl-foreground);
  font-size: ${DownloaderTheme.fontSize.tiny};
  cursor: pointer;

  &:hover {
    border-color: var(--dl-ring);
  }
`;

/** 错误边界属性 */
export interface TileErrorBoundaryProps {
  /** 磁贴名称 */
  tile: string;
  /** 子元素 */
  children: ReactNode;
}

/** 错误边界状态 */
interface TileErrorBoundaryState {
  /** 捕获的错误 */
  error: Error | null;
}

/**
 * 磁贴错误边界
 * 单个磁贴渲染异常时降级展示，不影响其他磁贴
 */
export class TileErrorBoundary extends Component<
  TileErrorBoundaryProps,
  TileErrorBoundaryState
> {
  state: TileErrorBoundaryState = { error: null };

  /**
   * 捕获子组件错误
   * @param error 错误
   * @returns 新状态
   */
  static getDerivedStateFromError(error: Error): TileErrorBoundaryState {
    return { error };
  }

  /**
   * 记录错误详情
   * @param error 错误
   * @param info 错误信息
   */
  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error(`TileErrorBoundary[${this.props.tile}]`, error, info);
  }

  // 重试渲染
  private handleRetry = (): void => {
    this.setState({ error: null });
  };

  render(): ReactNode {
    const { error } = this.state;
    if (!error) {
      return this.props.children;
    }

    return (
      <Fallback role="alert">
        <Title>{this.props.tile}{t("Failed to load tile")}</Title>
        <Hint>{t("This tile is degraded; other tiles are unaffected")}</Hint>
        <RetryButton type="button" onClick={this.handleRetry}>
          {t("Retry")}
        </RetryButton>
      </Fallback>
    );
  }
}
