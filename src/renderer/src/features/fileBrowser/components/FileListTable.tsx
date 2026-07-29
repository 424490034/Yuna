/**
 * 文件共享浏览器 — 文件列表表格组件
 * 使用 antd Table 展示文件夹和文件的详细信息
 * 支持深色/浅色主题切换，文件类型彩色图标，卡片圆角阴影
 */
import React, { useCallback, useMemo } from 'react';
import { Table, Empty } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
  FolderFilled,
  FileImageFilled,
  PlayCircleFilled,
  SoundFilled,
  FileTextFilled,
} from '@ant-design/icons';
import styled from 'styled-components';
import { Color } from '../../../styles/Color';
import { FileItem, FileListResponse } from '../types';

type FileListTableProps = {
  /** 过滤后的文件列表 */
  files: FileItem[];
  /** API 响应原始数据 */
  response: FileListResponse | null;
  /** 搜索关键词 */
  searchValue: string;
  /** 点击文件夹导航回调 */
  onFolderNavigate: (href: string) => void;
  /** 点击图片/视频预览回调 */
  onMediaPreview: (file: FileItem) => void;
  /** 是否为深色模式 */
  isDark: boolean;
};

/** 格式化文件大小为易读字符串 */
const formatFileSize = (bytes: number): string => {
  if (bytes === 0) return '-';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const k = 1024;
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  const size = bytes / Math.pow(k, i);

  return `${size.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
};

/** 格式化日期为简短显示 */
const formatDate = (isoString: string): string => {
  const d = new Date(isoString);

  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** 文件类型对应的彩色图标 */
const FILE_TYPE_COLORED_ICON: Record<string, React.ReactElement<any>> = {
  directory: <FolderFilled style={{ color: '#f5c53f', fontSize: 18 }} />,
  image: <FileImageFilled style={{ color: '#4CAF50', fontSize: 18 }} />,
  video: <PlayCircleFilled style={{ color: '#F44336', fontSize: 18 }} />,
  audio: <SoundFilled style={{ color: '#2196F3', fontSize: 18 }} />,
};

/** 默认文件图标 */
const DEFAULT_FILE_ICON = (
  <FileTextFilled style={{ color: '#9E9E9E', fontSize: 18 }} />
);

/** 文件类型中文标签 */
const FILE_TYPE_LABEL: Record<string, string> = {
  directory: '目录',
  image: '图片',
  video: '视频',
  audio: '音频',
  other: '其它',
};

export const FileListTable: React.FC<FileListTableProps> = ({
  files,
  searchValue,
  onFolderNavigate,
  onMediaPreview,
  isDark,
}) => {
  /** 搜索过滤后的文件列表 */
  const filtered = useMemo<FileItem[]>(() => {
    if (!searchValue.trim()) return files;

    const keyword = searchValue.toLowerCase();

    return files.filter((f) => f.name.toLowerCase().includes(keyword));
  }, [files, searchValue]);

  /** antd Table 列定义 */
  const columns = useMemo<ColumnsType<FileItem>>(() => [
    {
      title: '文件名',
      dataIndex: 'name',
      key: 'name',
      render: (_: string, record: FileItem) => {
        // 是否为媒体文件（图片/视频，用模态框预览）
        const isMedia = record.type === 'image' || record.type === 'video';
        const icon =
          FILE_TYPE_COLORED_ICON[record.type] || DEFAULT_FILE_ICON;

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
        <TypeText isDark={isDark}>
          {FILE_TYPE_LABEL[type] || '其它'}
        </TypeText>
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
  ], [isDark]);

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
          description="暂无文件"
          image={Empty.PRESENTED_IMAGE_SIMPLE}
        />
      ),
    }),
    [],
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

/** 表格外层包装器：圆角卡片 + 阴影 */
const TableWrapper = styled.div<{ isDark: boolean }>`
  border: 1px solid ${({ isDark }) => (isDark ? '#2d2d44' : Color.BorderColor)};
  border-radius: 10px;
  overflow: hidden;
  box-shadow: ${({ isDark }) =>
    isDark
      ? '0 2px 8px rgba(0,0,0,0.3)'
      : '0 2px 8px rgba(0,0,0,0.06)'};

  /* 表格背景 */
  .ant-table {
    background: ${({ isDark }) => (isDark ? '#1e1e2e' : '#ffffff')};
  }

  /* 表头样式 */
  .ant-table-thead > tr > th {
    font-size: 14px;
    font-weight: 600;
    color: ${({ isDark }) => (isDark ? '#cdcdcd' : '#333333')};
    background: ${({ isDark }) => (isDark ? '#2a2a3e' : '#f8f8f8')};
    border-bottom: 1px solid
      ${({ isDark }) => (isDark ? '#2d2d44' : Color.BorderColor)};
  }

  /* 单元格样式 */
  .ant-table-tbody > tr > td {
    border-bottom: 1px solid
      ${({ isDark }) => (isDark ? '#2d2d44' : Color.BorderColor)};
    color: ${({ isDark }) => (isDark ? '#cdcdcd' : '#333333')};
  }

  .ant-table-tbody > tr:last-child > td {
    border-bottom: none;
  }

  /* 行 hover 效果 */
  .ant-table-row:hover > td {
    background: ${({ isDark }) =>
      isDark ? 'rgba(44,104,255,0.08)' : 'rgba(44,104,255,0.04)'} !important;
  }

  /* 空状态居中 */
  .ant-empty-description {
    color: ${({ isDark }) => (isDark ? '#999' : '#999')};
  }

  /* antd Table 空状态图标 */
  .ant-empty-img-simple-path {
    fill: ${({ isDark }) => (isDark ? '#666' : undefined)};
  }

  .ant-empty-img-simple-ellipse {
    fill: ${({ isDark }) => (isDark ? '#333' : undefined)};
  }

  .ant-empty-img-simple-g {
    stroke: ${({ isDark }) => (isDark ? '#444' : undefined)};
  }
`;

/** 文件名单元格布局 */
const FileNameCell = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
`;

/** 文件图标包装器 */
const FileIconWrapper = styled.span`
  font-size: 18px;
  flex-shrink: 0;
  display: flex;
  align-items: center;
`;

/** 普通文件的下载链接 */
const FileLink = styled.a<{ isDark: boolean }>`
  color: ${({ isDark }) => (isDark ? '#cdcdcd' : '#333333')};
  font-size: 14px;
  text-decoration: none;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;

  &:hover {
    color: ${Color.Primary};
    text-decoration: underline;
  }
`;

/** 文件夹的导航链接 */
const FolderLink = styled.a<{ isDark: boolean }>`
  color: ${Color.Primary};
  font-size: 14px;
  text-decoration: none;
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;

  &:hover {
    text-decoration: underline;
  }
`;

/** 文件大小文字 */
const SizeText = styled.span<{ isDark: boolean }>`
  color: ${({ isDark }) => (isDark ? '#999' : '#666666')};
  font-size: 13px;
`;

/** 文件类型文字 */
const TypeText = styled.span<{ isDark: boolean }>`
  color: ${({ isDark }) => (isDark ? '#999' : '#666666')};
  font-size: 13px;
`;

/** 修改时间文字 */
const TimeText = styled.span<{ isDark: boolean }>`
  color: ${({ isDark }) => (isDark ? '#888' : '#999999')};
  font-size: 12px;
`;
