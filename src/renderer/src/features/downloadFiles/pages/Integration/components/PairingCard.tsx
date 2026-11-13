import React from 'react';
import type { PairStatusResult } from '../../../../../../../main/utils/downloadBridge/types';
import { DownloaderButton } from '../../../components/ui/Button';
import {
  Actions,
  Card,
  CardDescription,
  CardTitle,
  Hint,
  InfoRow,
  Label,
  Mono,
  PairingCode,
  StatusBadge,
  Value,
} from '../styles';
import { browserLabel, formatTime, pairPhaseText, remainingSeconds } from '../utils';

/** 配对卡片属性 */
interface PairingCardProps {
  /** 当前配对状态 */
  pair: PairStatusResult | null;
  /** 生成配对码是否加载中 */
  pairLoading: boolean;
  /** 确认操作是否加载中 */
  actionLoading: boolean;
  /** 生成配对码 */
  onStart: () => void;
  /** 批准 */
  onApprove: () => void;
  /** 拒绝 */
  onDeny: () => void;
}

/** 失败原因文案 */
const REASON_TEXT: Record<string, string> = {
  'invalid-code': '配对码不正确',
  'code-expired': '配对码已过期',
  'too-many-attempts': '配对码错误次数过多，请重新生成',
  denied: '已拒绝该扩展',
  timeout: '配对超时，请重新生成配对码',
  'rate-limited': '请求过于频繁，请稍后重试',
  'origin-rejected': '扩展来源校验失败',
  'extension-rejected': '扩展身份校验失败',
  protocol: '协议异常，请重试',
};

/**
 * 配对卡片
 * @param props 组件属性
 * @returns 配对卡片
 */
export const PairingCard: React.FC<PairingCardProps> = ({
  pair,
  pairLoading,
  actionLoading,
  onStart,
  onApprove,
  onDeny,
}: PairingCardProps) => {
  const phase = pair?.status;
  const isAwaiting = phase === 'awaiting-confirmation';
  const isPending = phase === 'pending';
  const isApproved = phase === 'approved';
  const remaining = pair && isPending ? remainingSeconds(pair.expiresAt) : 0;

  return (
    <Card>
      <CardTitle>扩展配对</CardTitle>
      <CardDescription>
        生成一次性配对码后，在浏览器扩展弹窗中输入。扩展提交后需要在此确认。
      </CardDescription>

      {isPending && pair?.formattedCode ? (
        <>
          <PairingCode>{pair.formattedCode}</PairingCode>
          <Hint>
            配对码将在 {remaining} 秒后失效，最多允许 {pair.attemptsRemaining} 次尝试。
          </Hint>
        </>
      ) : null}

      {isAwaiting && pair?.request ? (
        <>
          <InfoRow>
            <Label>浏览器</Label>
            <Value>{browserLabel(pair.request.browser)}</Value>
          </InfoRow>
          <InfoRow>
            <Label>扩展 ID</Label>
            <Value>
              <Mono>{pair.request.extensionId}</Mono>
            </Value>
          </InfoRow>
          <InfoRow>
            <Label>安装标识</Label>
            <Value>
              <Mono>{pair.request.installationId}</Mono>
            </Value>
          </InfoRow>
          <InfoRow>
            <Label>来源</Label>
            <Value>
              <Mono>{pair.request.origin}</Mono>
            </Value>
          </InfoRow>
          <Hint>
            该扩展请求接入下载中心。仅在你确认来源可信时批准。
          </Hint>
        </>
      ) : null}

      {isApproved && pair?.client ? (
        <>
          <InfoRow>
            <Label>状态</Label>
            <Value>
              <StatusBadge $tone="ok">配对完成</StatusBadge>
            </Value>
          </InfoRow>
          <InfoRow>
            <Label>扩展 ID</Label>
            <Value>
              <Mono>{pair.client.extensionId}</Mono>
            </Value>
          </InfoRow>
          <InfoRow>
            <Label>批准时间</Label>
            <Value>{formatTime(pair.client.createdAt)}</Value>
          </InfoRow>
        </>
      ) : null}

      {pair && (phase === 'denied' || phase === 'expired' || phase === 'failed') ? (
        <Hint $error>
          {pairPhaseText(phase)}
          {pair.reason ? `：${REASON_TEXT[pair.reason] ?? pair.reason}` : ''}
        </Hint>
      ) : null}

      {phase === 'pending' || phase === 'awaiting-confirmation' ? (
        <Hint>
          {phase === 'pending'
            ? '等待扩展提交配对码。'
            : `等待确认，剩余 ${remainingSeconds(pair?.expiresAt ?? 0)} 秒。`}
        </Hint>
      ) : null}

      <Actions>
        {isAwaiting ? (
          <>
            <DownloaderButton
              variant="primary"
              loading={actionLoading}
              onClick={onApprove}
            >
              允许
            </DownloaderButton>
            <DownloaderButton
              variant="destructive"
              disabled={actionLoading}
              onClick={onDeny}
            >
              拒绝
            </DownloaderButton>
          </>
        ) : (
          <DownloaderButton
            variant="primary"
            loading={pairLoading}
            onClick={onStart}
          >
            {isPending || isAwaiting ? '重新生成配对码' : '生成配对码'}
          </DownloaderButton>
        )}
      </Actions>
    </Card>
  );
};
