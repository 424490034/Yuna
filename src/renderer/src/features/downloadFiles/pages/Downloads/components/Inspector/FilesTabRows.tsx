import { t } from '../../../../i18n';
import React from 'react';
import type { FileInfo } from '../../../../../../apis/aria2/query';
import { DownloaderCheckbox } from '../../../../components/ui/Form';
import { DownloaderProgress } from '../../../../components/ui/Feedback';
import { formatBytes } from '../../utils';
import { resolveFileState } from './utils/files';
import {
  FileName,
  Numeric,
  Row,
  StatusBadge,
} from './FilesTab.styles';

/** 文件行列表属性 */
export interface FilesTabRowsProps {
  /** 当前窗口文件 */
  files: FileInfo[];
  /** 已选文件集合 */
  selectedSet: ReadonlySet<number>;
  /** 是否禁用交互 */
  disabled: boolean;
  /** 切换文件选择 */
  onToggle: (index: number) => void;
}

/**
 * 检查器文件行列表
 * @param props 文件行列表属性
 * @returns 文件行元素
 */
export const FilesTabRows: React.FC<FilesTabRowsProps> = ({
  files,
  selectedSet,
  disabled,
  onToggle,
}: FilesTabRowsProps) => (
  <>
    {files.map((file) => {
      const index = Number(file.index);
      const length = Number(file.length ?? 0);
      const completed = Number(file.completedLength ?? 0);
      const percent = length > 0 ? (completed / length) * 100 : 0;
      const isSelected = selectedSet.has(index);
      const state = resolveFileState(file, isSelected);
      return (
        <Row key={file.index}>
          <DownloaderCheckbox
            checked={isSelected}
            disabled={disabled}
            ariaLabel={t("Select file {0}", { "0": file.path })}
            onChange={() => onToggle(index)}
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
  </>
);
