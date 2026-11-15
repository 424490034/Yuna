import { t } from '../../../i18n';
import React, { useCallback, useEffect, useState } from 'react';
import { Modal } from 'antd';
import styled from 'styled-components';
import { RefreshCw } from 'lucide-react';
import { useWindowWrapperConfigContext } from '../../../../../providers/windowWrapperConfig';
import {
  useGetEngineStatus,
  useGetSessionInfo,
  useGetVersion,
} from '../../../../../apis/aria2/config';
import { useGetTrackerState } from '../../../../../apis/aria2/tracker';
import { useMessage } from '../../../../../hooks/useMessage';
import { DownloaderButton } from '../../../components/ui/Button';
import { Spinner } from '../../../components/ui/Feedback';
import { DownloaderTheme } from '../../../styles/tokens';
import type { EngineDisplay } from '../hooks/useDashboardData';

/** 内容 */
const Body = styled.div`
  display: flex;
  flex-direction: column;
  gap: 10px;
  max-height: 62vh;
  padding: 16px;
  overflow: auto;
`;

/** 分组 */
const Section = styled.section`
  display: flex;
  flex-direction: column;
  border: 1px solid var(--dl-border);
  border-radius: 8px;
  overflow: hidden;
`;

/** 分组标题 */
const SectionTitle = styled.h3`
  margin: 0;
  padding: 8px 12px;
  border-bottom: 1px solid var(--dl-border);
  background: var(--dl-muted);
  font-size: ${DownloaderTheme.fontSize.small};
  font-weight: ${DownloaderTheme.fontWeight.semibold};
`;

/** 行 */
const Row = styled.div`
  display: grid;
  grid-template-columns: 150px minmax(0, 1fr);
  gap: 12px;
  padding: 7px 12px;
  border-bottom: 1px solid color-mix(in srgb, var(--dl-border) 50%, transparent);
  font-size: ${DownloaderTheme.fontSize.small};

  &:last-child {
    border-bottom: none;
  }
`;

/** 标签 */
const Label = styled.span`
  color: var(--dl-muted-foreground);
`;

/** 值 */
const Value = styled.span`
  min-width: 0;
  overflow-wrap: anywhere;
  font-variant-numeric: tabular-nums;
`;

/** 底部 */
const Footer = styled.div`
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding: 12px 16px;
  border-top: 1px solid var(--dl-border);
`;

/** 诊断对话框属性 */
export interface EngineDiagnosticsDialogProps {
  /** 是否打开 */
  open: boolean;
  /** 关闭 */
  onClose: () => void;
  /** 引擎展示状态 */
  engine: EngineDisplay;
}

/**
 * 引擎诊断对话框
 * 汇总引擎进程、RPC、版本、会话与 Tracker 状态
 * @param props 诊断属性
 * @returns 诊断对话框
 */
export const EngineDiagnosticsDialog: React.FC<
  EngineDiagnosticsDialogProps
> = ({ open, onClose, engine }: EngineDiagnosticsDialogProps) => {
  const { containerId } = useWindowWrapperConfigContext();
  const message = useMessage();
  const [versionResult, fetchVersion] = useGetVersion(true);
  const [sessionResult, fetchSession] = useGetSessionInfo();
  const [statusResult, fetchStatus] = useGetEngineStatus(true);
  const [trackerResult, fetchTracker] = useGetTrackerState(true);
  const [refreshing, setRefreshing] = useState(false);

  // 打开时刷新诊断数据
  useEffect(() => {
    if (!open) {
      return;
    }
    void fetchVersion({ data: null });
    void fetchSession({ data: null });
    void fetchStatus({ data: null });
    void fetchTracker({ data: null });
  }, [fetchSession, fetchStatus, fetchTracker, fetchVersion, open]);

  // 手动刷新
  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        fetchVersion({ data: null }),
        fetchSession({ data: null }),
        fetchStatus({ data: null }),
        fetchTracker({ data: null }),
      ]);
      message.success(t("Diagnostics refreshed"));
    } catch (err) {
      message.error((err as Error).message || t("Failed to refresh diagnostics"));
    } finally {
      setRefreshing(false);
    }
  }, [fetchSession, fetchStatus, fetchTracker, fetchVersion, message]);

  const status = statusResult.data;
  const version = versionResult.data;
  const tracker = trackerResult.data;

  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={null}
      title={t("Engine diagnostics")}
      width="min(640px, calc(100% - 24px))"
      centered
      destroyOnHidden
      className="dl-add-task-modal"
      getContainer={() =>
        containerId
          ? (document.getElementById(containerId) as HTMLElement)
          : document.body
      }
    >
      <Body>
        {versionResult.loading || statusResult.loading ? (
          <div>
            <Spinner $size={14} /> {t("Loading diagnostics...")}
          </div>
        ) : null}
        <Section>
          <SectionTitle>{t("Process and RPC")}</SectionTitle>
          <Row>
            <Label>{t("Engine online")}</Label>
            <Value>{engine.online ? t("Yes") : t("No")}</Value>
          </Row>
          <Row>
            <Label>{t("Process running")}</Label>
            <Value>{status?.isRunning ? t("Yes") : t("No")}</Value>
          </Row>
          <Row>
            <Label>{t("RPC ready")}</Label>
            <Value>{status?.rpcReady ? t("Yes") : t("No")}</Value>
          </Row>
          <Row>
            <Label>{t("Process PID")}</Label>
            <Value>{status?.pid ?? '—'}</Value>
          </Row>
          <Row>
            <Label>{t("RPC port")}</Label>
            <Value>{(status?.port ?? engine.port) || '—'}</Value>
          </Row>
          {engine.reason ? (
            <Row>
              <Label>{t("Error reason")}</Label>
              <Value>{engine.reason}</Value>
            </Row>
          ) : null}
        </Section>
        <Section>
          <SectionTitle>{t("Engine version")}</SectionTitle>
          <Row>
            <Label>{t("Aria2 version")}</Label>
            <Value>{version?.version ?? '—'}</Value>
          </Row>
          <Row>
            <Label>{t("Enabled features")}</Label>
            <Value>{version?.enabledFeatures?.join(', ') || '—'}</Value>
          </Row>
          <Row>
            <Label>{t("Session ID")}</Label>
            <Value>{sessionResult.data?.sessionId ?? '—'}</Value>
          </Row>
        </Section>
        <Section>
          <SectionTitle>{t("Tracker status")}</SectionTitle>
          <Row>
            <Label>{t("Stage")}</Label>
            <Value>{tracker?.phase ?? '—'}</Value>
          </Row>
          <Row>
            <Label>{t("Effective count")}</Label>
            <Value>{tracker?.trackerCount ?? 0}</Value>
          </Row>
          <Row>
            <Label>{t("Last success")}</Label>
            <Value>
              {tracker?.lastSyncAt
                ? new Date(tracker.lastSyncAt).toLocaleString()
                : '—'}
            </Value>
          </Row>
          {tracker?.error ? (
            <Row>
              <Label>{t("Recent error")}</Label>
              <Value>{tracker.error}</Value>
            </Row>
          ) : null}
        </Section>
      </Body>
      <Footer>
        <DownloaderButton size="sm" variant="outline" onClick={onClose}>
          {t("Close")}
        </DownloaderButton>
        <DownloaderButton
          size="sm"
          variant="primary"
          loading={refreshing}
          onClick={handleRefresh}
        >
          <RefreshCw /> {t("Refresh")}
        </DownloaderButton>
      </Footer>
    </Modal>
  );
};
