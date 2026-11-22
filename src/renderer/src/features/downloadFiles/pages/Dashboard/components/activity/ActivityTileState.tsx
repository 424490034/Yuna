import { t } from '../../../../i18n';
import React from 'react';
import styled from 'styled-components';
import { DownloaderTheme } from '../../../../styles/tokens';
import type { DashboardLoadState } from '../../hooks/useDashboardData';

/** 状态区块 */
const StateBlock = styled.div`
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  min-height: 96px;
  color: var(--dl-muted-foreground);
  font-size: ${DownloaderTheme.fontSize.micro};
  text-align: center;
`;

/** 重试按钮 */
const RetryButton = styled.button`
  border: 1px solid var(--dl-border);
  border-radius: 999px;
  padding: 1px 10px;
  background: transparent;
  color: var(--dl-foreground);
  font-size: ${DownloaderTheme.fontSize.tiny};
  cursor: pointer;

  &:hover {
    border-color: var(--dl-ring);
  }
`;

/** 活动状态属性 */
export interface ActivityTileStateProps {
  /** 数据状态 */
  state: DashboardLoadState;
  /** 重试 */
  onRetry: () => void;
}

/**
 * 活动磁贴状态
 * 展示加载中或不可用状态
 * @param props 状态属性
 * @returns 状态元素
 */
export const ActivityTileState: React.FC<ActivityTileStateProps> = ({
  state,
  onRetry,
}: ActivityTileStateProps) => {
  if (state === 'loading') {
    return (
      <StateBlock role="status" aria-live="polite">
        {t('Loading activity data...')}
      </StateBlock>
    );
  }
  if (state === 'unavailable') {
    return (
      <StateBlock role="alert">
        {t('Activity data unavailable')}
        <RetryButton type="button" onClick={onRetry}>
          {t('Retry')}
        </RetryButton>
      </StateBlock>
    );
  }
  return null;
};
