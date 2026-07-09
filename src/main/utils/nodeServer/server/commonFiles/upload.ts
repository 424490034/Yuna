import fs from 'fs';
import path from 'path';
import { LogicFuncProps } from '../../router';
import { CommonFileUploadResponse } from './types';
import { assertWithinCommonRoot } from './utils';

// info 文件上传接口参数
export type CommonFileUploadProps = LogicFuncProps<
  CommonFileUploadResponse,
  unknown
>;

// info multer 解析后的文件结构（内存存储模式）
type MulterMemoryFile = {
  fieldname: string;
  originalname: string;
  encoding: string;
  mimetype: string;
  buffer: Buffer;
  size: number;
};

// info 文件名安全字符正则（允许中文、字母、数字、常用符号）
// info 拆分为两部分：禁止特殊字符 + 禁止控制字符（避免 no-control-regex lint 误报）
const SAFE_FILENAME_REGEX = /^[^<>:"/\\|?*]+$/;
const hasControlChar = (s: string) => [...s].some(c => c < ' ');

// info 单文件最大大小（200MB，防止资源耗尽）
const MAX_UPLOAD_FILE_SIZE = 200 * 1024 * 1024;

// info 文件上传（通过 multer 解析 multipart/form-data）
export default async (props: CommonFileUploadProps) => {
  const {
    requestBody: { body, files },
  } = props;

  // info 目标目录路径
  const targetPath = (body as { targetPath?: string } | undefined)?.targetPath;
  if (!targetPath) throw '目标目录未传入';

  // info 安全校验：目标目录必须位于常用目录根之下
  const safeTargetPath = assertWithinCommonRoot(targetPath);

  if (!fs.existsSync(safeTargetPath)) throw '目标目录不存在';
  if (!fs.statSync(safeTargetPath).isDirectory()) throw '目标路径不是文件夹';

  // info 获取上传的文件列表（multer 的 array 模式）
  const uploadedFiles = (files as MulterMemoryFile[] | undefined) ?? [];

  if (uploadedFiles.length === 0) throw '未接收到上传文件';

  const savedPaths: string[] = [];
  const skippedFiles: string[] = [];

  for (const file of uploadedFiles) {
    // info 校验文件名安全性
    const safeName = path.basename(file.originalname);

    if (!SAFE_FILENAME_REGEX.test(safeName) || hasControlChar(safeName)) {
      skippedFiles.push(file.originalname);
      continue;
    }

    // info 校验文件大小
    if (file.size > MAX_UPLOAD_FILE_SIZE) {
      skippedFiles.push(file.originalname);
      continue;
    }

    // info 拒绝特殊系统文件名
    const lowerName = safeName.toLowerCase();
    if (
      lowerName === '.ds_store' ||
      lowerName === 'thumbs.db' ||
      lowerName.startsWith('~$')
    ) {
      skippedFiles.push(file.originalname);
      continue;
    }

    // info 构造目标文件路径（path.join + path.resolve 防止逃逸）
    const targetFilePath = path.resolve(path.join(safeTargetPath, safeName));

    // info 二次校验：文件路径必须仍然位于目标目录之下
    if (!targetFilePath.startsWith(safeTargetPath + path.sep)) {
      skippedFiles.push(file.originalname);
      continue;
    }

    // info 写入文件（multer 内存模式，直接从 buffer 写入）
    fs.writeFileSync(targetFilePath, file.buffer);
    savedPaths.push(targetFilePath);
  }

  return {
    success: true,
    savedPaths,
    skippedFiles,
  };
};
