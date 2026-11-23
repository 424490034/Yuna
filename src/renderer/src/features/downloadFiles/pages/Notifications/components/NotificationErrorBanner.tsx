import React from 'react';
import { t } from '../../../i18n';
import { DownloaderButton } from '../../../components/ui/Button';
import { Alert } from '../../../components/ui/Feedback';
import {
  ErrorAction,
  ErrorBanner,
  ErrorDetail,
  ErrorText,
  ErrorTitle,
} from '../styles';
import type { NotificationErrorBannerProps } from '../types';

/**
 * 刷新失败错误横幅
 * @param props 横幅属性
 * @returns 错误横幅元素
 */
export const NotificationErrorBanner: React.FC<
  NotificationErrorBannerProps
> = ({ message, retrying, onRetry }: NotificationErrorBannerProps) => {
  return (
    <ErrorBanner>
      <Alert $tone="error" role="alert">
        <ErrorText>
          <ErrorTitle>{t('Failed to refresh notifications')}</ErrorTitle>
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
      </Alert>
    </ErrorBanner>
  );
};
