import { formatLocalizedDateTime, localized, t } from '../../../i18n';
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
const NAT_TYPE_LABELS: Record<string, string> = localized({
  unknown: "Unknown",
  open: "Publicly reachable",
  'full-cone': "Full cone NAT",
  'restricted-cone': "Restricted cone NAT",
  'port-restricted-cone': "Port-restricted cone NAT",
  symmetric: "Symmetric NAT",
});

/** 阶段文本 */
const PHASE_LABELS: Record<string, string> = localized({
  idle: "Idle",
  scheduled: "Scheduled",
  running: "Diagnosing",
  succeeded: "Success",
  failed: "Failed",
  disabled: "Disabled",
});

/** 可达性文本 */
const REACHABILITY_LABELS: Record<string, string> = localized({
  unknown: "Unknown",
  reachable: "Reachable",
  unreachable: "Unreachable",
});

/** 格式化时间 */
const formatTime = (value: number): string => {
  if (!value) {
    return '—';
  }
  return formatLocalizedDateTime(value);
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
      message.success(t("NAT diagnostics completed"));
    } catch (error) {
      message.error((error as Error).message || t("Diagnostics failed"));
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
      message.error((error as Error).message || t("Export failed"));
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
            <Spinner $size={14} /> {t("Loading diagnostic status...")}
          </span>
        </StatusLine>
      ) : null}

      <PanelSection>
        <PanelTitle>{t("Capabilities")}</PanelTitle>
        <StatusCard>
          <BadgeRow>
            {badges.map((item) => (
              <Badge key={item.label} $tone={item.supported ? 'ok' : 'warn'}>
                {item.label} {item.supported ? t("Available") : t("Unavailable")}
              </Badge>
            ))}
          </BadgeRow>
          <RowHint>{t("PCP is available when explicitly selected; diagnostics still verify UPnP/NAT-PMP reachability.")}</RowHint>
        </StatusCard>
      </PanelSection>

      <PanelSection>
        <PanelTitle>{t("Status")}</PanelTitle>
        <StatusCard>
          <StatusLine>
            <span>{t("Stage")}</span>
            <span>{PHASE_LABELS[snapshot?.phase ?? 'idle']}</span>
          </StatusLine>
          <StatusLine>
            <span>{t("Last run")}</span>
            <span>{formatTime(snapshot?.lastRunAt ?? 0)}</span>
          </StatusLine>
          <StatusLine>
            <span>{t("Next scheduled")}</span>
            <span>{formatTime(snapshot?.nextRunAt ?? 0)}</span>
          </StatusLine>
          <StatusLine>
            <span>{t("Recent error")}</span>
            <span>{snapshot?.lastError || '—'}</span>
          </StatusLine>
        </StatusCard>
      </PanelSection>

      {last ? <DiagnosticDetail diagnostic={last} /> : null}

      <PanelSection>
        <PanelTitle>{t("History")}</PanelTitle>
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
            <RowHint>{t("No diagnostic history")}</RowHint>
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
          {t("Export diagnostics bundle")}
        </DownloaderButton>
        <DownloaderButton
          variant="primary"
          loading={running.loading}
          onClick={() => void handleRun()}
        >
          {t("Diagnose now")}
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
    <PanelTitle>{t("Latest result")}</PanelTitle>
    <StatusCard>
      <StatusLine>
        <span>{t("NAT type")}</span>
        <span>{NAT_TYPE_LABELS[diagnostic.natType] ?? diagnostic.natType}</span>
      </StatusLine>
      <StatusLine>
        <span>{t("External address")}</span>
        <span>
          {diagnostic.externalIp
            ? t("{0}:{1}", { "0": diagnostic.externalIp, "1": diagnostic.externalPort })
            : '—'}
        </span>
      </StatusLine>
      <StatusLine>
        <span>{t("Gateway")}</span>
        <span>{diagnostic.gateway || '—'}</span>
      </StatusLine>
      <StatusLine>
        <span>{t("BT port")}</span>
        <span>
          {REACHABILITY_LABELS[diagnostic.portReachability.btListenPort]}
        </span>
      </StatusLine>
      <StatusLine>
        <span>{t("DHT port")}</span>
        <span>
          {REACHABILITY_LABELS[diagnostic.portReachability.dhtListenPort]}
        </span>
      </StatusLine>
      <StatusLine>
        <span>{t("Health")}</span>
        <span>{diagnostic.healthScore}</span>
      </StatusLine>
      <StatusLine>
        <span>{t("STUN samples")}</span>
        <span>{diagnostic.stunSampleCount}</span>
      </StatusLine>
      <Divider />
      {diagnostic.recommendations.map((item) => (
        <RowHint key={item}>{t("Suggestions:")}{' '}{item}</RowHint>
      ))}
      {diagnostic.errors.map((item) => (
        <RowHint key={item}>{t("Failure reason:")}{' '}{item}</RowHint>
      ))}
      {diagnostic.portChecks.map((item) => (
        <RowHint key={item.endpoint}>
          {t("Check")} {item.endpoint}: {REACHABILITY_LABELS[item.reachability]}
          {item.error ? `（${item.error}）` : ''}
        </RowHint>
      ))}
    </StatusCard>
  </PanelSection>
);
