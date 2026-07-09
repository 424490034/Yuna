import fs from 'fs';
import path from 'path';
import { clipboard } from 'electron';
import { getClipboardFiles, getClipboardImage } from '../../../native/clipboard';
import { LogicFuncProps } from '../../router';
import {
  CommonFilesPasteClipboardRequest,
  CommonFilesPasteClipboardResponse,
} from './types';
import {
  assertCommonFilesDirectory,
  copyCommonFileSourcesToTargetDirectory,
  getAvailableTargetPath,
  getCommonRootPath,
  normalizeLocalPath,
} from './utils';

// info 剪贴板粘贴接口参数
export type CommonFilesPasteClipboardProps = LogicFuncProps<
  CommonFilesPasteClipboardResponse,
  CommonFilesPasteClipboardRequest
>;

// info 剪贴板截图文件名前缀
const ClipboardImageFilePrefix = '剪贴板截图';

// info 格式化剪贴板截图文件时间
const formatClipboardImageTime = (date: Date): string => {
  const pad = (value: number) => value.toString().padStart(2, '0');

  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}-${pad(date.getMinutes())}-${pad(date.getSeconds())}`;
};

// info 判断子路径是否在根目录内
const isPathInsideRoot = (targetPath: string, rootPath: string): boolean => {
  const relativePath = path.relative(rootPath, targetPath);

  return relativePath === '' || (!relativePath.startsWith('..') && !path.isAbsolute(relativePath));
};

// info 获取剪贴板图片数据
const getClipboardImageBuffer = (): Buffer | null => {
  const nativeImageBuffer = getClipboardImage();

  if (nativeImageBuffer?.length) return nativeImageBuffer;

  if (!clipboard.availableFormats().some((format) => format.startsWith('image/'))) return null;

  const image = clipboard.readImage();

  if (image.isEmpty()) return null;

  return image.toPNG();
};

// info 写入剪贴板图片到目标目录
const writeClipboardImageToTarget = (targetPath: string): string | null => {
  const imageBuffer = getClipboardImageBuffer();

  if (!imageBuffer?.length) return null;

  const fileName = `${ClipboardImageFilePrefix} ${formatClipboardImageTime(new Date())}.png`;
  const targetFilePath = getAvailableTargetPath(path.join(targetPath, fileName));

  fs.writeFileSync(targetFilePath, imageBuffer);

  return targetFilePath;
};

// info 粘贴剪贴板内容到当前目录
export default async (props: CommonFilesPasteClipboardProps) => {
  const {
    requestBody: {
      body: { rootType, targetPath },
    },
  } = props;

  if (!rootType) throw '常用目录类型未传入';
  if (!targetPath) throw '目标目录未传入';

  const normalizedTargetPath = assertCommonFilesDirectory(targetPath);
  const normalizedRootPath = normalizeLocalPath(getCommonRootPath(rootType));

  if (!isPathInsideRoot(normalizedTargetPath, normalizedRootPath)) throw '目标目录不在常用目录内';

  const clipboardFiles = getClipboardFiles().filter((filePath) => fs.existsSync(normalizeLocalPath(filePath)));

  if (clipboardFiles.length) {
    const targetPaths = copyCommonFileSourcesToTargetDirectory({
      sourcePaths: clipboardFiles,
      targetPath: normalizedTargetPath,
    });

    return {
      success: true,
      pastedCount: targetPaths.length,
      pastedKind: 'files',
      targetPaths,
    };
  }

  const imageTargetPath = writeClipboardImageToTarget(normalizedTargetPath);

  if (imageTargetPath) {
    return {
      success: true,
      pastedCount: 1,
      pastedKind: 'image',
      targetPaths: [imageTargetPath],
    };
  }

  return {
    success: true,
    pastedCount: 0,
    pastedKind: 'empty',
    targetPaths: [],
  };
};
