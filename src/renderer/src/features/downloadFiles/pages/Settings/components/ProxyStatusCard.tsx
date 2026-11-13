import React from 'react';
import type { GetAppliedProxyResponse } from '../../../../../apis/aria2/proxy';
import {
  Badge,
  BadgeRow,
  RowHint,
  StatusCard,
  StatusLine,
} from './PanelStyles';

/** 代理状态卡片属性 */
export interface ProxyStatusCardProps {
  /** 已应用代理 */
  applied?: GetAppliedProxyResponse;
}

/**
 * 代理状态卡片
 * @param props 属性
 * @returns 状态卡片
 */
export const ProxyStatusCard: React.FC<ProxyStatusCardProps> = ({
  applied,
}: ProxyStatusCardProps) => (
  <StatusCard>
    <StatusLine>
      <span>已应用下载代理</span>
      <span>
        {applied?.snapshot
          ? applied.snapshot.downloadProxy || '直连'
          : '未知（失败关闭）'}
      </span>
    </StatusLine>
    <StatusLine>
      <span>应用更新代理</span>
      <span>{applied?.snapshot?.updateAppProxy || '直连'}</span>
    </StatusLine>
    <StatusLine>
      <span>SOCKS5 桥接</span>
      <span>
        {applied?.bridge?.running
          ? `127.0.0.1:${applied.bridge.port}`
          : '未运行'}
      </span>
    </StatusLine>
    <BadgeRow>
      <Badge $tone={applied?.capabilities.download ? 'ok' : 'warn'}>
        下载 {applied?.capabilities.download ? '可用' : '不可用'}
      </Badge>
      <Badge $tone={applied?.capabilities.updateTrackers ? 'ok' : 'warn'}>
        Tracker {applied?.capabilities.updateTrackers ? '可用' : '不可用'}
      </Badge>
      <Badge $tone={applied?.capabilities.updateApp ? 'ok' : 'warn'}>
        应用更新 {applied?.capabilities.updateApp ? '可用' : '不可用'}
      </Badge>
      <Badge $tone={applied?.capabilities.plugins ? 'ok' : 'warn'}>
        插件 {applied?.capabilities.plugins ? '可用' : '不可用'}
      </Badge>
    </BadgeRow>
    {applied?.capabilities.pluginsReason ? (
      <RowHint>{applied.capabilities.pluginsReason}</RowHint>
    ) : null}
  </StatusCard>
);
