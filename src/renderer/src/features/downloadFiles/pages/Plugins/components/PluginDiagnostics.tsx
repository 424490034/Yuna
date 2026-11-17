import { t } from '../../../i18n';
import React, { useMemo } from 'react';
import type { DownloadPluginDiagnosticsItem } from '../../../../../../../main/utils/downloadPlugins/external';
import { DownloaderButton } from '../../../components/ui/Button';
import { LOG_LEVEL_TEXT } from '../constants';
import { formatLogTime } from '../utils';
import {
  ContributionGroup,
  ContributionList,
  DiagnosticGrid,
  DiagnosticLabel,
  DiagnosticValue,
  GraphRow,
  Mono,
  RuleRow,
} from '../packageStyles';
import {
  Actions,
  Badge,
  BadgeRow,
  EmptyText,
  LogLevel,
  LogList,
  LogMessage,
  LogRow,
  LogTime,
  Notice,
  Section,
  SectionHint,
  SectionTitle,
} from '../sectionStyles';

/** 插件诊断属性 */
export interface PluginDiagnosticsProps {
  /** 诊断条目 */
  item?: DownloadPluginDiagnosticsItem;
  /** 是否加载中 */
  loading: boolean;
  /** 刷新诊断 */
  onRefresh: () => void;
}

/**
 * 插件诊断与贡献视图
 * @param props 诊断属性
 * @returns 诊断区块元素
 */
export const PluginDiagnostics: React.FC<PluginDiagnosticsProps> = ({
  item,
  loading,
  onRefresh,
}: PluginDiagnosticsProps) => {
  /** 最近日志 */
  const logs = useMemo(() => item?.recentLogs.slice(-5) ?? [], [item]);

  /** 签名状态文本 */
  const signatureText = useMemo(() => {
    if (!item?.signature) {
      return '—';
    }
    const labels = {
      verified: t('Verified'),
      missing: t('Unsigned'),
      invalid: t('Invalid'),
      untrusted: t('Untrusted'),
      revoked: t('Revoked'),
      expired: t('Expired'),
      error: t('Invalid'),
    };
    return labels[item.signature];
  }, [item]);

  /** 调用关系文本 */
  const graph = useMemo(() => {
    if (!item) {
      return [];
    }
    const rows: string[] = [];
    item.contributions.forEach((contribution) => {
      if (contribution.rules.length === 0) {
        rows.push(`${contribution.hook} → ${item.name}`);
        return;
      }
      contribution.rules.forEach((rule) => {
        rows.push(`${contribution.hook} → ${item.name} → ${rule.id}`);
      });
    });
    return rows;
  }, [item]);

  return (
    <Section>
      <SectionTitle>{t('Diagnostics')}</SectionTitle>
      <Actions>
        <DownloaderButton
          variant="outline"
          size="xs"
          loading={loading}
          onClick={onRefresh}
        >
          {t('Refresh diagnostics')}
        </DownloaderButton>
      </Actions>
      {!item ? (
        <EmptyText>{t('No diagnostics available')}</EmptyText>
      ) : (
        <>
          <BadgeRow>
            <Badge $tone={item.builtin ? 'muted' : 'ok'}>
              {item.builtin ? t('Built-in') : t('External')}
            </Badge>
            <Badge $tone={item.enabled ? 'ok' : 'muted'}>
              {item.enabled ? t('Enabled') : t('Disabled')}
            </Badge>
            <Badge>{item.sourceType}</Badge>
            {!item.builtin ? (
              <Badge
                $tone={
                  item.signature === 'verified'
                    ? 'ok'
                    : item.signature === 'missing'
                      ? 'muted'
                      : 'warn'
                }
              >
                {t('Signature')}: {signatureText}
              </Badge>
            ) : null}
            <Badge>
              {t('Rules')}: {item.ruleCount}
            </Badge>
          </BadgeRow>
          <DiagnosticGrid>
            <DiagnosticLabel>{t('Plugin ID')}</DiagnosticLabel>
            <DiagnosticValue>{item.id}</DiagnosticValue>
            <DiagnosticLabel>{t('Version')}</DiagnosticLabel>
            <DiagnosticValue>{item.version}</DiagnosticValue>
            <DiagnosticLabel>{t('Source')}</DiagnosticLabel>
            <DiagnosticValue>{item.sourcePath ?? item.sourceType}</DiagnosticValue>
            <DiagnosticLabel>{t('Digest')}</DiagnosticLabel>
            <DiagnosticValue>
              <Mono>{item.digest ?? '—'}</Mono>
            </DiagnosticValue>
            {!item.builtin ? (
              <>
                <DiagnosticLabel>{t('Signature status')}</DiagnosticLabel>
                <DiagnosticValue>{signatureText}</DiagnosticValue>
                <DiagnosticLabel>{t('Signature key')}</DiagnosticLabel>
                <DiagnosticValue>
                  <Mono>{item.signatureKeyId ?? '—'}</Mono>
                </DiagnosticValue>
              </>
            ) : null}
            <DiagnosticLabel>{t('Installed at')}</DiagnosticLabel>
            <DiagnosticValue>
              {item.installedAt ? formatLogTime(item.installedAt) : '—'}
            </DiagnosticValue>
            <DiagnosticLabel>{t('Updated at')}</DiagnosticLabel>
            <DiagnosticValue>
              {item.updatedAt ? formatLogTime(item.updatedAt) : '—'}
            </DiagnosticValue>
          </DiagnosticGrid>
          {item.manifestErrors.length > 0 ? (
            <Notice>
              {item.manifestErrors.map((error, index) => (
                <div key={`${error}-${index}`}>{error}</div>
              ))}
            </Notice>
          ) : null}
          <SectionHint>{t('Contributions')}</SectionHint>
          {item.contributions.length === 0 ? (
            <EmptyText>{t('No contributions')}</EmptyText>
          ) : (
            <ContributionList>
              {item.contributions.map((contribution) => (
                <ContributionGroup key={contribution.hook}>
                  <Badge $tone="ok">{contribution.hook}</Badge>
                  {contribution.rules.length === 0 ? (
                    <RuleRow>{t('Host hook implementation')}</RuleRow>
                  ) : (
                    contribution.rules.map((rule) => (
                      <RuleRow key={rule.id}>
                        <Badge>{rule.type}</Badge>
                        <Mono>{rule.summary}</Mono>
                      </RuleRow>
                    ))
                  )}
                </ContributionGroup>
              ))}
            </ContributionList>
          )}
          <SectionHint>{t('Call relations')}</SectionHint>
          {graph.length === 0 ? (
            <EmptyText>{t('No call relations')}</EmptyText>
          ) : (
            graph.map((row, index) => (
              <GraphRow key={`${row}-${index}`}>{row}</GraphRow>
            ))
          )}
          <SectionHint>{t('Recent logs')}</SectionHint>
          {logs.length === 0 ? (
            <EmptyText>{t('No logs')}</EmptyText>
          ) : (
            <LogList>
              {logs.map((log) => (
                <LogRow key={log.id}>
                  <LogTime>{formatLogTime(log.time)}</LogTime>
                  <LogLevel $level={log.level}>
                    {LOG_LEVEL_TEXT[log.level]}
                  </LogLevel>
                  <LogMessage>{log.message}</LogMessage>
                </LogRow>
              ))}
            </LogList>
          )}
        </>
      )}
    </Section>
  );
};
