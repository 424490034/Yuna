import React from 'react';
import { t } from '../../../i18n';
import { DownloaderButton } from '../../../components/ui/Button';
import { Alert } from '../../../components/ui/Feedback';
import {
  ErrorAction,
  ErrorBanner,
  ErrorCard,
  ErrorDetail,
  ErrorState,
  ErrorText,
  ErrorTitle,
} from '../errorStyles';

/** 插件错误视图参数 */
export interface PluginErrorViewProps {
  /** 错误标题 */
  title: string;
  /** 错误详情 */
  detail?: string;
  /** 是否正在重试 */
  retrying: boolean;
  /** 重试回调 */
  onRetry: () => void;
}

/**
 * 插件错误横幅
 * @param props 错误视图参数
 * @returns 错误横幅元素
 */
export const PluginErrorBanner: React.FC<PluginErrorViewProps> = ({
  title,
  detail,
  retrying,
  onRetry,
}: PluginErrorViewProps) => (
  <ErrorBanner>
    <Alert $tone="error" role="alert">
      <ErrorText>
        <ErrorTitle>{title}</ErrorTitle>
        {detail ? <ErrorDetail>{detail}</ErrorDetail> : null}
      </ErrorText>
      <ErrorAction>
        <DownloaderButton
          variant="outline"
          size="xs"
          loading={retrying}
          disabled={retrying}
          onClick={onRetry}
        >
          {t('Retry')}
        </DownloaderButton>
      </ErrorAction>
    </Alert>
  </ErrorBanner>
);

/**
 * 插件全页加载错误
 * @param props 错误视图参数
 * @returns 全页错误元素
 */
export const PluginLoadError: React.FC<PluginErrorViewProps> = ({
  title,
  detail,
  retrying,
  onRetry,
}: PluginErrorViewProps) => (
  <ErrorState>
    <ErrorCard $tone="error" role="alert">
      <ErrorText>
        <ErrorTitle>{title}</ErrorTitle>
        {detail ? <ErrorDetail>{detail}</ErrorDetail> : null}
      </ErrorText>
      <ErrorAction>
        <DownloaderButton
          variant="outline"
          size="xs"
          loading={retrying}
          disabled={retrying}
          onClick={onRetry}
        >
          {t('Retry')}
        </DownloaderButton>
      </ErrorAction>
    </ErrorCard>
  </ErrorState>
);
