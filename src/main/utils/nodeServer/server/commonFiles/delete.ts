import fs from 'fs';
import { LogicFuncProps } from '../../router';
import { CommonFileActionResponse, CommonFileDeleteRequest } from './types';
import {
  assertWithinCommonRoot,
  isCommonRootPath,
} from './utils';

// info 文件删除接口参数
export type CommonFileDeleteProps = LogicFuncProps<
  CommonFileActionResponse,
  CommonFileDeleteRequest
>;

// info 删除文件或文件夹
export default async (props: CommonFileDeleteProps) => {
  const {
    requestBody: {
      body: { path },
    },
  } = props;

  if (!path) throw '删除路径未传入';

  // info 安全校验：路径必须位于常用目录根之下，防止越权删除任意路径
  // info assertWithinCommonRoot 内部已通过 path.resolve 处理符号链接逃逸
  const safePath = assertWithinCommonRoot(path);

  // info 禁止删除根目录本身（仅允许删除根目录下的子项）
  if (isCommonRootPath(safePath)) {
    throw '不允许删除根目录';
  }

  if (!fs.existsSync(safePath)) throw '删除路径不存在';

  fs.rmSync(safePath, { recursive: true, force: true });

  return {
    success: true,
  };
};
