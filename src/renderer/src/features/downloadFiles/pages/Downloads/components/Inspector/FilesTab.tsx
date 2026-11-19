import { t } from '../../../../i18n';
import React from 'react';
import type { FileInfo } from '../../../../../../apis/aria2/query';
import { DownloaderButton } from '../../../../components/ui/Button';
import {
  DownloaderCheckbox,
  DownloaderSelect,
} from '../../../../components/ui/Form';
import { DownloaderProgress } from '../../../../components/ui/Feedback';
import { formatBytes } from '../../utils';
import type { DownloadFileFilter } from './utils/files';
import { FILE_FILTER_OPTIONS, resolveFileState } from './utils/files';
import { useFileSelection } from './hooks/useFileSelection';
import {
  CapabilityHint,
  Empty,
  FileName,
  FilterActions,
  FilterBar,
  Footer,
  Header,
  List,
  Numeric,
  ReadOnlyHint,
  Row,
  StatusBadge,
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
    selectedCount,
    skippedCount,
    toggleFile,
    toggleAllVisible,
    invertVisible,
    resetSelection,
    handleSave,
  } = useFileSelection({ gid, files, readOnly });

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
        {visibleFiles.map((file) => {
          const index = Number(file.index);
          const length = Number(file.length ?? 0);
          const completed = Number(file.completedLength ?? 0);
          const percent = length > 0 ? (completed / length) * 100 : 0;
          const isSelected = selected.includes(index);
          const state = resolveFileState(file, isSelected);
          return (
            <Row key={file.index}>
              <DownloaderCheckbox
                checked={isSelected}
                disabled={interactionDisabled}
                ariaLabel={t("Select file {0}", { "0": file.path })}
                onChange={() => toggleFile(index)}
              />
              <FileName title={file.path}>{file.path}</FileName>
              <Numeric>{formatBytes(length)}</Numeric>
              <DownloaderProgress percent={percent} />
              <StatusBadge $tone={state}>
                {state === 'skipped'
                  ? t("Skipped")
                  : state === 'completed'
                    ? t("Completed")
                    : t("Downloading")}
              </StatusBadge>
            </Row>
          );
        })}
        {visibleFiles.length === 0 ? (
          <Empty>{t("No matching files of this type")}</Empty>
        ) : null}
      </List>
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
