import { t } from '../../../i18n';
import React from 'react';
import styled from 'styled-components';
import { RotateCcw } from 'lucide-react';
import { DownloaderButton } from '../../../components/ui/Button';
import { Spinner } from '../../../components/ui/Feedback';
import { DownloaderTheme } from '../../../styles/tokens';
import type { RetryQueueEntry } from '../hooks/useRetryQueue';

/** 面板属性 */
export interface RetryQueuePanelProps {
  /** 队列条目 */
  entries: RetryQueueEntry[];
  /** 是否暂停 */
  paused: boolean;
  /** 请求中的任务 */
  retryingIds: string[];
  /** 等待数量 */
  pendingCount: number;
  /** 已用尽数量 */
  exhaustedCount: number;
  /** 最大重试次数 */
  maxAttempts: number;
  /** 暂停 */
  onPause: () => void;
  /** 恢复 */
  onResume: () => void;
  /** 清空 */
  onClear: () => void;
}

/** 面板容器 */
const Panel = styled.section`
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-bottom: 8px;
  padding: 8px 10px;
  border: 1px solid var(--dl-border);
  border-radius: 6px;
  background: var(--dl-card);
`;

/** 头部 */
const Header = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

/** 标题 */
const Title = styled.div`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: ${DownloaderTheme.fontSize.small};
  font-weight: ${DownloaderTheme.fontWeight.semibold};
  color: var(--dl-foreground);

  & > svg {
    width: 14px;
    height: 14px;
    color: var(--dl-muted-foreground);
  }
`;

/** 摘要 */
const Summary = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex: 1;
  min-width: 0;
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-muted-foreground);
`;

/** 操作区 */
const Actions = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
`;

/** 条目列表 */
const EntryList = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
  max-height: 96px;
  overflow-y: auto;
`;

/** 条目行 */
const EntryRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  padding: 0 2px;
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-foreground);
`;

/** 条目名称 */
const EntryName = styled.span`
  flex: 1;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
`;

/** 条目状态 */
const EntryStatus = styled.span`
  flex-shrink: 0;
  color: var(--dl-muted-foreground);
  font-variant-numeric: tabular-nums;
`;

/**
 * 自动重试队列面板
 * @param props 面板属性
 * @returns 面板元素
 */
export const RetryQueuePanel: React.FC<RetryQueuePanelProps> = ({
  entries,
  paused,
  retryingIds,
  pendingCount,
  exhaustedCount,
  maxAttempts,
  onPause,
  onResume,
  onClear,
}: RetryQueuePanelProps) => {
  if (entries.length === 0) {
    return null;
  }

  // 是否正在重试
  const retrying = retryingIds.length > 0;
  // 状态摘要
  const summary = paused
    ? t("Paused")
    : retrying
      ? t("Retrying {0} tasks", { "0": retryingIds.length })
      : t("{0} waiting · {1} exhausted", {
          "0": pendingCount,
          "1": exhaustedCount,
        });

  return (
    <Panel aria-label={t("Auto retry queue")}>
      <Header>
        <Title>
          <RotateCcw />
          {t("Auto retry queue")}
        </Title>
        <Summary>
          {retrying && !paused ? <Spinner $size={10} /> : null}
          {summary}
        </Summary>
        <Actions>
          <DownloaderButton
            size="xs"
            variant="outline"
            onClick={paused ? onResume : onPause}
          >
            {paused ? t("Resume auto retry") : t("Pause auto retry")}
          </DownloaderButton>
          <DownloaderButton size="xs" variant="ghost" onClick={onClear}>
            {t("Clear retry queue")}
          </DownloaderButton>
        </Actions>
      </Header>
      <EntryList>
        {entries.map((entry) => (
          <EntryRow key={entry.gid}>
            <EntryName>{entry.name}</EntryName>
            <EntryStatus>
              {entry.exhausted
                ? t("Automatic retries used up")
                : t("Retries {0}/{1}", {
                    "0": entry.attempts,
                    "1": maxAttempts,
                  })}
            </EntryStatus>
          </EntryRow>
        ))}
      </EntryList>
    </Panel>
  );
};
