import { CommonFileItem } from '../../../../../../../../../apis/commonFiles';

// info 文件类型文案字典
const FileKindTextMap: Record<CommonFileItem['mediaKind'], string> = {
  image: '图片文件',
  video: '视频文件',
  audio: '音频文件',
  document: '文档文件',
  other: '文件',
};

// info 格式化文件大小
export const formatCommonFileSize = (size?: number): string => {
  if (typeof size !== 'number') return '--';
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  if (size < 1024 * 1024 * 1024) return `${(size / 1024 / 1024).toFixed(1)} MB`;

  return `${(size / 1024 / 1024 / 1024).toFixed(1)} GB`;
};

// info 格式化文件修改时间
export const formatCommonFileModifiedAt = (modifiedAt?: string): string => {
  if (!modifiedAt) return '--';

  return new Date(modifiedAt).toLocaleString('zh-CN', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
};

// info 获取文件类型文案
export const getCommonFileTypeText = (item: CommonFileItem): string => {
  if (item.kind === 'folder') return '文件夹';
  if (item.ext) return `${item.ext.replace('.', '').toUpperCase()} ${FileKindTextMap[item.mediaKind]}`;

  return FileKindTextMap[item.mediaKind];
};
