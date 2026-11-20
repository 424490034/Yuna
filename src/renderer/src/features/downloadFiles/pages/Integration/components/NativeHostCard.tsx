import { t } from '../../../i18n';
import React from 'react';
import { DownloaderButton } from '../../../components/ui/Button';
import type { NativeHostBrowser } from '../../../../../../../main/utils/downloadBridge/nativeHost/types';
import type { NativeHostCardProps } from '../types';
import {
  Actions,
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
  Field,
  FieldGrid,
  FieldInput,
  FieldLabel,
  Hint,
  InfoRow,
  Label,
  Mono,
  StatusBadge,
  Value,
} from '../styles';

/** 浏览器展示名称 */
const BROWSER_LABELS: Record<NativeHostBrowser, string> = {
  chrome: 'Chrome',
  edge: 'Edge',
  firefox: 'Firefox',
};

/** 浏览器输入提示 */
const BROWSER_PLACEHOLDERS: Record<NativeHostBrowser, string> = {
  chrome: 'chrome-extension:// ID',
  edge: 'chrome-extension:// ID',
  firefox: 'download-bridge@yuna.local',
};

/**
 * 解析浏览器输入提示
 * @param browser 浏览器类型
 * @param status 原生主机状态
 * @returns 输入提示
 */
const resolvePlaceholder = (
  browser: NativeHostBrowser,
  status: NativeHostCardProps['status'],
): string => {
  const identity = status?.fixedExtensionIds;
  const value = identity ? identity[browser] : '';
  return value || BROWSER_PLACEHOLDERS[browser];
};

/**
 * 原生消息主机卡片
 * @param props 组件属性
 * @returns 卡片内容
 */
export const NativeHostCard: React.FC<NativeHostCardProps> = (
  props: NativeHostCardProps,
) => {
  const {
    status,
    ids,
    loading,
    installLoading,
    uninstallLoading,
    message,
    onRefresh,
    onInstall,
    onUninstall,
    onIdChange,
  } = props;
  const supported = Boolean(status?.supported);
  const registeredCount =
    status?.browsers.filter((item) => item.registered).length ?? 0;
  const tone = !supported ? 'muted' : registeredCount > 0 ? 'ok' : 'warn';
  const badgeText = !supported
    ? t('Unsupported platform')
    : registeredCount > 0
      ? t('Installed')
      : t('Not installed');
  const browsers: NativeHostBrowser[] = ['chrome', 'edge', 'firefox'];
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t('Native messaging host')}</CardTitle>
        <StatusBadge $tone={tone}>{badgeText}</StatusBadge>
      </CardHeader>
      <CardDescription>
        {t(
          'When available, the extension prefers the native messaging host and falls back to the local bridge. The host only forwards validated download messages to the loopback bridge.',
        )}
      </CardDescription>
      <InfoRow>
        <Label>{t('Host name')}</Label>
        <Value>
          <Mono>{status?.hostName ?? '-'}</Mono>
        </Value>
      </InfoRow>
      <InfoRow>
        <Label>{t('Install directory')}</Label>
        <Value>
          <Mono>{status?.installDirectory ?? '-'}</Mono>
        </Value>
      </InfoRow>
      {status
        ? browsers.map((browser) => {
            const item = status.browsers.find(
              (entry) => entry.browser === browser,
            );
            return (
              <InfoRow key={browser}>
                <Label>{BROWSER_LABELS[browser]}</Label>
                <Value>
                  <StatusBadge $tone={item?.registered ? 'ok' : 'warn'}>
                    {item?.registered ? t('Host registered') : t('Host missing')}
                  </StatusBadge>
                </Value>
              </InfoRow>
            );
          })
        : null}
      <FieldGrid>
        {browsers.map((browser) => (
          <Field key={browser}>
            <FieldLabel>{BROWSER_LABELS[browser]}</FieldLabel>
            <FieldInput
              value={ids[browser]}
              placeholder={resolvePlaceholder(browser, status)}
              disabled={!supported || installLoading}
              onChange={(event) => onIdChange(browser, event.target.value)}
            />
          </Field>
        ))}
      </FieldGrid>
      <Actions>
        <DownloaderButton loading={loading} onClick={onRefresh}>
          {t('Refresh')}
        </DownloaderButton>
        <DownloaderButton
          loading={installLoading}
          disabled={!supported || uninstallLoading}
          onClick={onInstall}
        >
          {t('Install or update host')}
        </DownloaderButton>
        <DownloaderButton
          loading={uninstallLoading}
          disabled={!supported || installLoading || registeredCount === 0}
          onClick={onUninstall}
        >
          {t('Uninstall host')}
        </DownloaderButton>
      </Actions>
      {status?.warnings.length ? (
        <Hint $error>{status.warnings.join(' ')}</Hint>
      ) : null}
      {message ? <Hint $error={message.error}>{message.text}</Hint> : null}
    </Card>
  );
};
