import React from 'react';
import type { BridgeHealthInfo } from '../../../../../../../main/utils/downloadBridge/types';
import {
  Card,
  CardDescription,
  CardTitle,
  InfoRow,
  Label,
  Mono,
  StatusBadge,
  Value,
} from '../styles';

/** 桥接状态卡片属性 */
interface BridgeStatusCardProps {
  /** 桥接状态 */
  health: BridgeHealthInfo | null;
}

/**
 * 桥接状态卡片
 * @param props 组件属性
 * @returns 状态卡片
 */
export const BridgeStatusCard: React.FC<BridgeStatusCardProps> = ({
  health,
}: BridgeStatusCardProps) => {
  const running = Boolean(health?.running);
  return (
    <Card>
      <CardTitle>本地桥状态</CardTitle>
      <CardDescription>
        扩展只通过本机回环地址与下载中心通信，令牌不会出现在 URL 查询串中。
      </CardDescription>
      <InfoRow>
        <Label>运行状态</Label>
        <Value>
          <StatusBadge $tone={running ? 'ok' : 'error'}>
            {running ? '运行中' : '未运行'}
          </StatusBadge>
        </Value>
      </InfoRow>
      <InfoRow>
        <Label>HTTP 地址</Label>
        <Value>
          <Mono>{health?.address ?? '-'}</Mono>
        </Value>
      </InfoRow>
      <InfoRow>
        <Label>WebSocket 地址</Label>
        <Value>
          <Mono>{health?.wsUrl ?? '-'}</Mono>
        </Value>
      </InfoRow>
      <InfoRow>
        <Label>可信扩展</Label>
        <Value>
          {health ? `${health.clientCount} 个，${health.connectedCount} 个在线` : '-'}
        </Value>
      </InfoRow>
      <InfoRow>
        <Label>协议版本</Label>
        <Value>v{health?.protocolVersion ?? 1}</Value>
      </InfoRow>
    </Card>
  );
};
