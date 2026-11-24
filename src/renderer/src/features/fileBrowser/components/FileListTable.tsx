/**
 * 文件共享浏览器 — 文件列表表格组件
 * 使用 antd Table 展示文件夹和文件的详细信息
 * 支持深色/浅色主题切换，文件类型彩色图标，卡片圆角阴影
 */
import React, { useCallback, useMemo } from 'react';
import { Table, Empty } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { FileItem } from '../types';
import {
  DEFAULT_FILE_ICON,
  FILE_TYPE_ICON,
  FILE_TYPE_LABEL,
  filterByName,
  formatDate,
  formatFileSize,
} from '../utils/fileMeta';
import {
  FileIconWrapper,
  FileLink,
  FileNameCell,
  FolderLink,
  SizeText,
  TableWrapper,
  TimeText,
  TypeText,
} from './fileListTable.styles';

type FileListTableProps = {
  /** 过滤后的文件列表 */
  files: FileItem[];
  /** 搜索关键词 */
  searchValue: string;
  /** 点击文件夹导航回调 */
  onFolderNavigate: (href: string) => void;
  /** 点击图片/视频预览回调 */
  onMediaPreview: (file: FileItem) => void;
  /** 是否为深色模式 */
  isDark: boolean;
};

export const FileListTable: React.FC<FileListTableProps> = ({
  files,
  searchValue,
  onFolderNavigate,
  onMediaPreview,
  isDark,
}) => {
  /** 搜索过滤后的文件列表 */
  const filtered = useMemo<FileItem[]>(
    () => filterByName(files, searchValue),
    [files, searchValue],
  );

  /** antd Table 列定义 */
  const columns = useMemo<ColumnsType<FileItem>>(
    () => [
      {
        title: '文件名',
        dataIndex: 'name',
        key: 'name',
        render: (_: string, record: FileItem) => {
          // 是否为媒体文件（图片/视频，用模态框预览）
          const isMedia = record.type === 'image' || record.type === 'video';
          const icon = FILE_TYPE_ICON[record.type] || DEFAULT_FILE_ICON;

          return (
            <FileNameCell>
              <FileIconWrapper>{icon}</FileIconWrapper>
              {record.type !== 'directory' ? (
                <FileLink
                  href={record.href}
                  target={isMedia ? undefined : '_blank'}
                  rel="noopener noreferrer"
                  isDark={isDark}
                  onClick={(e) => {
                    if (isMedia) {
                      e.preventDefault();
                    }
                  }}
                >
                  {record.name}
                </FileLink>
              ) : (
                <FolderLink
                  href={record.href}
                  isDark={isDark}
                  onClick={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    onFolderNavigate(record.href);
                  }}
                >
                  {record.name}
                </FolderLink>
              )}
            </FileNameCell>
          );
        },
      },
      {
        title: '大小',
        dataIndex: 'size',
        key: 'size',
        align: 'right',
        width: 120,
        render: (_: number, record: FileItem) => (
          <SizeText isDark={isDark}>
            {record.type === 'directory' ? '-' : formatFileSize(record.size)}
          </SizeText>
        ),
      },
      {
        title: '类型',
        dataIndex: 'type',
        key: 'type',
        width: 100,
        render: (type: string) => (
          <TypeText isDark={isDark}>{FILE_TYPE_LABEL[type] || '其它'}</TypeText>
        ),
      },
      {
        title: '修改时间',
        dataIndex: 'modifiedAt',
        key: 'modifiedAt',
        align: 'right',
        width: 130,
        render: (isoString: string) => (
          <TimeText isDark={isDark}>{formatDate(isoString)}</TimeText>
        ),
      },
    ],
    [isDark, onFolderNavigate],
  );

  /** 行点击事件处理 */
  const handleRow = useCallback(
    (record: FileItem) => ({
      onClick: () => {
        if (record.type === 'directory') {
          onFolderNavigate(record.href);
        } else if (record.type === 'image' || record.type === 'video') {
          onMediaPreview(record);
        } else {
          // 音频及其他文件：在新窗口中打开下载链接
          window.open(record.href, '_blank', 'noopener,noreferrer');
        }
      },
      style: {
        cursor: 'pointer',
      },
    }),
    [onFolderNavigate, onMediaPreview],
  );

  /** 空状态 locale 配置 */
  const emptyConfig = useMemo(
    () => ({
      emptyText: (
        <Empty
          description={searchValue.trim() ? '未找到匹配文件' : '暂无文件'}
          image={Empty.PRESENTED_IMAGE_SIMPLE}
        />
      ),
    }),
    [searchValue],
  );

  return (
    <TableWrapper isDark={isDark}>
      <Table<FileItem>
        columns={columns}
        dataSource={filtered}
        rowKey="href"
        pagination={false}
        onRow={handleRow}
        locale={emptyConfig}
        loading={false}
      />
    </TableWrapper>
  );
};
