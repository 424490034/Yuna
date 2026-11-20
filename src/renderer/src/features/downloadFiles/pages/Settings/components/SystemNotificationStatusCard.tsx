import { t } from '../../../i18n';
import React, { useCallback, useEffect } from 'react';
import styled from 'styled-components';
import { useGetSystemNotificationStatus } from '../../../../../apis/aria2/downloader';
import { DownloaderButton } from '../../../components/ui/Button';
import { Spinner } from '../../../components/ui/Feedback';
import { DownloaderTheme } from '../../../styles/tokens';
import type { SystemNotificationStatusResponse } from '../../../../../../../main/utils/nodeServer/server/aria2/notification/systemNotificationStatusModel';
import type {
  SystemNotificationAuthorization,
  SystemNotificationCapability,
} from '../../../../../../../main/utils/aria2/notice/systemNotificationCapability';

/** 状态卡片 */
const Card = styled.section`
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 18px;
  border: 1px solid var(--dl-border);
  border-radius: 10px;
  background: var(--dl-card);
`;

/** 卡片头部 */
const Header = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
`;

/** 卡片标题 */
const Title = styled.h3`
  margin: 0;
  font-size: ${DownloaderTheme.fontSize.form};
  font-weight: ${DownloaderTheme.fontWeight.semibold};
  line-height: 1.4;
`;

/** 状态行 */
const Row = styled.div`
  display: grid;
  grid-template-columns: 132px minmax(0, 1fr);
  align-items: start;
  gap: 12px;
  font-size: ${DownloaderTheme.fontSize.small};
  line-height: 1.5;
`;

/** 状态标签 */
const Label = styled.span`
  color: var(--dl-muted-foreground);
`;

/** 状态值 */
const Value = styled.span`
  color: var(--dl-foreground);
  word-break: break-word;
`;

/** 降级提示 */
const Degraded = styled.div`
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: ${DownloaderTheme.fontSize.small};
  line-height: 1.5;
  color: var(--dl-destructive);
`;

/** 辅助文本 */
const Hint = styled.span`
  font-size: ${DownloaderTheme.fontSize.tiny};
  line-height: 1.6;
  color: var(--dl-muted-foreground);
`;

/** 授权状态文案映射 */
const AUTHORIZATION_KEYS: Record<SystemNotificationAuthorization, string> = {
  authorized: 'Authorized',
  denied: 'Denied',
  'not-determined': 'Not determined',
  provisional: 'Provisional',
  unknown: 'Unknown',
  unsupported: 'Unsupported',
};

/**
 * 将能力快照转为支持状态文案
 * @param capability 能力快照
 * @returns 支持状态文案
 */
const describeSupported = (
  capability: SystemNotificationCapability | null,
): string => {
  if (!capability) {
    return t('Unknown');
  }
  return capability.supported ? t('Supported') : t('Not supported');
};

/**
 * 将能力快照转为授权状态文案
 * @param capability 能力快照
 * @returns 授权状态文案
 */
const describeAuthorization = (
  capability: SystemNotificationCapability | null,
): string => {
  if (!capability) {
    return t('Unknown');
  }
  return t(AUTHORIZATION_KEYS[capability.authorization]);
};

/**
 * 格式化时间戳
 * @param at 时间戳
 * @returns 本地时间文本
 */
const formatTime = (at: number): string =>
  new Date(at).toLocaleString(undefined, {
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

/**
 * 系统通知当前静默状态
 * @param data 状态响应
 * @returns 静默状态文案
 */
const describeQuietState = (
  data: SystemNotificationStatusResponse | undefined,
): string => {
  if (!data) {
    return t('Unknown');
  }
  return data.quietActive ? t('Quiet hours active') : t('Outside quiet hours');
};

/**
 * 系统通知状态卡片
 * 展示支持、授权、最近失败与静默状态，并支持重新检查
 * @returns 状态卡片元素
 */
export const SystemNotificationStatusCard: React.FC = () => {
  const [result, refetch] = useGetSystemNotificationStatus(true);
  const data = result.data;

  // 打开设置时自动查询一次真实能力状态
  useEffect(() => {
    void refetch();
  }, [refetch]);

  // 手动重新检查，loading 由请求状态驱动
  const handleRecheck = useCallback(() => {
    void refetch();
  }, [refetch]);

  return (
    <Card>
      <Header>
        <Title>{t('System notification status')}</Title>
        <DownloaderButton
          size="xs"
          variant="outline"
          loading={result.loading}
          onClick={handleRecheck}
        >
          {result.loading ? t('Rechecking...') : t('Recheck')}
        </DownloaderButton>
      </Header>
      {result.loading && !data ? (
        <Hint>
          <Spinner $size={12} /> {t('Checking system notification status...')}
        </Hint>
      ) : null}
      {result.error ? (
        <Degraded>
          <span>{t('Status query failed; notification flow is not blocked')}</span>
          <Hint>{t('Notifications are still written to the notification center')}</Hint>
        </Degraded>
      ) : null}
      {data?.degraded ? (
        <Degraded>
          <span>{data.degradationReason ?? t('Status degraded')}</span>
          <Hint>{t('Notifications are still written to the notification center')}</Hint>
        </Degraded>
      ) : null}
      {data ? (
        <>
          <Row>
            <Label>{t('Support status')}</Label>
            <Value>{describeSupported(data.capability)}</Value>
          </Row>
          <Row>
            <Label>{t('Authorization status')}</Label>
            <Value>{describeAuthorization(data.capability)}</Value>
          </Row>
          <Row>
            <Label>{t('Quiet hours')}</Label>
            <Value>
              {data.quietHours.enabled
                ? `${data.quietHours.start} - ${data.quietHours.end} · ${describeQuietState(data)}`
                : t('Disabled')}
            </Value>
          </Row>
          <Row>
            <Label>{t('Last suppressed')}</Label>
            <Value>
              {data.lastSuppressed
                ? `${formatTime(data.lastSuppressed.at)} · ${
                    data.lastSuppressed.reasonCode === 'quiet-hours'
                      ? t('Skipped during quiet hours')
                      : t('System notification switch is off')
                  }`
                : t('No suppressed notifications')}
            </Value>
          </Row>
          <Row>
            <Label>{t('Last display failure')}</Label>
            <Value>
              {data.lastFailure
                ? `${formatTime(data.lastFailure.at)} · ${data.lastFailure.reason}`
                : t('No recent display failure')}
            </Value>
          </Row>
          <Row>
            <Label>{t('Last checked')}</Label>
            <Value>{formatTime(data.checkedAt)}</Value>
          </Row>
        </>
      ) : null}
    </Card>
  );
};
