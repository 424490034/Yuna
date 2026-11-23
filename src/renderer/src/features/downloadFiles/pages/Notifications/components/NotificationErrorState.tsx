import React from 'react';
import { t } from '../../../i18n';
import { DownloaderButton } from '../../../components/ui/Button';
import {
  ErrorAction,
  ErrorCard,
  ErrorDetail,
  ErrorState,
  ErrorText,
  ErrorTitle,
} from '../styles';
import type { NotificationErrorStateProps } from '../types';

/**
 * 全页加载失败态
 * @param props 错误态属性
 * @returns 错误态元素
 */
export const NotificationErrorState: React.FC<NotificationErrorStateProps> = ({
  message,
  retrying,
  onRetry,
}: NotificationErrorStateProps) => {
  return (
    <ErrorState>
      <ErrorCard $tone="error" role="alert">
        <ErrorText>
          <ErrorTitle>{t('Failed to load notifications')}</ErrorTitle>
          {message ? <ErrorDetail>{message}</ErrorDetail> : null}
        </ErrorText>
        <ErrorAction>
          <DownloaderButton
            variant="outline"
            size="xs"
            loading={retrying}
            disabled={retrying}
            onClick={() => void onRetry()}
          >
            {t('Retry')}
          </DownloaderButton>
        </ErrorAction>
      </ErrorCard>
    </ErrorState>
  );
};
