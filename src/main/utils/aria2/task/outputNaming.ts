import path from 'node:path';
import type { TorrentFileEntry } from '../utils/torrent';

/** 自动改名最大尝试次数（超出后回退时间戳） */
const MAX_NUMBERED_SUFFIX = 1000;

/** 命名对象类型：文件按扩展名前插序号，目录追加末尾序号 */
export type OutputNameKind = 'file' | 'folder';

/**
 * 拆分文件名中的基础名与扩展名
 * @param name 原始名称
 * @returns 基础名与扩展名
 */
export const splitOutputName = (name: string): { base: string; extension: string } => {
  const extension = path.extname(name);
  return extension
    ? { base: name.slice(0, name.length - extension.length), extension }
    : { base: name, extension: '' };
};

/**
 * 按 Chrome 风格生成带序号名称
 * @param name 原始名称
 * @param index 序号（从 1 开始）
 * @param kind 文件或目录
 * @returns 带序号名称
 */
export const formatNumberedName = (
  name: string,
  index: number,
  kind: OutputNameKind,
): string => {
  if (kind === 'folder') {
    return `${name} (${index})`;
  }
  const { base, extension } = splitOutputName(name);
  return `${base} (${index})${extension}`;
};

/** 名称是否已存在判定 */
export type OutputNameExists = (candidate: string) => Promise<boolean>;

/**
 * 选择可用的输出名称：原名可用则原样返回，否则依次尝试 `(1)`、`(2)`…
 * @param name 期望名称
 * @param exists 名称占用判定
 * @param kind 文件或目录
 * @returns 可用名称
 */
export const pickAvailableOutputName = async (
  name: string,
  exists: OutputNameExists,
  kind: OutputNameKind = 'file',
): Promise<string> => {
  if (!(await exists(name))) {
    return name;
  }
  for (let index = 1; index <= MAX_NUMBERED_SUFFIX; index += 1) {
    const candidate = formatNumberedName(name, index, kind);
    if (!(await exists(candidate))) {
      return candidate;
    }
  }
  return formatNumberedName(name, Date.now(), kind);
};

/**
 * 构建种子任务的 index-out 列表（重命名种子根目录/文件名）
 * 单文件：`1=文件名`；多文件：`<index>=<唯一根目录>/<相对路径>`
 * @param uniqueRoot 唯一根名称
 * @param files 种子文件列表
 * @param multiFile 是否多文件任务
 * @returns index-out 条目列表
 */
export const buildBtIndexOut = (
  uniqueRoot: string,
  files: readonly TorrentFileEntry[],
  multiFile: boolean,
  originalRoot?: string,
): string[] => {
  if (!multiFile) {
    return files.map((file) => `${file.index}=${uniqueRoot}`);
  }
  /** 归一化根前缀（仅用于剥离种子内已包含根目录的冗余路径） */
  const rootPrefix = (originalRoot ?? '')
    .replace(/\\/g, '/')
    .replace(/^\/+|\/+$/g, '');
  return files.map((file) => {
    let relative = file.path.replace(/\\/g, '/');
    // info 部分种子文件路径重复携带根目录，剥离后再拼唯一根名，避免双重根
    if (rootPrefix && relative.startsWith(`${rootPrefix}/`)) {
      relative = relative.slice(rootPrefix.length + 1);
    }
    return `${file.index}=${uniqueRoot}/${relative}`;
  });
};
