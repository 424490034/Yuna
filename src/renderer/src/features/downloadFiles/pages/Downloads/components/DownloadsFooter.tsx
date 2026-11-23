import { t } from '../../../i18n';
import React from 'react';
import styled from 'styled-components';
import type { MenuProps } from 'antd';
import { DownloaderButton } from '../../../components/ui/Button';
import { DownloaderDropdown } from '../../../components/ui/Menu';
import { DownloaderTheme } from '../../../styles/tokens';
import { formatBytes, formatSpeed } from '../utils';

/** 底部统计 */
const FooterStats = styled.div`
  display: flex;
  align-items: center;
  gap: 16px;
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-muted-foreground);
  font-variant-numeric: tabular-nums;
`;

/** 底部统计状态提示 */
const FooterStatus = styled.span<{ $tone: 'muted' | 'error' }>`
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: ${(props) =>
    props.$tone === 'error'
      ? 'var(--dl-destructive)'
      : 'var(--dl-muted-foreground)'};
`;

/** 底部选择操作 */
const SelectionActions = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
`;

/** 底部栏属性 */
export interface DownloadsFooterProps {
  /** 下载速度 */
  downloadSpeed: number;
  /** 上传速度 */
  uploadSpeed: number;
  /** 活跃任务数 */
  activeCount: number;
  /** 统计是否加载中 */
  statsLoading: boolean;
  /** 统计错误文案 */
  statsError: string;
  /** 统计是否为空 */
  statsEmpty: boolean;
  /** 已选数量 */
  selectedCount: number;
  /** 可见任务数 */
  visibleCount: number;
  /** 可见任务总字节数 */
  totalBytes: number;
  /** 批量操作进行中 */
  bulkBusy: boolean;
  /** 批量操作菜单 */
  batchActionItems: MenuProps['items'];
  /** 批量操作菜单点击 */
  onBatchAction: (key: string) => void;
  /** 暂停所选 */
  onPauseSelected: () => void;
  /** 恢复所选 */
  onResumeSelected: () => void;
  /** 移除所选 */
  onRemoveSelected: () => void;
  /** 删除所选任务与文件 */
  onDeleteFilesSelected: () => void;
}

/**
 * 下载页底部栏
 * 展示速度与选择统计，多选时提供批量操作入口
 * @param props 底部栏属性
 * @returns 底部栏元素
 */
export const DownloadsFooter: React.FC<DownloadsFooterProps> = ({
  downloadSpeed,
  uploadSpeed,
  activeCount,
  statsLoading,
  statsError,
  statsEmpty,
  selectedCount,
  visibleCount,
  totalBytes,
  bulkBusy,
  batchActionItems,
  onBatchAction,
  onPauseSelected,
  onResumeSelected,
  onRemoveSelected,
  onDeleteFilesSelected,
}: DownloadsFooterProps) => (
  <>
    <FooterStats>
      {statsLoading ? (
        <FooterStatus $tone="muted">
          {t("Loading transfer statistics...")}
        </FooterStatus>
      ) : statsError ? (
        <FooterStatus $tone="error" title={statsError}>
          {t("Transfer statistics unavailable")}
        </FooterStatus>
      ) : statsEmpty ? (
        <FooterStatus $tone="muted">{t("No active tasks")}</FooterStatus>
      ) : (
        <>
          <span>↓ {formatSpeed(downloadSpeed)}</span>
          <span>↑ {formatSpeed(uploadSpeed)}</span>
          <span>
            {t("Active")} {activeCount}
          </span>
        </>
      )}
      <span>
        {t("Selected")} {selectedCount}
      </span>
    </FooterStats>
    {selectedCount > 1 ? (
      <SelectionActions>
        <DownloaderButton
          size="xs"
          variant="outline"
          loading={bulkBusy}
          onClick={onPauseSelected}
        >
          {t("Pause")}
        </DownloaderButton>
        <DownloaderButton
          size="xs"
          variant="outline"
          loading={bulkBusy}
          onClick={onResumeSelected}
        >
          {t("Resume")}
        </DownloaderButton>
        <DownloaderButton
          size="xs"
          variant="outline"
          onClick={onRemoveSelected}
        >
          {t("Remove")}
        </DownloaderButton>
        <DownloaderButton
          size="xs"
          variant="outline"
          onClick={onDeleteFilesSelected}
        >
          {t("Delete files")}
        </DownloaderButton>
        <DownloaderDropdown
          trigger={
            <DownloaderButton
              size="xs"
              variant="outline"
              loading={bulkBusy}
              disabled={bulkBusy}
            >
              {t("Batch operations")}
            </DownloaderButton>
          }
          items={batchActionItems}
          onSelect={onBatchAction}
          disabled={bulkBusy}
        />
      </SelectionActions>
    ) : (
      <span>
        {t("Total")} {visibleCount} {t("tasks ·")} {formatBytes(totalBytes)}
      </span>
    )}
  </>
);
