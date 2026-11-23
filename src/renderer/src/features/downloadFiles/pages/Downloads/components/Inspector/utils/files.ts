import { localized } from '../../../../../i18n';
import type { FileInfo } from '../../../../../../../apis/aria2/query';

/** 文件类型筛选值 */
export type DownloadFileFilter =
  | 'all'
  | 'video'
  | 'audio'
  | 'image'
  | 'document'
  | 'archive'
  | 'other';

/** 文件类型筛选选项 */
export const FILE_FILTER_OPTIONS: Array<{
  label: string;
  value: DownloadFileFilter;
}> = localized([
  { label: "All types", value: 'all' },
  { label: "Video", value: 'video' },
  { label: "Audio", value: 'audio' },
  { label: "Images", value: 'image' },
  { label: "Documents", value: 'document' },
  { label: "Archive", value: 'archive' },
  { label: "Other", value: 'other' },
]);

/** 扩展名分类 */
const EXTENSION_GROUPS: Record<
  Exclude<DownloadFileFilter, 'all' | 'other'>,
  string[]
> = {
  video: ['mp4', 'mkv', 'avi', 'mov', 'wmv', 'flv', 'webm', 'm4v', 'ts'],
  audio: ['mp3', 'flac', 'wav', 'aac', 'ogg', 'm4a', 'ape', 'wma'],
  image: ['jpg', 'jpeg', 'png', 'gif', 'bmp', 'webp', 'tif', 'tiff', 'svg'],
  document: [
    'pdf',
    'doc',
    'docx',
    'xls',
    'xlsx',
    'ppt',
    'pptx',
    'txt',
    'md',
    'epub',
  ],
  archive: ['zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'xz', 'iso'],
};

/**
 * 读取文件扩展名
 * @param path 文件路径
 * @returns 小写扩展名
 */
const getExtension = (path: string): string => {
  const name = path.split(/[\\/]/g).pop() ?? '';
  const index = name.lastIndexOf('.');
  return index >= 0 ? name.slice(index + 1).toLowerCase() : '';
};

/**
 * 判断文件类型
 * @param path 文件路径
 * @returns 文件类型
 */
export const resolveFileType = (path: string): DownloadFileFilter => {
  const extension = getExtension(path);
  for (const [type, extensions] of Object.entries(EXTENSION_GROUPS)) {
    if (extensions.includes(extension)) {
      return type as DownloadFileFilter;
    }
  }
  return 'other';
};

/**
 * 按类型筛选文件
 * @param files 文件列表
 * @param filter 类型筛选值
 * @returns 筛选后的文件
 */
export const filterFilesByType = (
  files: FileInfo[],
  filter: DownloadFileFilter,
): FileInfo[] =>
  filter === 'all'
    ? files
    : files.filter((file) => resolveFileType(file.path) === filter);

/**
 * 文件选择是否相等
 * @param left 左选择
 * @param right 右选择
 * @returns 是否相等
 */
export const fileSelectionEqual = (
  left: readonly number[],
  right: readonly number[],
): boolean => {
  if (left.length !== right.length) {
    return false;
  }
  const sortedLeft = [...left].sort((a, b) => a - b);
  const sortedRight = [...right].sort((a, b) => a - b);
  return sortedLeft.every((value, index) => value === sortedRight[index]);
};

/**
 * 将文件索引格式化为 aria2 select-file 表达式
 * aria2 文件索引本身从 1 开始，连续三个及以上合并为区间
 * @param indices 文件索引
 * @returns select-file 表达式
 */
export const formatFileSelection = (indices: readonly number[]): string => {
  if (indices.length === 0) {
    return '';
  }
  const sorted = [...new Set(indices)].sort((a, b) => a - b);
  const parts: string[] = [];
  let start = sorted[0];
  let previous = start;

  // 输出当前连续区间
  const flush = () => {
    if (previous - start + 1 >= 3) {
      parts.push(`${start}-${previous}`);
      return;
    }
    for (let value = start; value <= previous; value += 1) {
      parts.push(`${value}`);
    }
  };

  // 扫描连续编号
  for (let index = 1; index < sorted.length; index += 1) {
    const current = sorted[index];
    if (current === previous + 1) {
      previous = current;
      continue;
    }
    flush();
    start = current;
    previous = current;
  }
  flush();
  return parts.join(',');
};

/**
 * 计算文件总大小
 * @param files 文件列表
 * @returns 总字节数
 */
export const getSelectedFileSize = (files: readonly FileInfo[]): number =>
  files.reduce((sum, file) => sum + Number(file.length ?? 0), 0);

/** 文件展示状态 */
export type DownloadFileState = 'skipped' | 'completed' | 'downloading';

/**
 * 解析文件展示状态
 * 未选中表示跳过，选中且下载完成表示已完成，其余为下载中
 * @param file 文件信息
 * @param selected 是否选中
 * @returns 文件展示状态
 */
export const resolveFileState = (
  file: FileInfo,
  selected: boolean,
): DownloadFileState => {
  if (!selected) {
    return 'skipped';
  }
  const length = Number(file.length ?? 0);
  const completed = Number(file.completedLength ?? 0);
  if (length <= 0) {
    return 'completed';
  }
  return completed >= length ? 'completed' : 'downloading';
};
