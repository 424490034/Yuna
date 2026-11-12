import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import styled from 'styled-components';
import type { FileInfo } from '../../../../../../apis/aria2/query';
import { useChangeTaskOptions } from '../../../../../../apis/aria2/query';
import { useMessage } from '../../../../../../hooks/useMessage';
import { DownloaderButton } from '../../../../components/ui/Button';
import { DownloaderCheckbox } from '../../../../components/ui/Form';
import { DownloaderProgress } from '../../../../components/ui/Feedback';
import { DownloaderTheme } from '../../../../styles/tokens';
import { formatBytes } from '../../utils';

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

/** 底部操作 */
const Footer = styled.div`
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  padding-top: 8px;
`;

/** 文件页属性 */
export interface FilesTabProps {
  /** 任务标识 */
  gid: string;
  /** 文件列表 */
  files: FileInfo[];
  /** 是否只读 */
  readOnly: boolean;
}

/**
 * 检查器文件页
 * @param props 文件页属性
 * @returns 文件页元素
 */
export const FilesTab: React.FC<FilesTabProps> = ({
  gid,
  files,
  readOnly,
}: FilesTabProps) => {
  const [selected, setSelected] = useState<number[]>([]);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const message = useMessage();
  const [, changeOptions] = useChangeTaskOptions({ gid, options: {} }, true);

  // 文件选择签名，避免轮询刷新时覆盖用户勾选
  const selectionSignature = useMemo(
    () => files.map((file) => `${file.index}:${file.selected}`).join('|'),
    [files],
  );

  // 保存最新文件列表引用
  const filesRef = useRef(files);
  filesRef.current = files;

  // 文件选择变化时重置选择
  useEffect(() => {
    const current = filesRef.current;
    setSelected(
      current
        .filter((file) => file.selected === 'true')
        .map((file) => Number(file.index)),
    );
    setDirty(false);
  }, [selectionSignature]);

  // 切换文件选择
  const toggleFile = useCallback(
    (index: number) => {
      if (readOnly) {
        return;
      }
      setSelected((prev) =>
        prev.includes(index)
          ? prev.filter((item) => item !== index)
          : [...prev, index],
      );
      setDirty(true);
    },
    [readOnly],
  );

  // 保存选择
  const handleSave = useCallback(async () => {
    if (selected.length === 0) {
      message.error('请至少选择一个文件');
      return;
    }
    setSaving(true);
    try {
      await changeOptions({
        data: { gid, options: { 'select-file': selected.join(',') } },
      });
      setDirty(false);
      message.success('文件选择已保存');
    } catch (err) {
      message.error((err as Error).message || '保存失败');
    } finally {
      setSaving(false);
    }
  }, [changeOptions, gid, message, selected]);

  // 文件总大小
  const totalSize = useMemo(
    () => files.reduce((sum, file) => sum + Number(file.length ?? 0), 0),
    [files],
  );

  return (
    <>
      <List>
        <Header>
          <span />
          <span>文件名</span>
          <span>大小</span>
          <span>进度</span>
        </Header>
        {files.map((file) => {
          const index = Number(file.index);
          const length = Number(file.length ?? 0);
          const completed = Number(file.completedLength ?? 0);
          const percent = length > 0 ? (completed / length) * 100 : 0;
          return (
            <Row key={file.index}>
              <DownloaderCheckbox
                checked={selected.includes(index)}
                disabled={readOnly}
                ariaLabel={`选择文件 ${file.path}`}
                onChange={() => toggleFile(index)}
              />
              <FileName title={file.path}>{file.path}</FileName>
              <Numeric>{formatBytes(length)}</Numeric>
              <DownloaderProgress percent={percent} />
            </Row>
          );
        })}
      </List>
      <Footer>
        <span>
          共 {files.length} 个文件 · {formatBytes(totalSize)}
        </span>
        {!readOnly ? (
          <>
            <DownloaderButton
              size="xs"
              disabled={!dirty}
              onClick={() => {
                setSelected(
                  files
                    .filter((file) => file.selected === 'true')
                    .map((file) => Number(file.index)),
                );
                setDirty(false);
              }}
            >
              重置
            </DownloaderButton>
            <DownloaderButton
              size="xs"
              variant="primary"
              disabled={!dirty}
              loading={saving}
              onClick={handleSave}
            >
              保存
            </DownloaderButton>
          </>
        ) : null}
      </Footer>
    </>
  );
};
