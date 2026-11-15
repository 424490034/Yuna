import { t } from '../../../i18n';
import React, { useCallback, useMemo, useState } from 'react';
import styled from 'styled-components';
import { useMessage } from '../../../../../hooks/useMessage';
import { DownloaderButton } from '../../../components/ui/Button';
import { DownloaderTheme } from '../../../styles/tokens';
import { useExecuteDownloadPluginCommand } from '../../../../../apis/aria2/plugins';
import { ActionRow, Section, SectionHint, SectionTitle } from '../sectionStyles';
import type { DownloadPluginDescriptor } from '../../../../../../../main/utils/downloadPlugins/types';

/** 命令结果容器 */
const ResultBox = styled.pre<{ $failed: boolean }>`
  margin: 0;
  padding: 10px 12px;
  border: 1px solid ${(props) =>
    props.$failed ? 'var(--dl-destructive)' : 'var(--dl-border)'};
  border-radius: 8px;
  background: var(--dl-background);
  color: var(--dl-foreground);
  font-size: ${DownloaderTheme.fontSize.tiny};
  line-height: 1.6;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  max-height: 220px;
  overflow: auto;
`;

/** 命令列表 */
const CommandList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
`;

/** 单个命令 */
const CommandRow = styled.div`
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 10px;
  border: 1px solid var(--dl-border);
  border-radius: 8px;
  background: var(--dl-background);
`;

/** 命令文本 */
const CommandText = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
`;

/** 命令标题 */
const CommandTitle = styled.span`
  font-size: ${DownloaderTheme.fontSize.small};
  font-weight: ${DownloaderTheme.fontWeight.medium};
`;

/** 命令描述 */
const CommandHint = styled.span`
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-muted-foreground);
  overflow-wrap: anywhere;
`;

/**
 * 将命令结果格式化为可读文本
 * @param value 命令返回值
 * @returns 展示文本
 */
export const formatCommandResult = (value: unknown): string => {
  if (value === undefined) {
    return t('No result');
  }
  if (typeof value === 'string') {
    return value;
  }
  try {
    return JSON.stringify(value, null, 2) ?? String(value);
  } catch {
    return String(value);
  }
};

/** 插件命令面板属性 */
export interface PluginCommandsProps {
  /** 当前插件 */
  plugin: DownloadPluginDescriptor;
}

/**
 * 插件命令面板
 * @param props 组件属性
 * @returns 命令面板
 */
export const PluginCommands: React.FC<PluginCommandsProps> = ({
  plugin,
}: PluginCommandsProps) => {
  const message = useMessage();
  const [, executeCommand] = useExecuteDownloadPluginCommand();
  const [runningId, setRunningId] = useState<string | null>(null);
  const [result, setResult] = useState<{
    commandId: string;
    text: string;
    failed: boolean;
  } | null>(null);
  const commands = useMemo(
    () => plugin.manifest.commands ?? [],
    [plugin.manifest.commands],
  );

  /** 执行指定命令 */
  const handleRun = useCallback(
    async (commandId: string) => {
      setRunningId(commandId);
      setResult(null);
      try {
        const response = await executeCommand({
          data: {
            pluginId: plugin.manifest.id,
            commandId,
            payload: null,
          },
        });
        setResult({
          commandId,
          text: formatCommandResult(response.data?.result),
          failed: false,
        });
      } catch (error) {
        const text = (error as Error).message || t('Command failed');
        setResult({ commandId, text, failed: true });
        message.error(text);
      } finally {
        setRunningId(null);
      }
    },
    [executeCommand, message, plugin.manifest.id],
  );

  if (commands.length === 0) {
    return null;
  }

  return (
    <Section>
      <SectionTitle>{t('Commands')}</SectionTitle>
      <SectionHint>
        {t('Run commands exposed by this plugin. Command output appears below.')}
      </SectionHint>
      <CommandList>
        {commands.map((command) => (
          <CommandRow key={command.id}>
            <CommandText>
              <CommandTitle>{command.title}</CommandTitle>
              {command.description ? (
                <CommandHint>{command.description}</CommandHint>
              ) : null}
            </CommandText>
            <ActionRow>
              <DownloaderButton
                size="xs"
                variant="outline"
                loading={runningId === command.id}
                disabled={runningId !== null}
                onClick={() => void handleRun(command.id)}
              >
                {t('Run')}
              </DownloaderButton>
            </ActionRow>
          </CommandRow>
        ))}
      </CommandList>
      {result ? (
        <ResultBox $failed={result.failed}>{result.text}</ResultBox>
      ) : null}
    </Section>
  );
};
