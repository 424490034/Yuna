import { localized, t } from '../../i18n';
import React, { useMemo, useState } from 'react';
import { Checkbox } from 'antd';
import styled from 'styled-components';
import { DownloaderTheme } from '../../styles/tokens';
import { formatBytes } from '../../pages/Downloads/utils';
import type { TorrentMetadata } from '../../../../../../main/utils/aria2/utils/torrent';

/** 文件类型 */
type FileKind = 'all' | 'video' | 'audio' | 'image' | 'document' | 'other';

/** 文件类型选项 */
const FILE_KIND_OPTIONS: Array<{ key: FileKind; label: string }> = localized([
  { key: 'all', label: "All" },
  { key: 'video', label: "Video" },
  { key: 'audio', label: "Audio" },
  { key: 'image', label: "Images" },
  { key: 'document', label: "Documents" },
  { key: 'other', label: "Other" },
]);

/** 扩展名分类 */
const KIND_EXTENSIONS: Record<Exclude<FileKind, 'all'>, string[]> = {
  video: ['mp4', 'mkv', 'avi', 'mov', 'wmv', 'flv', 'webm', 'ts', 'm2ts'],
  audio: ['mp3', 'flac', 'wav', 'aac', 'ogg', 'm4a', 'ape'],
  image: ['jpg', 'jpeg', 'png', 'gif', 'webp', 'bmp', 'svg', 'heic'],
  document: ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'epub', 'mobi', 'zip', 'rar', '7z'],
  other: [],
};

/** 容器 */
const Root = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  border: 1px solid var(--dl-border);
  border-radius: 8px;
  padding: 10px;
`;

/** 摘要行 */
const Summary = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-muted-foreground);
`;

/** 名称 */
const Name = styled.span`
  color: var(--dl-foreground);
  font-weight: ${DownloaderTheme.fontWeight.medium};
`;

/** 操作行 */
const ActionRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
`;

/** 类型按钮 */
const KindButton = styled.button<{ $active: boolean }>`
  border: 1px solid var(--dl-border);
  border-radius: 999px;
  padding: 2px 8px;
  background: ${(props) => (props.$active ? 'var(--dl-accent)' : 'transparent')};
  color: ${(props) =>
    props.$active ? 'var(--dl-foreground)' : 'var(--dl-muted-foreground)'};
  font-size: ${DownloaderTheme.fontSize.tiny};
  cursor: pointer;
`;

/** 文本按钮 */
const TextButton = styled.button`
  margin-left: auto;
  border: none;
  background: transparent;
  color: var(--dl-focus-ring);
  font-size: ${DownloaderTheme.fontSize.tiny};
  cursor: pointer;
`;

/** 文件列表 */
const FileList = styled.div`
  display: flex;
  flex-direction: column;
  max-height: 180px;
  overflow: auto;
`;

/** 文件行 */
const FileRow = styled.label`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 2px;
  font-size: ${DownloaderTheme.fontSize.small};
  cursor: pointer;

  &:hover {
    background: var(--dl-accent);
  }
`;

/** 路径 */
const FilePath = styled.span`
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/** 大小 */
const FileSize = styled.span`
  color: var(--dl-muted-foreground);
  font-variant-numeric: tabular-nums;
`;

/** 空态 */
const Empty = styled.div`
  padding: 12px;
  text-align: center;
  color: var(--dl-muted-foreground);
  font-size: ${DownloaderTheme.fontSize.small};
`;

/**
 * 判断文件类型
 * @param path 文件路径
 * @returns 文件类型
 */
const getFileKind = (path: string): Exclude<FileKind, 'all'> => {
  const extension = path.split('.').pop()?.toLowerCase() ?? '';
  const matched = (
    Object.keys(KIND_EXTENSIONS) as Array<Exclude<FileKind, 'all'>>
  ).find((kind) => KIND_EXTENSIONS[kind].includes(extension));
  return matched ?? 'other';
};

/** 种子文件面板属性 */
export interface TorrentFilePanelProps {
  /** 种子元数据 */
  metadata: TorrentMetadata;
  /** 已选文件序号 */
  selected: number[];
  /** 是否显示种子名称 */
  showName?: boolean;
  /** 选择变更 */
  onChange: (selected: number[]) => void;
}

/**
 * 种子文件选择面板
 * @param props 面板属性
 * @returns 面板元素
 */
export const TorrentFilePanel: React.FC<TorrentFilePanelProps> = ({
  metadata,
  selected,
  showName = true,
  onChange,
}: TorrentFilePanelProps) => {
  // 当前类型筛选
  const [kind, setKind] = useState<FileKind>('all');
  // 已选集合
  const selectedSet = useMemo(() => new Set(selected), [selected]);
  // 当前显示文件
  const visibleFiles = useMemo(
    () =>
      metadata.files.filter(
        (file) => kind === 'all' || getFileKind(file.path) === kind,
      ),
    [kind, metadata.files],
  );
  // 当前显示文件是否全选
  const allVisibleSelected =
    visibleFiles.length > 0 &&
    visibleFiles.every((file) => selectedSet.has(file.index));

  /**
   * 切换单个文件
   * @param index 文件序号
   * @param checked 是否选中
   */
  const handleToggle = (index: number, checked: boolean) => {
    const next = new Set(selectedSet);
    if (checked) {
      next.add(index);
    } else {
      next.delete(index);
    }
    onChange([...next].sort((left, right) => left - right));
  };

  /**
   * 切换当前筛选文件的选中状态
   */
  const handleToggleVisible = () => {
    const next = new Set(selectedSet);
    if (allVisibleSelected) {
      visibleFiles.forEach((file) => next.delete(file.index));
    } else {
      visibleFiles.forEach((file) => next.add(file.index));
    }
    onChange([...next].sort((left, right) => left - right));
  };

  return (
    <Root>
      <Summary>
        {showName ? <Name>{metadata.name}</Name> : null}
        <span>
          {metadata.files.length} {t("files ·")} {formatBytes(metadata.totalLength)} ·{' '}
          {t('Selected')} {selected.length}
        </span>
      </Summary>
      <ActionRow>
        {FILE_KIND_OPTIONS.map((option) => (
          <KindButton
            key={option.key}
            type="button"
            $active={kind === option.key}
            onClick={() => setKind(option.key)}
          >
            {option.label}
          </KindButton>
        ))}
        <TextButton type="button" onClick={handleToggleVisible}>
          {allVisibleSelected ? t("Clear current filter") : t("Select all in current filter")}
        </TextButton>
      </ActionRow>
      <FileList>
        {visibleFiles.length === 0 ? (
          <Empty>{t("No files of this type")}</Empty>
        ) : (
          visibleFiles.map((file) => (
            <FileRow key={file.index}>
              <Checkbox
                checked={selectedSet.has(file.index)}
                onChange={(event) =>
                  handleToggle(file.index, event.target.checked)
                }
              />
              <FilePath title={file.path}>{file.path}</FilePath>
              <FileSize>{formatBytes(file.length)}</FileSize>
            </FileRow>
          ))
        )}
      </FileList>
    </Root>
  );
};
