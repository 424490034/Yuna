/**
 * mediaReadCoreTypes — read 媒体目标的公共类型与错误构造
 * 覆盖 PDF 文本抽取与 zip/tar 归档成员读取两条链路；
 * 纯类型与纯函数，无 IO。
 */

/** 归档格式 */
export type ArchiveFormat = 'zip' | 'tar' | 'asar' | 'iso';

/** ISO 成员的物理区段 */
export interface ArchiveIsoExtent {
  /** 区段起始字节 */
  start: number;
  /** 区段字节数 */
  size: number;
  /** 交错文件单元大小（扇区数） */
  fileUnitSize: number;
  /** 交错间隔大小（扇区数） */
  interleaveGapSize: number;
}

/** 成员读取定位信息（归档格式内部使用） */
export interface ArchiveMemberLocator {
  /** zip 本地文件头偏移 */
  zipLocalHeaderOffset?: number;
  /** asar 打包成员数据绝对偏移 */
  asarOffset?: number;
  /** asar 解包成员文件路径 */
  asarUnpackedPath?: string;
  /** ISO 成员区段列表 */
  isoExtents?: readonly ArchiveIsoExtent[];
}

/** 归档成员元信息（路径统一为 POSIX 分隔符） */
export interface ArchiveMember {
  /** 成员路径 */
  name: string;
  /** 解压后字节数（来自索引声明） */
  size: number;
  /** 压缩后字节数 */
  compressedSize: number;
  /** 是否目录成员 */
  isDirectory: boolean;
  /** 最后修改时间（毫秒；缺失时省略） */
  mtimeMs?: number;
  /** 是否加密成员（加密成员不可读取） */
  encrypted?: boolean;
  /** 压缩方法编号（zip 使用；tar 缺省） */
  compressionMethod?: number;
  /** 成员读取定位信息 */
  locator?: ArchiveMemberLocator;
}

/** read 媒体目标的解析结果 */
export type MediaReadTarget =
  | { kind: 'pdf'; filePath: string }
  | { kind: 'pdf-page'; filePath: string; page: number }
  | { kind: 'archive-list'; filePath: string; format: ArchiveFormat }
  | { kind: 'archive-member'; filePath: string; format: ArchiveFormat; member: string }
  | { kind: 'office'; filePath: string; format: 'docx' | 'xlsx' | 'pptx' };

/** 媒体读取错误分类 */
export type MediaReadErrorKind =
  | 'parser_unavailable'
  | 'parse_failed'
  | 'no_text'
  | 'unsupported_format'
  | 'unsafe_member'
  | 'member_not_found'
  | 'member_too_large'
  | 'file_too_large'
  | 'archive_too_large'
  | 'too_many_members'
  | 'pdf_renderer_unavailable'
  | 'pdf_page_render_failed'
  | 'pdf_page_out_of_range'
  | 'pdf_page_too_large'
  | 'pdf_file_not_found'
  | 'pdf_file_too_large'
  | 'pdf_timeout'
  | 'pdf_page_not_found'
  | 'pdf_corrupt'
  | 'pdf_encrypted'
  | 'office_parse_failed'
  | 'office_dependency_missing'
  | 'office_file_too_large'
  | 'office_no_text'
  | 'read_failed';

/** 媒体读取失败结果 */
export interface MediaReadFailure {
  /** 固定失败标记 */
  ok: false;
  /** 错误分类 */
  errorKind: MediaReadErrorKind;
  /** 面向模型的错误说明 */
  message: string;
}

/** 构造失败结果 */
export function mediaReadFailure(
  errorKind: MediaReadErrorKind,
  message: string,
): MediaReadFailure {
  return { ok: false, errorKind, message };
}

/** 统一失败文本（模型可读） */
export function formatMediaReadFailure(failure: MediaReadFailure): string {
  return `error ${failure.errorKind}: ${failure.message}`;
}

/** 媒体读取成功结果 */
export interface MediaReadSuccess<T> {
  /** 固定成功标记 */
  ok: true;
  /** 成功载荷 */
  value: T;
}

/** 媒体读取结果二态 */
export type MediaReadResult<T> = MediaReadSuccess<T> | MediaReadFailure;
