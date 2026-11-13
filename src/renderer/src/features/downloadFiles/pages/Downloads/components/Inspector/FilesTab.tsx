import { t } from '../../../../i18n';
import React from 'react';
import styled from 'styled-components';
import type { FileInfo } from '../../../../../../apis/aria2/query';
import { DownloaderButton } from '../../../../components/ui/Button';
import {
  DownloaderCheckbox,
  DownloaderSelect,
} from '../../../../components/ui/Form';
import { DownloaderProgress } from '../../../../components/ui/Feedback';
import { DownloaderTheme } from '../../../../styles/tokens';
import { formatBytes } from '../../utils';
import type { DownloadFileFilter } from './utils/files';
import { FILE_FILTER_OPTIONS } from './utils/files';
import { useFileSelection } from './hooks/useFileSelection';

/** 文件列表 */
const List = styled.div`
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow: auto;
  border: 1px solid var(--dl-border);
  border-radius: 6px;
`;

/** 表头 */
const Header = styled.div`
  display: grid;
  grid-template-columns: 32px minmax(0, 1fr) 80px 120px;
  align-items: center;
  gap: 8px;
  height: 32px;
  padding: 0 10px;
  border-bottom: 1px solid var(--dl-border);
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-muted-foreground);
`;

/** 行 */
const Row = styled.div`
  display: grid;
  grid-template-columns: 32px minmax(0, 1fr) 80px 120px;
  align-items: center;
  gap: 8px;
  min-height: 32px;
  padding: 0 10px;
  border-bottom: 1px solid color-mix(in srgb, var(--dl-border) 50%, transparent);
  font-size: ${DownloaderTheme.fontSize.small};

  &:last-child {
    border-bottom: none;
  }
`;

/** 文件名 */
const FileName = styled.span`
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/** 数值 */
const Numeric = styled.span`
  text-align: right;
  font-variant-numeric: tabular-nums;
  color: var(--dl-muted-foreground);
`;

/** 筛选栏 */
const FilterBar = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-bottom: 8px;
`;

/** 筛选操作 */
const FilterActions = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
`;

/** 只读提示 */
const ReadOnlyHint = styled.div`
  padding: 8px 10px;
  border: 1px solid var(--dl-border);
  border-radius: 6px;
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-muted-foreground);
`;

/** 空态 */
const Empty = styled.div`
  padding: 16px;
  text-align: center;
  font-size: ${DownloaderTheme.fontSize.small};
  color: var(--dl-muted-foreground);
`;

/** 底部操作 */
const Footer = styled.div`
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  padding-top: 8px;
`;

/** 统计文本 */
const Summary = styled.span`
  margin-right: auto;
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-muted-foreground);
`;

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
}

/**
 * 检查器文件页
 * 支持按类型筛选、全选、反选与 select-file 保存
 * @param props 文件页属性
 * @returns 文件页元素
 */
export const FilesTab: React.FC<FilesTabProps> = ({
  gid,
  files,
  readOnly,
  readOnlyReason = '',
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
    toggleFile,
    toggleAllVisible,
    invertVisible,
    resetSelection,
    handleSave,
  } = useFileSelection({ gid, files, readOnly });

  return (
    <>
      <FilterBar>
        <DownloaderSelect
          aria-label={t("Filter file types")}
          options={FILE_FILTER_OPTIONS}
          value={filter}
          disabled={readOnly}
          onChange={(event) =>
            setFilter(event.target.value as DownloadFileFilter)
          }
        />
        <FilterActions>
          <DownloaderButton
            size="xs"
            variant="outline"
            disabled={readOnly || visibleIndices.length === 0}
            onClick={toggleAllVisible}
          >
            {allVisibleSelected ? t("Deselect all") : t("Select all")}
          </DownloaderButton>
          <DownloaderButton
            size="xs"
            variant="outline"
            disabled={readOnly || visibleIndices.length === 0}
            onClick={invertVisible}
          >
            {t("Invert selection")}
          </DownloaderButton>
        </FilterActions>
      </FilterBar>
      {readOnlyReason ? <ReadOnlyHint>{readOnlyReason}</ReadOnlyHint> : null}
      <List>
        <Header>
          <span />
          <span>{t("File name")}</span>
          <span>{t("Size")}</span>
          <span>{t("Progress")}</span>
        </Header>
        {visibleFiles.map((file) => {
          const index = Number(file.index);
          const length = Number(file.length ?? 0);
          const completed = Number(file.completedLength ?? 0);
          const percent = length > 0 ? (completed / length) * 100 : 0;
          return (
            <Row key={file.index}>
              <DownloaderCheckbox
                checked={selected.includes(index)}
                disabled={readOnly}
                ariaLabel={t("Select file {0}", { "0": file.path })}
                onChange={() => toggleFile(index)}
              />
              <FileName title={file.path}>{file.path}</FileName>
              <Numeric>{formatBytes(length)}</Numeric>
              <DownloaderProgress percent={percent} />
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
          {t("(filtered {0})", { "0": formatBytes(visibleSize) })}
        </Summary>
        {!readOnly ? (
          <>
            <DownloaderButton
              size="xs"
              disabled={!dirty}
              onClick={resetSelection}
            >
              {t("Reset")}
            </DownloaderButton>
            <DownloaderButton
              size="xs"
              variant="primary"
              disabled={!dirty || selected.length === 0}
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
