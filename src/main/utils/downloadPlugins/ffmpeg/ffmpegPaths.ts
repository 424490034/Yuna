import fsp from 'node:fs/promises';
import path from 'node:path';
import { validateStoragePath, resolveStoragePath } from '../fsStorage/pathSandbox';
import { FfmpegError } from './ffmpegTypes';

/** 输入路径长度上限 */
const MAX_INPUT_LENGTH = 4096;

/** 禁止输入的间接媒体扩展名 */
const BLOCKED_INPUT_EXTENSIONS: ReadonlySet<string> = new Set([
  '.m3u',
  '.m3u8',
  '.pls',
  '.xspf',
  '.dpl',
  '.cue',
  '.txt',
  '.list',
  '.jpg',
  '.jpeg',
  '.png',
  '.gif',
  '.webp',
  '.bmp',
  '.tif',
  '.tiff',
  '.avif',
]);

/** 禁止使用的远程协议 */
const BLOCKED_PROTOCOL_PATTERN =
  /^(https?|ftps?|rtmp|rtsp|file|concat|subfile|data|pipe|tcp|udp):/i;

/** 输出文件类型 */
export type FfmpegOutputKind = 'video' | 'audio' | 'merge' | 'thumbnail';

/** 输出扩展名白名单 */
const OUTPUT_EXTENSIONS: Record<FfmpegOutputKind, ReadonlySet<string>> = {
  video: new Set(['.mp4', '.mkv', '.webm', '.mov', '.avi', '.mpeg', '.ts']),
  merge: new Set(['.mp4', '.mkv', '.webm', '.mov', '.avi', '.mpeg', '.ts']),
  audio: new Set(['.mp3', '.aac', '.flac', '.wav', '.m4a', '.ogg']),
  thumbnail: new Set(['.jpg', '.jpeg', '.png', '.webp']),
};

/** 判断目标是否位于根目录内 */
export const isPathInside = (root: string, target: string): boolean => {
  const compare = (value: string): string =>
    process.platform === 'win32' || process.platform === 'darwin'
      ? value.toLowerCase()
      : value;
  const base = compare(path.resolve(root));
  const resolved = compare(path.resolve(target));
  return resolved === base || resolved.startsWith(`${base}${path.sep}`);
};

/**
 * 校验输入路径形态，拒绝远程地址、播放列表与图片序列
 * @param input 输入路径
 */
export const assertSupportedInputPath = (input: string): void => {
  if (typeof input !== 'string' || input.length === 0) {
    throw new FfmpegError('plugin.ffmpeg.invalid_argument', '输入路径不能为空');
  }
  if (input.length > MAX_INPUT_LENGTH || input.includes('\0')) {
    throw new FfmpegError('plugin.ffmpeg.invalid_argument', '输入路径不合法');
  }
  if (input === '-' || BLOCKED_PROTOCOL_PATTERN.test(input)) {
    throw new FfmpegError(
      'plugin.ffmpeg.input_unsupported',
      '输入仅支持本地独立媒体文件',
    );
  }
  if (/(^|[\\/])(movie|amovie|concat|subfile)=/i.test(input)) {
    throw new FfmpegError(
      'plugin.ffmpeg.input_unsupported',
      '输入包含不允许的协议引用',
    );
  }
  if (input.includes('%')) {
    throw new FfmpegError(
      'plugin.ffmpeg.input_unsupported',
      '输入不允许使用图片序列模板',
    );
  }
  const extension = path.extname(input).toLowerCase();
  if (BLOCKED_INPUT_EXTENSIONS.has(extension)) {
    throw new FfmpegError(
      'plugin.ffmpeg.input_unsupported',
      '输入类型不受支持',
    );
  }
};

/**
 * 解析钩子内任务文件输入
 * @param input 输入路径
 * @param allowedRoots 允许访问的任务路径
 * @returns 真实文件路径
 */
export const resolveTaskInputPath = async (
  input: string,
  allowedRoots: ReadonlyArray<string>,
): Promise<string> => {
  assertSupportedInputPath(input);
  if (!path.isAbsolute(input)) {
    throw new FfmpegError(
      'plugin.ffmpeg.input_outside_scope',
      '钩子内输入必须为当前任务文件绝对路径',
    );
  }
  const roots = allowedRoots.filter((root) => root.length > 0);
  if (!roots.some((root) => isPathInside(root, input))) {
    throw new FfmpegError(
      'plugin.ffmpeg.input_outside_scope',
      '输入超出当前任务文件范围',
    );
  }
  let realInput: string;
  try {
    realInput = await fsp.realpath(input);
  } catch {
    throw new FfmpegError('plugin.ffmpeg.input_not_found', '输入文件不存在');
  }
  const realRoots = await Promise.all(
    roots.map((root) => fsp.realpath(root).catch(() => '')),
  );
  if (!realRoots.some((root) => root && isPathInside(root, realInput))) {
    throw new FfmpegError(
      'plugin.ffmpeg.input_outside_scope',
      '输入解析后超出当前任务文件范围',
    );
  }
  const stat = await fsp.lstat(realInput).catch(() => null);
  if (!stat || !stat.isFile()) {
    throw new FfmpegError('plugin.ffmpeg.input_not_found', '输入文件不存在');
  }
  return realInput;
};

/**
 * 解析命令内插件存储输入
 * @param storageRoot 插件文件存储根目录
 * @param input 存储相对路径
 * @returns 真实文件路径
 */
export const resolveStorageInputPath = async (
  storageRoot: string,
  input: string,
): Promise<string> => {
  assertSupportedInputPath(input);
  if (
    path.isAbsolute(input) ||
    input.startsWith('/') ||
    input.startsWith('\\') ||
    /^[a-zA-Z]:/.test(input) ||
    input.includes('\\') ||
    input.split('/').includes('..')
  ) {
    throw new FfmpegError(
      'plugin.ffmpeg.input_outside_scope',
      '输入必须是插件存储相对路径',
    );
  }
  let target: string;
  try {
    target = await resolveStoragePath(storageRoot, input);
  } catch (error) {
    const code =
      typeof error === 'object' && error !== null && 'code' in error
        ? String((error as { code: unknown }).code)
        : '';
    if (
      code === 'fs.storage.path_outside_root' ||
      code === 'fs.storage.symlink'
    ) {
      throw new FfmpegError(
        'plugin.ffmpeg.input_outside_scope',
        '输入超出插件存储范围',
      );
    }
    if (code === 'fs.storage.not_found') {
      throw new FfmpegError('plugin.ffmpeg.input_not_found', '输入文件不存在');
    }
    throw new FfmpegError(
      'plugin.ffmpeg.invalid_argument',
      error instanceof Error ? error.message : '输入路径不合法',
    );
  }
  const stat = await fsp.lstat(target).catch(() => null);
  if (!stat || !stat.isFile()) {
    throw new FfmpegError('plugin.ffmpeg.input_not_found', '输入文件不存在');
  }
  return target;
};

/**
 * 校验输出存储相对路径
 * @param output 输出路径
 * @param kind 输出类型
 * @returns 归一化输出路径
 */
export const validateOutputPath = (
  output: string,
  kind: FfmpegOutputKind,
): string => {
  let segments: string[];
  try {
    segments = validateStoragePath(output);
  } catch {
    throw new FfmpegError(
      'plugin.ffmpeg.output_invalid',
      '输出必须为插件存储相对路径',
    );
  }
  if (segments[0] !== 'ffmpeg-tmp' || segments.length < 2) {
    throw new FfmpegError(
      'plugin.ffmpeg.output_invalid',
      '输出必须写入插件存储临时目录',
    );
  }
  const normalized = segments.join('/');
  const extension = path.posix.extname(normalized).toLowerCase();
  if (!OUTPUT_EXTENSIONS[kind].has(extension)) {
    throw new FfmpegError(
      'plugin.ffmpeg.output_invalid',
      '输出文件类型不受支持',
    );
  }
  return normalized;
};
