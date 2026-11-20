import { t } from '../../../../i18n';
import React from 'react';
import type { FileInfo } from '../../../../../../apis/aria2/query';
import { DownloaderButton } from '../../../../components/ui/Button';
import { DownloaderSelect } from '../../../../components/ui/Form';
import { formatBytes } from '../../utils';
import type { DownloadFileFilter } from './utils/files';
import { FILE_FILTER_OPTIONS } from './utils/files';
import {
  FILES_INITIAL_LIMIT,
  FILES_LOAD_STEP,
} from './utils/limits';
import { useFileSelection } from './hooks/useFileSelection';
import { useIncrementalLimit } from './hooks/useIncrementalLimit';
import { FilesTabRows } from './FilesTabRows';
import {
  CapabilityHint,
  Empty,
  FilterActions,
  FilterBar,
  Footer,
  Header,
  List,
  LoadMoreBar,
  ReadOnlyHint,
  Summary,
} from './FilesTab.styles';

/** 文件页属性 */
export interface FilesTabProps {
  /** 任务标识 */
  gid: string;
  /** 文件列表 */
  files: FileInfo[];
  /** 是否只读 */
  readOnly: boolean;
  /** 只读原因 */
  readOnlyReason?: string;
  /** 触发重新校验 */
  onVerify?: () => void;
  /** 是否正在触发校验 */
  verifying?: boolean;
  /** 是否禁用校验入口 */
  verifyDisabled?: boolean;
}

/**
 * 检查器文件页
 * 支持按类型筛选、全选、反选、跳过展示与 select-file 保存
 * @param props 文件页属性
 * @returns 文件页元素
 */
export const FilesTab: React.FC<FilesTabProps> = ({
  gid,
  files,
  readOnly,
  readOnlyReason = '',
  onVerify,
  verifying = false,
  verifyDisabled = false,
}: FilesTabProps) => {
  const {
    selected,
    dirty,
    saving,
    filter,
    setFilter,
    visibleFiles,
    visibleIndices,
    allVisibleSelected,
    totalSize,
    visibleSize,
    selectedSet,
    selectedCount,
    skippedCount,
    toggleFile,
    toggleAllVisible,
    invertVisible,
    resetSelection,
    handleSave,
  } = useFileSelection({ gid, files, readOnly });

  // 当前窗口文件，避免一次挂载全部行
  const fileWindow = useIncrementalLimit({
    items: visibleFiles,
    initial: FILES_INITIAL_LIMIT,
    step: FILES_LOAD_STEP,
    resetKey: filter,
  });

  /** 交互是否禁用 */
  const interactionDisabled = readOnly || saving;

  return (
    <>
      <FilterBar>
        <DownloaderSelect
          aria-label={t("Filter file types")}
          options={FILE_FILTER_OPTIONS}
          value={filter}
          disabled={interactionDisabled}
          onChange={(event) =>
            setFilter(event.target.value as DownloadFileFilter)
          }
        />
        <FilterActions>
          <DownloaderButton
            size="xs"
            variant="outline"
            disabled={interactionDisabled || visibleIndices.length === 0}
            onClick={toggleAllVisible}
          >
            {allVisibleSelected ? t("Deselect all") : t("Select all")}
          </DownloaderButton>
          <DownloaderButton
            size="xs"
            variant="outline"
            disabled={interactionDisabled || visibleIndices.length === 0}
            onClick={invertVisible}
          >
            {t("Invert selection")}
          </DownloaderButton>
          {onVerify ? (
            <DownloaderButton
              size="xs"
              variant="outline"
              loading={verifying}
              disabled={verifyDisabled || saving}
              onClick={onVerify}
            >
              {t("Verify again")}
            </DownloaderButton>
          ) : null}
        </FilterActions>
      </FilterBar>
      {readOnlyReason ? <ReadOnlyHint>{readOnlyReason}</ReadOnlyHint> : null}
      {files.length > 1 ? (
        <CapabilityHint>
          {t("aria2 only supports selecting or skipping files; unselected files are not written to disk and per-file priority is unsupported (always Normal).")}
        </CapabilityHint>
      ) : null}
      <List>
        <Header>
          <span />
          <span>{t("File name")}</span>
          <span>{t("Size")}</span>
          <span>{t("Progress")}</span>
          <span>{t("Status")}</span>
        </Header>
        <FilesTabRows
          files={fileWindow.items}
          selectedSet={selectedSet}
          disabled={interactionDisabled}
          onToggle={toggleFile}
        />
        {visibleFiles.length === 0 ? (
          <Empty>{t("No matching files of this type")}</Empty>
        ) : null}
      </List>
      {fileWindow.hasMore ? (
        <LoadMoreBar>
          <span>
            {fileWindow.items.length} / {fileWindow.total}
          </span>
          <DownloaderButton
            size="xs"
            variant="outline"
            onClick={fileWindow.loadMore}
          >
            {t("More")}
          </DownloaderButton>
        </LoadMoreBar>
      ) : null}
      <Footer>
        <Summary>
          {t("Selected")} {selectedCount} / {files.length} {t("files · currently filtered")}{' '}
          {visibleFiles.length} {t("items ·")} {formatBytes(totalSize)}{' '}
          {t("(filtered {0})", { "0": formatBytes(visibleSize) })} ·{' '}
          {t("Skipped")} {skippedCount}
        </Summary>
        {!readOnly ? (
          <>
            <DownloaderButton
              size="xs"
              disabled={!dirty || saving}
              onClick={resetSelection}
            >
              {t("Reset")}
            </DownloaderButton>
            <DownloaderButton
              size="xs"
              variant="primary"
              disabled={!dirty || selected.length === 0 || saving}
              loading={saving}
              onClick={() => void handleSave()}
            >
              {t("Save")}
            </DownloaderButton>
          </>
        ) : null}
      </Footer>
    </>
  );
};
