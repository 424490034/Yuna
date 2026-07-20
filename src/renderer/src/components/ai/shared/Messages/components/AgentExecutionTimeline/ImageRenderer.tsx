// info ImageRenderer — 图片/文件展示渲染器
// info 在时间线中展示子智能体生成的图片或文件，包含文件名、文件大小、缩略图预览和下载链接
import React, { useMemo } from 'react';
import styled from 'styled-components';
import { FileImageOutlined, DownloadOutlined, CloseCircleFilled } from '@ant-design/icons';
// info 设计 token
import { Radius } from '../../../../../../styles/Radius';
import { FontSize } from '../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../styles/FontWeight';

// info ImageRenderer Props
export interface ImageRendererProps {
  // info 工具名称
  toolName: string;
  // info 工具参数，包含 file_name/file_path/file_size 等
  args: Record<string, unknown>;
  // info 工具执行结果（图片URL或文件路径）
  result?: string;
  // info 是否为错误结果
  isError?: boolean;
}

// info 图片/文件展示行容器
const ImageRow = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 8px 0;
`;

// info 文件头部行（图标 + 文件名 + 文件大小）
const FileHeader = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
`;

// info 文件名称文本
const FileName = styled.span`
  font-size: ${FontSize.Small};
  color: var(--text-primary);
  font-weight: ${FontWeight.Medium};
  word-break: break-all;
  flex: 1;
  min-width: 0;
`;

// info 文件大小标签
const FileSize = styled.span`
  font-size: ${FontSize.XXSmall};
  color: var(--text-secondary);
  white-space: nowrap;
`;

// info 缩略图预览容器
const ThumbnailContainer = styled.div`
  width: 100%;
  max-width: 400px;
  border-radius: ${Radius.Medium};
  border: 1px solid var(--border-color);
  overflow: hidden;
  background: var(--background-secondary);
`;

// info 缩略图图片
const ThumbnailImage = styled.img`
  display: block;
  width: 100%;
  height: auto;
  max-height: 300px;
  object-fit: contain;
  cursor: pointer;
  transition: opacity 0.2s ease;

  &:hover {
    opacity: 0.85;
  }
`;

// info 下载链接按钮
const DownloadLink = styled.a`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: ${FontSize.XSmall};
  color: var(--primary);
  text-decoration: none;
  cursor: pointer;

  &:hover {
    text-decoration: underline;
  }
`;

// info 非图片文件提示
const NonImageHint = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 10px;
  background: var(--background-secondary);
  border-radius: ${Radius.Medium};
  border: 1px solid var(--border-color);
  font-size: ${FontSize.Small};
  color: var(--text-secondary);
`;

// info 格式化文件大小
// info 将字节数转为可读格式（B/KB/MB）
const formatFileSize = (bytes: number): string => {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

// info 判断是否为图片类型
// info 根据文件名后缀判断是否为可预览的图片
const isImageFile = (fileName: string): boolean => {
  const imageExtensions = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.svg'];
  const lower = fileName.toLowerCase();
  return imageExtensions.some((ext) => lower.endsWith(ext));
};

// info ImageRenderer 组件
// info 渲染图片/文件展示：文件名 + 文件大小 + 缩略图预览 + 下载链接
const ImageRendererComponent: React.FC<ImageRendererProps> = ({
  toolName,
  args,
  result,
  isError,
}) => {
  // info 提取文件名
  const fileName = useMemo(() => {
    return String(args.file_name ?? args.name ?? args.file_path ?? '');
  }, [args]);

  // info 提取文件大小并格式化
  const fileSize = useMemo(() => {
    const size = Number(args.file_size ?? args.size ?? 0);
    return size > 0 ? formatFileSize(size) : '';
  }, [args]);

  // info 判断是否为图片
  const isImage = useMemo(() => {
    return isImageFile(fileName) || (result ? isImageFile(result) : false);
  }, [fileName, result]);

  // info 获取预览 URL
  const previewUrl = useMemo(() => {
    if (result && result.startsWith('http')) return result;
    if (result && result.startsWith('data:')) return result;
    return '';
  }, [result]);

  // info 获取下载 URL
  const downloadUrl = useMemo(() => {
    return result?.startsWith('http') ? result : '';
  }, [result]);

  return (
    <ImageRow>
      {/* 文件头部 */}
      <FileHeader>
        <FileImageOutlined style={{ color: 'var(--text-secondary)', fontSize: 14 }} />
        <FileName>{fileName || toolName || '未知文件'}</FileName>
        {fileSize && <FileSize>{fileSize}</FileSize>}
        {isError && <CloseCircleFilled style={{ color: 'var(--error)', fontSize: 14 }} />}
      </FileHeader>

      {/* 错误状态 */}
      {isError && (
        <NonImageHint>文件加载失败</NonImageHint>
      )}

      {/* 图片缩略图预览 */}
      {!isError && isImage && previewUrl && (
        <ThumbnailContainer>
          <ThumbnailImage
            src={previewUrl}
            alt={fileName}
            onClick={() => downloadUrl && window.open(downloadUrl, '_blank')}
          />
        </ThumbnailContainer>
      )}

      {/* 非图片文件提示 */}
      {!isError && !isImage && (
        <NonImageHint>
          <FileImageOutlined />
          非图片文件，暂不支持预览
        </NonImageHint>
      )}

      {/* 下载链接 */}
      {!isError && downloadUrl && (
        <DownloadLink href={downloadUrl} target="_blank" rel="noopener noreferrer">
          <DownloadOutlined />
          下载文件
        </DownloadLink>
      )}
    </ImageRow>
  );
};

ImageRendererComponent.displayName = 'ImageRenderer';

export const ImageRenderer = React.memo(ImageRendererComponent);

export default ImageRenderer;