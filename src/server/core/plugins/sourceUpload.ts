import { randomUUID } from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import {
  YUNA_PLUGIN_PACKAGE_EXTENSION,
  ZIP_PLUGIN_PACKAGE_EXTENSION,
} from '../../../main/utils/downloadPlugins/external/packageFormat';
import { PluginError } from './errors';
import { MAX_PLUGIN_SOURCE_BYTES } from './sourceUrlGuard';

/** 上传插件包大小上限 */
export const MAX_PLUGIN_UPLOAD_BYTES = MAX_PLUGIN_SOURCE_BYTES;

/** 上传内容类型 */
export const PLUGIN_UPLOAD_CONTENT_TYPES = [
  'application/zip',
  'application/x-zip-compressed',
  'application/octet-stream',
  'application/x-yunaext',
];

/** 上传文件名最大长度 */
const MAX_UPLOAD_NAME_LENGTH = 128;

/** 校验后的上传文件名 */
export interface ValidatedUploadName {
  /** 基础文件名 */
  fileName: string;
  /** 包扩展名 */
  extension: typeof ZIP_PLUGIN_PACKAGE_EXTENSION | typeof YUNA_PLUGIN_PACKAGE_EXTENSION;
}

/**
 * 校验上传包文件名
 * 仅允许 zip/yunaext 基础文件名，禁止路径分隔符与超长名称。
 * @param raw 原始文件名
 * @returns 校验结果
 */
export const validatePluginUploadName = (
  raw: unknown,
): ValidatedUploadName => {
  if (typeof raw !== 'string' || !raw.trim()) {
    throw new PluginError(
      'PLUGIN_UPLOAD_INVALID_NAME',
      400,
      'upload 必须提供 filename',
    );
  }
  const fileName = raw.trim();
  if (
    fileName.length > MAX_UPLOAD_NAME_LENGTH ||
    fileName.includes('/') ||
    fileName.includes('\\') ||
    fileName.includes('\0') ||
    fileName === '.' ||
    fileName === '..'
  ) {
    throw new PluginError(
      'PLUGIN_UPLOAD_INVALID_NAME',
      400,
      '上传文件名不合法',
    );
  }
  const extension = path.extname(fileName).toLowerCase();
  if (
    extension !== ZIP_PLUGIN_PACKAGE_EXTENSION &&
    extension !== YUNA_PLUGIN_PACKAGE_EXTENSION
  ) {
    throw new PluginError(
      'PLUGIN_UPLOAD_INVALID_NAME',
      400,
      '上传包仅支持 .zip 或 .yunaext',
    );
  }
  return {
    fileName,
    extension:
      extension === YUNA_PLUGIN_PACKAGE_EXTENSION
        ? YUNA_PLUGIN_PACKAGE_EXTENSION
        : ZIP_PLUGIN_PACKAGE_EXTENSION,
  };
};

/**
 * 将上传内容写入临时文件
 * @param content 上传内容
 * @param name 校验后的文件名
 * @param directory 临时目录
 * @param maxBytes 大小上限
 * @returns 临时文件路径
 */
export const writeUploadedPluginPackage = async (
  content: Buffer,
  name: ValidatedUploadName,
  directory: string,
  maxBytes = MAX_PLUGIN_UPLOAD_BYTES,
): Promise<string> => {
  if (content.length === 0) {
    throw new PluginError('PLUGIN_UPLOAD_EMPTY', 400, '上传插件包为空');
  }
  if (content.length > maxBytes) {
    throw new PluginError(
      'PLUGIN_UPLOAD_TOO_LARGE',
      413,
      `上传插件包超过大小上限 ${maxBytes} 字节`,
    );
  }
  await fsp.mkdir(directory, { recursive: true });
  const filePath = path.join(
    directory,
    `upload-${randomUUID()}${name.extension}`,
  );
  try {
    await fsp.writeFile(filePath, content);
    return filePath;
  } catch (error) {
    await fsp.rm(filePath, { force: true }).catch(() => undefined);
    throw new PluginError(
      'PLUGIN_EXECUTION_FAILED',
      500,
      `上传插件包写入失败：${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
};
