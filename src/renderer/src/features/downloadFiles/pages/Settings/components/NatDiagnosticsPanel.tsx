import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Spinner } from '../../../components/ui/Feedback';
import { DownloaderButton } from '../../../components/ui/Button';
import { useMessage } from '../../../../../hooks/useMessage';
import {
  useExportNatDiagnostics,
  useGetNatCapabilities,
  useGetNatDiagnostics,
  useRunNatDiagnostic,
} from '../../../../../apis/aria2/nat';
import type {
  NatDiagnosticResult,
  NatDiagnosticsSnapshot,
} from '../../../../../../../main/utils/aria2/settings/types';
import {
  Actions,
  Badge,
  BadgeRow,
  Divider,
  PanelBody,
  PanelSection,
  PanelTitle,
  RowHint,
  StatusCard,
  StatusLine,
} from './PanelStyles';

/** NAT 类型文本 */
const NAT_TYPE_LABELS: Record<string, string> = {
  unknown: '未知',
  open: '公网可达',
  'full-cone': '完全锥形 NAT',
  'restricted-cone': '受限锥形 NAT',
  'port-restricted-cone': '端口受限锥形 NAT',
  symmetric: '对称型 NAT',
};

/** 阶段文本 */
const PHASE_LABELS: Record<string, string> = {
  idle: '空闲',
  scheduled: '已安排',
  running: '诊断中',
  succeeded: '成功',
  failed: '失败',
  disabled: '已禁用',
};

/** 可达性文本 */
const REACHABILITY_LABELS: Record<string, string> = {
  unknown: '未知',
  reachable: '可达',
  unreachable: '不可达',
};

/** 格式化时间 */
const formatTime = (value: number): string => {
  if (!value) {
    return '—';
  }
  return new Date(value).toLocaleString();
};

/**
 * NAT 诊断面板
 * 展示诊断状态机、最近结果、失败原因与导出入口
 */
export const NatDiagnosticsPanel: React.FC = () => {
  const message = useMessage();
  const [diagnosticsResult, refetchDiagnostics] = useGetNatDiagnostics(true);
  const [capabilitiesResult] = useGetNatCapabilities();
  const [running, runDiagnostic] = useRunNatDiagnostic();
  const [exporting, exportDiagnostics] = useExportNatDiagnostics();
  const [snapshot, setSnapshot] = useState<NatDiagnosticsSnapshot | null>(null);

  // 首次读取诊断状态
  useEffect(() => {
    void refetchDiagnostics();
  }, [refetchDiagnostics]);

  // 同步后端状态
  useEffect(() => {
    if (diagnosticsResult.data) {
      setSnapshot(diagnosticsResult.data);
    }
  }, [diagnosticsResult.data]);

  // 执行诊断
  const handleRun = useCallback(async () => {
    try {
      const response = await runDiagnostic({ data: null });
      if (response.data) {
        setSnapshot(response.data);
      }
      message.success('NAT 诊断已完成');
    } catch (error) {
      message.error((error as Error).message || '诊断失败');
    }
  }, [message, runDiagnostic]);

  // 导出诊断包
  const handleExport = useCallback(async () => {
    try {
      const response = await exportDiagnostics({ data: null });
      const bundle = response.data;
      if (!bundle) {
        return;
      }
      const blob = new Blob([bundle.content], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = bundle.filename;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (error) {
      message.error((error as Error).message || '导出失败');
    }
  }, [exportDiagnostics, message]);

  const last = snapshot?.lastDiagnostic ?? null;
  const capabilities = capabilitiesResult.data;
  const badges = useMemo(() => {
    if (!capabilities) {
      return [];
    }
    return [
      { label: 'UPnP', supported: capabilities.upnp },
      { label: 'NAT-PMP', supported: capabilities.natpmp },
      { label: 'PCP', supported: capabilities.pcp },
    ];
  }, [capabilities]);

  return (
    <PanelBody>
      {diagnosticsResult.loading && !snapshot ? (
        <StatusLine>
          <span>
            <Spinner $size={14} /> 正在读取诊断状态…
          </span>
        </StatusLine>
      ) : null}

      <PanelSection>
        <PanelTitle>能力</PanelTitle>
        <StatusCard>
          <BadgeRow>
            {badges.map((item) => (
              <Badge key={item.label} $tone={item.supported ? 'ok' : 'warn'}>
                {item.label} {item.supported ? '可用' : '不可用'}
              </Badge>
            ))}
          </BadgeRow>
          <RowHint>PCP 当前不可用；诊断以 UPnP/NAT-PMP 能力为准。</RowHint>
        </StatusCard>
      </PanelSection>

      <PanelSection>
        <PanelTitle>状态</PanelTitle>
        <StatusCard>
          <StatusLine>
            <span>阶段</span>
            <span>{PHASE_LABELS[snapshot?.phase ?? 'idle']}</span>
          </StatusLine>
          <StatusLine>
            <span>最近运行</span>
            <span>{formatTime(snapshot?.lastRunAt ?? 0)}</span>
          </StatusLine>
          <StatusLine>
            <span>下次计划</span>
            <span>{formatTime(snapshot?.nextRunAt ?? 0)}</span>
          </StatusLine>
          <StatusLine>
            <span>最近错误</span>
            <span>{snapshot?.lastError || '—'}</span>
          </StatusLine>
        </StatusCard>
      </PanelSection>

      {last ? <DiagnosticDetail diagnostic={last} /> : null}

      <PanelSection>
        <PanelTitle>历史</PanelTitle>
        <StatusCard>
          {(snapshot?.history ?? []).slice(0, 5).map((item) => (
            <StatusLine key={`${item.runAt}-${item.elapsedMs}`}>
              <span>{formatTime(item.runAt)}</span>
              <span>
                {NAT_TYPE_LABELS[item.natType] ?? item.natType} ·{' '}
                {item.healthScore}
              </span>
            </StatusLine>
          ))}
          {(snapshot?.history ?? []).length === 0 ? (
            <RowHint>暂无诊断历史</RowHint>
          ) : null}
        </StatusCard>
      </PanelSection>

      <Actions>
        <DownloaderButton
          variant="outline"
          loading={exporting.loading}
          disabled={!snapshot?.lastDiagnostic}
          onClick={() => void handleExport()}
        >
          导出诊断包
        </DownloaderButton>
        <DownloaderButton
          variant="primary"
          loading={running.loading}
          onClick={() => void handleRun()}
        >
          立即诊断
        </DownloaderButton>
      </Actions>
    </PanelBody>
  );
};

/** 诊断详情属性 */
interface DiagnosticDetailProps {
  /** 诊断结果 */
  diagnostic: NatDiagnosticResult;
}

/**
 * 诊断详情
 * @param props 详情属性
 * @returns 诊断详情元素
 */
const DiagnosticDetail: React.FC<DiagnosticDetailProps> = ({
  diagnostic,
}: DiagnosticDetailProps) => (
  <PanelSection>
    <PanelTitle>最近结果</PanelTitle>
    <StatusCard>
      <StatusLine>
        <span>NAT 类型</span>
        <span>{NAT_TYPE_LABELS[diagnostic.natType] ?? diagnostic.natType}</span>
      </StatusLine>
      <StatusLine>
        <span>外网地址</span>
        <span>
          {diagnostic.externalIp
            ? `${diagnostic.externalIp}:${diagnostic.externalPort}`
            : '—'}
        </span>
      </StatusLine>
      <StatusLine>
        <span>网关</span>
        <span>{diagnostic.gateway || '—'}</span>
      </StatusLine>
      <StatusLine>
        <span>BT 端口</span>
        <span>
          {REACHABILITY_LABELS[diagnostic.portReachability.btListenPort]}
        </span>
      </StatusLine>
      <StatusLine>
        <span>DHT 端口</span>
        <span>
          {REACHABILITY_LABELS[diagnostic.portReachability.dhtListenPort]}
        </span>
      </StatusLine>
      <StatusLine>
        <span>健康度</span>
        <span>{diagnostic.healthScore}</span>
      </StatusLine>
      <StatusLine>
        <span>STUN 样本</span>
        <span>{diagnostic.stunSampleCount}</span>
      </StatusLine>
      <Divider />
      {diagnostic.recommendations.map((item) => (
        <RowHint key={item}>建议：{item}</RowHint>
      ))}
      {diagnostic.errors.map((item) => (
        <RowHint key={item}>失败原因：{item}</RowHint>
      ))}
      {diagnostic.portChecks.map((item) => (
        <RowHint key={item.endpoint}>
          检查 {item.endpoint}：{REACHABILITY_LABELS[item.reachability]}
          {item.error ? `（${item.error}）` : ''}
        </RowHint>
      ))}
    </StatusCard>
  </PanelSection>
);
