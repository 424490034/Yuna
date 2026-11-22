import { formatLocalizedDateTime, t } from '../../../i18n';
import React from 'react';
import { Label, Row, Section, SectionTitle, Value } from '../styles';
import type {
  DiagnosticsSessionSnapshot,
  DiagnosticsStatusSnapshot,
  DiagnosticsTrackerSnapshot,
  DiagnosticsVersionSnapshot,
  EngineDiagnosticsSnapshot,
} from '../types';

/** 诊断分组属性 */
interface DiagnosticsSectionsProps {
  /** 引擎快照 */
  engine: EngineDiagnosticsSnapshot;
  /** 引擎状态 */
  status?: DiagnosticsStatusSnapshot | null;
  /** 版本信息 */
  version?: DiagnosticsVersionSnapshot | null;
  /** 会话信息 */
  session?: DiagnosticsSessionSnapshot | null;
  /** Tracker 状态 */
  tracker?: DiagnosticsTrackerSnapshot | null;
}

/**
 * 渲染进程、版本与 Tracker 诊断分组
 * @param props 诊断数据
 * @returns 诊断分组
 */
export const DiagnosticsSections: React.FC<DiagnosticsSectionsProps> = ({
  engine,
  status,
  version,
  session,
  tracker,
}: DiagnosticsSectionsProps) => (
  <>
    <Section>
      <SectionTitle>{t('Process and RPC')}</SectionTitle>
      <Row>
        <Label>{t('Engine online')}</Label>
        <Value>{engine.online ? t('Yes') : t('No')}</Value>
      </Row>
      <Row>
        <Label>{t('Process running')}</Label>
        <Value>{status?.isRunning ? t('Yes') : t('No')}</Value>
      </Row>
      <Row>
        <Label>{t('RPC ready')}</Label>
        <Value>{status?.rpcReady ? t('Yes') : t('No')}</Value>
      </Row>
      <Row>
        <Label>{t('Process PID')}</Label>
        <Value>{status?.pid ?? '—'}</Value>
      </Row>
      <Row>
        <Label>{t('RPC port')}</Label>
        <Value>{(status?.port ?? engine.port) || '—'}</Value>
      </Row>
      {engine.reason ? (
        <Row>
          <Label>{t('Error reason')}</Label>
          <Value>{engine.reason}</Value>
        </Row>
      ) : null}
    </Section>
    <Section>
      <SectionTitle>{t('Engine version')}</SectionTitle>
      <Row>
        <Label>{t('Aria2 version')}</Label>
        <Value>{version?.version ?? '—'}</Value>
      </Row>
      <Row>
        <Label>{t('Enabled features')}</Label>
        <Value>{version?.enabledFeatures?.join(', ') || '—'}</Value>
      </Row>
      <Row>
        <Label>{t('Session ID')}</Label>
        <Value>{session?.sessionId ?? '—'}</Value>
      </Row>
    </Section>
    <Section>
      <SectionTitle>{t('Tracker status')}</SectionTitle>
      <Row>
        <Label>{t('Stage')}</Label>
        <Value>{tracker?.phase ?? '—'}</Value>
      </Row>
      <Row>
        <Label>{t('Effective count')}</Label>
        <Value>{tracker?.trackerCount ?? 0}</Value>
      </Row>
      <Row>
        <Label>{t('Last success')}</Label>
        <Value>
          {tracker?.lastSyncAt
            ? formatLocalizedDateTime(tracker.lastSyncAt)
            : '—'}
        </Value>
      </Row>
      {tracker?.error ? (
        <Row>
          <Label>{t('Recent error')}</Label>
          <Value>{tracker.error}</Value>
        </Row>
      ) : null}
    </Section>
  </>
);
