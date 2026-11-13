import type { TorrentMetadata } from '../../../../../../main/utils/aria2/utils/torrent';

/** 新建任务表单值 */
export interface AddTaskFormValues {
  /** 链接输入 */
  urls?: string;
  /** 保存目录 */
  dir?: string;
  /** 输出文件名 */
  filename?: string;
  /** 连接数 */
  split?: number;
  /** User-Agent */
  userAgent?: string;
  /** Referer */
  referer?: string;
  /** 代理 */
  allProxy?: string;
  /** Cookie */
  cookie?: string;
  /** Authorization */
  authorization?: string;
  /** 自定义请求头 */
  headers?: string;
  /** 附加链接 */
  extraUris?: string;
  /** 磁力链接 */
  magnet?: string;
  /** 下载限速 */
  maxDownloadLimit?: number;
  /** 上传限速 */
  maxUploadLimit?: number;
  /** 分享率 */
  seedRatio?: number;
}

/** 新建任务预填数据 */
export interface TaskPrefillInput {
  /** 下载地址 */
  url: string;
  /** 保存目录 */
  dir?: string;
  /** 输出文件名 */
  filename?: string;
  /** 连接数 */
  split?: number;
  /** User-Agent */
  userAgent?: string;
  /** Referer */
  referer?: string;
  /** 代理 */
  allProxy?: string;
  /** Cookie */
  cookie?: string;
  /** Authorization */
  authorization?: string;
  /** 其他请求头 */
  headers?: string;
}

/** 种子条目 */
export interface TorrentEntry {
  /** 唯一标识 */
  key: string;
  /** 文件名 */
  name: string;
  /** Base64 数据 */
  base64: string;
  /** 种子元数据 */
  metadata: TorrentMetadata | null;
  /** 选中文件索引 */
  selected: number[];
}
