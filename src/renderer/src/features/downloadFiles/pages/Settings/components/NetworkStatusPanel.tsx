import React, { useCallback, useEffect, useState } from 'react';
import { DownloaderButton } from '../../../components/ui/Button';
import { Spinner } from '../../../components/ui/Feedback';
import {
  useGetNatExternalAddress,
  useGetNatStatus,
} from '../../../../../apis/aria2/tracker';
import { useGetNatCapabilities } from '../../../../../apis/aria2/nat';
import type { Aria2ExternalAddressResult } from '../../../../../apis/aria2/tracker';
import {
  Actions,
  Badge,
  BadgeRow,
  PanelSection,
  PanelTitle,
  RowHint,
  StatusCard,
  StatusLine,
} from './PanelStyles';

/**
 * 网络状态概览
 * 在通用网络设置上方展示 NAT 映射与外网地址状态
 */
export const NetworkStatusPanel: React.FC = () => {
  const [statusResult, refetchStatus] = useGetNatStatus(true);
  const [capabilitiesResult] = useGetNatCapabilities();
  const [externalResult, probeExternal] = useGetNatExternalAddress();
  const [external, setExternal] = useState<Aria2ExternalAddressResult | null>(
    null,
  );

  // 首次读取 NAT 状态
  useEffect(() => {
    void refetchStatus();
  }, [refetchStatus]);

  // 检测外网地址
  const handleProbe = useCallback(async () => {
    const response = await probeExternal({ data: null });
    setExternal(response.data ?? null);
  }, [probeExternal]);

  const status = statusResult.data;
  const capabilities = capabilitiesResult.data;

  return (
    <PanelSection>
      <PanelTitle>网络状态</PanelTitle>
      <StatusCard>
        {statusResult.loading && !status ? (
          <StatusLine>
            <span>
              <Spinner $size={14} /> 正在读取 NAT 状态…
            </span>
          </StatusLine>
        ) : null}
        <StatusLine>
          <span>端口映射</span>
          <span>{status?.enabled ? '已启用' : '未启用'}</span>
        </StatusLine>
        <StatusLine>
          <span>BT / DHT 端口</span>
          <span>
            {status?.btPort ?? '—'} / {status?.dhtPort ?? '—'}
          </span>
        </StatusLine>
        <StatusLine>
          <span>映射状态</span>
          <span>
            {(status?.mappings ?? [])
              .map((item) => `${item.port}:${item.mapped ? '已映射' : '未映射'}`)
              .join('，') || '—'}
          </span>
        </StatusLine>
        <StatusLine>
          <span>协议 / TTL</span>
          <span>
            {status?.preferredProtocol ?? 'auto'} /{' '}
            {status?.mappingTtl ?? 1200}s
          </span>
        </StatusLine>
        <StatusLine>
          <span>最近错误</span>
          <span>{status?.lastError || '—'}</span>
        </StatusLine>
        {external ? (
          <StatusLine>
            <span>外网地址</span>
            <span>
              {external.ip
                ? `${external.ip}:${external.port}`
                : external.error || '—'}
            </span>
          </StatusLine>
        ) : null}
        <BadgeRow>
          {capabilities ? (
            <>
              <Badge $tone={capabilities.upnp ? 'ok' : 'warn'}>
                UPnP {capabilities.upnp ? '可用' : '不可用'}
              </Badge>
              <Badge $tone={capabilities.natpmp ? 'ok' : 'warn'}>
                NAT-PMP {capabilities.natpmp ? '可用' : '不可用'}
              </Badge>
              <Badge $tone={capabilities.pcp ? 'ok' : 'warn'}>
                PCP {capabilities.pcp ? '可用' : '不可用'}
              </Badge>
            </>
          ) : null}
        </BadgeRow>
        <RowHint>
          隐私提示：外网地址检测仅向已配置的 STUN 服务发起请求，不上传任务或节点信息。
        </RowHint>
      </StatusCard>
      <Actions>
        <DownloaderButton
          variant="outline"
          loading={externalResult.loading}
          onClick={() => void handleProbe()}
        >
          检测外网地址
        </DownloaderButton>
      </Actions>
    </PanelSection>
  );
};
