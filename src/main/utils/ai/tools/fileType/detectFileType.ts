import * as z from 'zod';
import { systemFileTypeFormat } from '../../../fileType';
import { isExistFolder } from '../../../node/utils';
import { SystemFileKeys } from '../../../../consts/fileType/type';
import type { SystemFile } from '../../../../consts/fileType';
import type { AnyAgentTool } from '../_shared/toolTypes';

/** 检测文件类型工具的参数定义 */
const detectFileTypeParameters = z.object({
  path: z.string().describe('要识别的文件/文件夹绝对路径'),
});

/** 检测文件类型工具的参数类型 */
type DetectFileTypeParams = z.infer<typeof detectFileTypeParameters>;

/**
 * 检测文件类型工具
 * 识别本地路径的类型（文件夹/项目文件夹/图片/视频/音频/普通文件/未知），并返回统一结构
 */
export const detectFileType: AnyAgentTool<DetectFileTypeParams> = {
  name: 'detectFileType',
  description:
    '识别本地路径的类型（文件夹/项目文件夹/图片/视频/音频/普通文件/未知），并返回统一结构。',
  parameters: detectFileTypeParameters,
  execute: async (params: DetectFileTypeParams) => {
    const { path } = params;
    const isHave = (await isExistFolder(path)) as boolean;
    if (!isHave) {
      const result: SystemFile = { type: SystemFileKeys.None, path, isHave };
      return result;
    }
    return systemFileTypeFormat(path);
  },
};
