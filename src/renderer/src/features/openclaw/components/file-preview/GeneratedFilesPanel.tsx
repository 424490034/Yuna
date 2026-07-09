/**
 * 生成文件行内面板
 * 在执行图下方展示本轮 AI 生成/修改的文件卡片列表
 */
import { useCallback, useMemo } from 'react';
import {
  FileOutlined,
  FileMarkdownOutlined,
  FileTextOutlined,
  CodeOutlined,
  PlusOutlined,
  EditOutlined,
  Html5Outlined,
} from '@ant-design/icons';
import styled from 'styled-components';
import type { GeneratedFile } from '../../lib/generated-files';
import {
  computeLineStats,
  generatedFileHasContent,
} from '../../lib/generated-files';
import {
  generatedFileToTarget,
  useArtifactPanelStore,
} from '../../stores/artifact-panel';

/* 文件图标映射 */
const FILE_ICON_MAP: Record<string, typeof FileOutlined> = {
  code: CodeOutlined,
  html: Html5Outlined,
  document: FileMarkdownOutlined,
  snapshot: FileOutlined,
  video: FileOutlined,
  audio: FileOutlined,
  other: FileTextOutlined,
};

/* 容器 */
const FilesContainer = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 0.375rem;
  padding: 0.375rem 0;
`;

/* 单个文件药丸按钮 */
const FilePill = styled.button`
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  padding: 0.25rem 0.625rem;
  border: 1px solid hsl(var(--border) / 0.4);
  border-radius: 9999px;
  background: transparent;
  color: hsl(var(--foreground));
  font-size: 0.75rem;
  cursor: pointer;
  transition:
    background-color var(--duration-fast) var(--ease-out),
    border-color var(--duration-fast) var(--ease-out),
    color var(--duration-fast) var(--ease-out);
  max-width: 100%;

  &:focus-visible {
    outline: 2px solid hsl(var(--primary) / 0.55);
    outline-offset: 2px;
  }

  &:hover {
    background: hsl(var(--muted) / 0.4);
    border-color: hsl(var(--border));
  }
`;

/* 文件名（截断） */
const PillFileName = styled.span`
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/* 操作徽章（新建/修改） */
const ActionBadge = styled.span<{ $action: 'created' | 'modified' }>`
  font-size: 0.625rem;
  padding: 0 0.25rem;
  border-radius: 0.25rem;
  background: ${({ $action }) =>
    $action === 'created'
      ? 'hsl(var(--primary) / 0.12)'
      : 'hsl(var(--muted) / 0.45)'};
  color: ${({ $action }) =>
    $action === 'created' ? 'hsl(var(--primary))' : 'hsl(var(--foreground))'};
  white-space: nowrap;
`;

/* 行级变更统计 */
const LineStats = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  font-size: 0.625rem;
  font-family: monospace;
  white-space: nowrap;
`;

/* 新增行数 */
const AddedCount = styled.span`
  color: hsl(var(--primary));
`;

/* 删除行数 */
const RemovedCount = styled.span`
  color: hsl(var(--destructive));
`;

/* 面板属性 */
interface GeneratedFilesPanelProps {
  /* 本轮 AI 生成的文件列表 */
  files: GeneratedFile[];
}

/* 生成文件行内面板组件 */
export function GeneratedFilesPanel({ files }: GeneratedFilesPanelProps) {
  const openPreview = useArtifactPanelStore((s) => s.openPreview);

  /* 点击文件卡片打开预览面板 */
  const handleOpen = useCallback(
    (file: GeneratedFile) => {
      openPreview(generatedFileToTarget(file));
    },
    [openPreview],
  );

  /* 文件卡片渲染列表 */
  const fileCards = useMemo(
    () =>
      files.map((file) => {
        const IconComp = FILE_ICON_MAP[file.contentType] ?? FileTextOutlined;
        const stats = computeLineStats(file);
        const hasContent = generatedFileHasContent(file);
        return (
          <FilePill
            key={file.filePath}
            type="button"
            title={file.filePath}
            aria-label={`打开 ${file.fileName} 的变更预览，${file.action === 'created' ? '新建' : '修改'}${stats ? `，新增 ${stats.added} 行，删除 ${stats.removed} 行` : ''}`}
            onClick={() => handleOpen(file)}
          >
            <IconComp aria-hidden="true" style={{ fontSize: 12 }} />
            <PillFileName>{file.fileName}</PillFileName>
            <ActionBadge $action={file.action}>
              {file.action === 'created' ? (
                <>
                  <PlusOutlined aria-hidden="true" style={{ fontSize: 9 }} />{' '}
                  新建
                </>
              ) : (
                <>
                  <EditOutlined aria-hidden="true" style={{ fontSize: 9 }} />{' '}
                  修改
                </>
              )}
            </ActionBadge>
            {hasContent && stats && (stats.added > 0 || stats.removed > 0) && (
              <LineStats>
                {stats.added > 0 && <AddedCount>+{stats.added}</AddedCount>}
                {stats.removed > 0 && (
                  <RemovedCount>-{stats.removed}</RemovedCount>
                )}
              </LineStats>
            )}
          </FilePill>
        );
      }),
    [files, handleOpen],
  );

  if (files.length === 0) return null;

  return <FilesContainer>{fileCards}</FilesContainer>;
}
