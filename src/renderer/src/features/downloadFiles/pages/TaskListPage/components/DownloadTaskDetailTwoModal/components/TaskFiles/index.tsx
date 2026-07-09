import React, { useState, useMemo, useCallback } from 'react';
import { Table, Button, Space, Progress, Typography, Tag } from 'antd';
import {
  VideoCameraOutlined,
  AudioOutlined,
  FileImageOutlined,
  FileTextOutlined,
  FileOutlined,
} from '@ant-design/icons';
import styled from 'styled-components';
import { Color } from '../../../../../../../../styles/Color';
import { FontSize } from '../../../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../../../styles/FontWeight';
import type { FileInfo } from '../../../../../../../../apis/aria2/query';
import type { ColumnsType } from 'antd/es/table';
import type { TableProps } from 'antd';

interface TaskFilesProps {
  files?: FileInfo[];
  selectedFiles?: string[];
  onSelectionChange?: (selectedFiles: string[]) => void;
}

const Container = styled.div`
  .ant-table {
    font-size: ${FontSize.Small};
  }

  .ant-table-thead > tr > th {
    background: ${Color.Background};
    font-weight: ${FontWeight.Medium};
  }
`;

const FilterButtons = styled.div`
  margin-bottom: 16px;
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
`;

const FilterButton = styled(Button)``;

const SummaryInfo = styled.div`
  margin-top: 16px;
  padding: 12px;
  background: ${Color.Background};
  border-radius: 6px;
  display: flex;
  justify-content: space-between;
  align-items: center;
`;

const FileIcon = styled.span`
  margin-right: 8px;
  color: ${Color.TextSecondary};
`;

const FileName = styled.div`
  display: flex;
  align-items: center;
  word-break: break-all;
`;

const formatBytes = (bytes: number): string => {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
};

const getFileExtension = (path: string): string => {
  const parts = path.split('.');
  return parts.length > 1 ? parts[parts.length - 1].toLowerCase() : '';
};

const getFileIcon = (extension: string) => {
  const videoExts = ['mp4', 'avi', 'mkv', 'mov', 'wmv', 'flv', 'webm', 'm4v'];
  const audioExts = ['mp3', 'wav', 'flac', 'aac', 'ogg', 'wma', 'm4a'];
  const imageExts = ['jpg', 'jpeg', 'png', 'gif', 'bmp', 'svg', 'webp'];
  const docExts = ['txt', 'doc', 'docx', 'pdf', 'xls', 'xlsx', 'ppt', 'pptx'];

  if (videoExts.includes(extension)) {
    return <VideoCameraOutlined style={{ color: Color.TextPrimary }} />;
  }
  if (audioExts.includes(extension)) {
    return <AudioOutlined style={{ color: Color.TextPrimary }} />;
  }
  if (imageExts.includes(extension)) {
    return <FileImageOutlined style={{ color: Color.TextPrimary }} />;
  }
  if (docExts.includes(extension)) {
    return <FileTextOutlined style={{ color: Color.Primary }} />;
  }
  return <FileOutlined />;
};

const getFileType = (extension: string): string => {
  const videoExts = ['mp4', 'avi', 'mkv', 'mov', 'wmv', 'flv', 'webm', 'm4v'];
  const audioExts = ['mp3', 'wav', 'flac', 'aac', 'ogg', 'wma', 'm4a'];
  const imageExts = ['jpg', 'jpeg', 'png', 'gif', 'bmp', 'svg', 'webp'];
  const docExts = ['txt', 'doc', 'docx', 'pdf', 'xls', 'xlsx', 'ppt', 'pptx'];

  if (videoExts.includes(extension)) return 'video';
  if (audioExts.includes(extension)) return 'audio';
  if (imageExts.includes(extension)) return 'image';
  if (docExts.includes(extension)) return 'document';
  return 'other';
};

export const TaskFiles: React.FC<TaskFilesProps> = ({
  files = [],
  selectedFiles = [],
  onSelectionChange,
}) => {
  const [filterType, setFilterType] = useState<string>('all');

  const processedFiles: ProcessedFile[] = useMemo(() => {
    return files.map((file, index) => {
      const fileName =
        file.path.split('/').pop() || file.path.split('\\').pop() || file.path;
      const extension = getFileExtension(fileName);
      const fileType = getFileType(extension);
      const totalLength = parseInt(file.length || '0');
      const completedLength = parseInt(file.completedLength || '0');
      const progress =
        totalLength > 0 ? (completedLength / totalLength) * 100 : 0;

      return {
        ...file,
        key: file.index || index.toString(),
        fileName,
        extension,
        fileType,
        totalLength,
        completedLength,
        progress,
      } as ProcessedFile;
    });
  }, [files]);

  const filteredFiles = useMemo(() => {
    if (filterType === 'all') return processedFiles;
    return processedFiles.filter((file) => file.fileType === filterType);
  }, [processedFiles, filterType]);

  const selectedFilesSummary = useMemo(() => {
    const selected = processedFiles.filter((file) =>
      selectedFiles.includes(file.key),
    );
    const totalSize = selected.reduce((sum, file) => sum + file.totalLength, 0);
    const completedSize = selected.reduce(
      (sum, file) => sum + file.completedLength,
      0,
    );

    return {
      count: selected.length,
      totalSize,
      completedSize,
    };
  }, [processedFiles, selectedFiles]);

  const handleSelectionChange = useCallback(
    (selectedRowKeys: React.Key[]) => {
      onSelectionChange?.(selectedRowKeys.map((key) => key.toString()));
    },
    [onSelectionChange],
  );

  const getFilterCount = useCallback(
    (type: string) => {
      if (type === 'all') return processedFiles.length;
      return processedFiles.filter((file) => file.fileType === type).length;
    },
    [processedFiles],
  );

  const columns: ColumnsType<ProcessedFile> = [
    {
      title: '文件名',
      dataIndex: 'fileName',
      key: 'fileName',
      width: '40%',
      render: (text: string, record: ProcessedFile) => (
        <FileName>
          <FileIcon>{getFileIcon(record.extension)}</FileIcon>
          {text}
        </FileName>
      ),
    },
    {
      title: '扩展名',
      dataIndex: 'extension',
      key: 'extension',
      width: '10%',
      render: (text: string) => <Tag color="default">{text || '-'}</Tag>,
    },
    {
      title: '进度',
      dataIndex: 'progress',
      key: 'progress',
      width: '20%',
      render: (progress: number) => (
        <Progress
          percent={Math.round(progress)}
          size="small"
          status={progress === 100 ? 'success' : 'active'}
        />
      ),
    },
    {
      title: '已完成',
      dataIndex: 'completedLength',
      key: 'completedLength',
      width: '15%',
      render: (size: number) => formatBytes(size),
    },
    {
      title: '总大小',
      dataIndex: 'totalLength',
      key: 'totalLength',
      width: '15%',
      render: (size: number) => formatBytes(size),
    },
  ];

  const rowSelection: TableProps<ProcessedFile>['rowSelection'] = {
    selectedRowKeys: selectedFiles,
    onChange: handleSelectionChange,
    getCheckboxProps: (record: ProcessedFile) => ({
      name: record.fileName,
    }),
  };

  return (
    <Container>
      <FilterButtons>
        <FilterButton
          type={filterType === 'all' ? 'primary' : 'default'}
          onClick={() => setFilterType('all')}
        >
          全部 ({getFilterCount('all')})
        </FilterButton>
        <FilterButton
          type={filterType === 'video' ? 'primary' : 'default'}
          onClick={() => setFilterType('video')}
          icon={<VideoCameraOutlined />}
        >
          视频 ({getFilterCount('video')})
        </FilterButton>
        <FilterButton
          type={filterType === 'audio' ? 'primary' : 'default'}
          onClick={() => setFilterType('audio')}
          icon={<AudioOutlined />}
        >
          音频 ({getFilterCount('audio')})
        </FilterButton>
        <FilterButton
          type={filterType === 'image' ? 'primary' : 'default'}
          onClick={() => setFilterType('image')}
          icon={<FileImageOutlined />}
        >
          图片 ({getFilterCount('image')})
        </FilterButton>
        <FilterButton
          type={filterType === 'document' ? 'primary' : 'default'}
          onClick={() => setFilterType('document')}
          icon={<FileTextOutlined />}
        >
          文档 ({getFilterCount('document')})
        </FilterButton>
      </FilterButtons>

      <Table<ProcessedFile>
        columns={columns}
        dataSource={filteredFiles}
        rowSelection={rowSelection}
        pagination={false}
        scroll={{ y: 400 }}
        size="small"
      />

      <SummaryInfo>
        <Typography.Text>
          已选择 {selectedFilesSummary.count} 个文件
        </Typography.Text>
        <Space>
          <Typography.Text type="secondary">
            已完成: {formatBytes(selectedFilesSummary.completedSize)}
          </Typography.Text>
          <Typography.Text type="secondary">
            总大小: {formatBytes(selectedFilesSummary.totalSize)}
          </Typography.Text>
        </Space>
      </SummaryInfo>
    </Container>
  );
};

type ProcessedFile = FileInfo & {
  key: string;
  fileName: string;
  extension: string;
  fileType: string;
  totalLength: number;
  completedLength: number;
  progress: number;
};
