import fs from 'fs';
import path from 'path';
import { LogicFuncProps } from '../../router';
import { CommonFilesListRequest, CommonFilesListResponse } from './types';
import {
  assertWithinCommonRoot,
  createCommonFileItem,
  isCommonRootPath,
  shouldShowCommonFileItem,
} from './utils';

// info 文件列表接口参数
export type CommonFilesListProps = LogicFuncProps<
  CommonFilesListResponse,
  CommonFilesListRequest
>;

// info 获取常用文件目录内容
export default async (props: CommonFilesListProps) => {
  const {
    requestBody: {
      body: { path: currentPath },
    },
  } = props;

  if (!currentPath) throw '目录路径未传入';

  // info 安全校验：路径必须位于常用目录根之下，防止越权枚举系统目录
  const safePath = assertWithinCommonRoot(currentPath);

  if (!fs.existsSync(safePath)) throw '目录路径不存在';
  if (!fs.statSync(safePath).isDirectory()) throw '路径不是文件夹';

  const items = fs
    .readdirSync(safePath, { withFileTypes: true })
    .filter((dirent) => shouldShowCommonFileItem(dirent.name))
    .map((dirent) => createCommonFileItem({
      dirent,
      filePath: path.join(safePath, dirent.name),
    }))
    .sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === 'folder' ? -1 : 1;
      return a.name.localeCompare(b.name, 'zh-Hans-CN');
    });

  // info 计算 parentPath：若当前已位于根目录则禁止上溯，避免通过 parentPath 链枚举整盘
  const parentPath = isCommonRootPath(safePath)
    ? safePath
    : path.dirname(safePath);

  return {
    currentPath: safePath,
    parentPath,
    items,
  };
};
