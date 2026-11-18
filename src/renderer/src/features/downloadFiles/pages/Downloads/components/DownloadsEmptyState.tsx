import { t } from '../../../i18n';
import React from 'react';
import { DownloaderEmpty } from '../../../components/ui/Feedback';
import { DownloaderButton } from '../../../components/ui/Button';

/** 空态属性 */
export interface DownloadsEmptyStateProps {
  /** 错误信息 */
  error: string;
  /** 引擎是否离线 */
  offline: boolean;
  /** 搜索词 */
  search: string;
  /** 是否存在任务 */
  hasTasks: boolean;
  /** 是否存在类型筛选 */
  hasTypeFilters: boolean;
  /** 是否存在状态筛选 */
  hasStatusFilters: boolean;
  /** 重试加载 */
  onRetry: () => void;
  /** 清空搜索 */
  onClearSearch: () => void;
  /** 清空类型筛选 */
  onClearTypeFilters: () => void;
}

/**
 * 下载列表空态
 * 按错误、搜索、类型与状态筛选依次给出对应引导
 * @param props 空态属性
 * @returns 空态元素
 */
export const DownloadsEmptyState: React.FC<DownloadsEmptyStateProps> = ({
  error,
  offline,
  search,
  hasTasks,
  hasTypeFilters,
  hasStatusFilters,
  onRetry,
  onClearSearch,
  onClearTypeFilters,
}: DownloadsEmptyStateProps) => {
  if (error) {
    return (
      <DownloaderEmpty
        title={offline ? t("Download engine not connected") : t("Failed to load task")}
        description={error}
      >
        <DownloaderButton size="xs" variant="outline" onClick={onRetry}>
          {t("Retry")}
        </DownloaderButton>
      </DownloaderEmpty>
    );
  }
  if (search.trim().length > 0) {
    return (
      <DownloaderEmpty
        title={t("No matching tasks")}
        description={t("No tasks found containing \"{0}\"", { "0": search.trim() })}
      >
        <DownloaderButton size="xs" variant="outline" onClick={onClearSearch}>
          {t("Clear search")}
        </DownloaderButton>
      </DownloaderEmpty>
    );
  }
  if (hasTypeFilters && hasTasks) {
    return (
      <DownloaderEmpty
        title={t("No tasks of this type")}
        description={t("Switch task type to view other downloads")}
      >
        <DownloaderButton
          size="xs"
          variant="outline"
          onClick={onClearTypeFilters}
        >
          {t("View all types")}
        </DownloaderButton>
      </DownloaderEmpty>
    );
  }
  if (hasStatusFilters && hasTasks) {
    return (
      <DownloaderEmpty
        title={t("No tasks match the current filter")}
        description={t("Change filters to view other downloads")}
      />
    );
  }
  return (
    <DownloaderEmpty
      title={t("No downloads")}
      description={t("Click \"New task\" in the sidebar or drop a link to start downloading")}
    />
  );
};
