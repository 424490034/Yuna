import { t } from '../../../i18n';
import React from 'react';
import { useDownloadPluginLogs } from '../../../../../apis/aria2/plugins';
import { DownloaderButton } from '../../../components/ui/Button';
import { Spinner } from '../../../components/ui/Feedback';
import { LOG_LEVEL_TEXT } from '../constants';
import { formatLogTime } from '../utils';
import {
  Actions,
  EmptyText,
  LogLevel,
  LogList,
  LogMessage,
  LogRow,
  LogTime,
  Section,
  SectionTitle,
} from '../sectionStyles';

/** 插件日志属性 */
export interface PluginLogsPanelProps {
  /** 插件标识 */
  pluginId: string;
}

/**
 * 插件日志面板
 * @param props 日志属性
 * @returns 日志面板元素
 */
export const PluginLogsPanel: React.FC<PluginLogsPanelProps> = ({
  pluginId,
}: PluginLogsPanelProps) => {
  const [result, refetch] = useDownloadPluginLogs(pluginId, 200);
  const logs = result.data?.logs ?? [];

  return (
    <Section>
      <SectionTitle>{t("Logs")}</SectionTitle>
      <Actions>
        <DownloaderButton
          variant="outline"
          size="xs"
          loading={result.loading}
          onClick={() => void refetch()}
        >
          {t("Refresh")}
        </DownloaderButton>
      </Actions>
      {result.loading && logs.length === 0 ? (
        <Spinner $size={14} />
      ) : logs.length === 0 ? (
        <EmptyText>{t("No logs")}</EmptyText>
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
    </Section>
  );
};
