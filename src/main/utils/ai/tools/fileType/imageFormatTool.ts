import * as z from 'zod';
import path from 'node:path';
import { isExistFolder, isStatFile } from '../../../node/utils';
import {
  gifFormat,
  imageFormat as sharpImageFormat,
} from '../../../nodeServer/utils/format/imageFormat';
import type { AnyAgentTool } from '../_shared/toolTypes';

/** 图片格式转换操作类型 */
const imageFormatActionValues = [
  'format_image_to_png',
  'format_image_to_jpeg',
  'format_image_to_webp',
  'format_image_to_gif',
] as const;

type ImageFormatAction = (typeof imageFormatActionValues)[number];

/** 图片格式转换工具的参数定义 */
const imageFormatToolParameters = z.object({
  path: z.string().describe('要转换的图片文件绝对路径'),
  action: z
    .enum(imageFormatActionValues)
    .describe('转换类型'),
  outputPath: z
    .string()
    .describe('输出文件绝对路径。不传则默认与源文件同目录生成')
    .optional(),
});

/** 图片格式转换工具的参数类型 */
type ImageFormatToolParams = z.infer<typeof imageFormatToolParameters>;

/**
 * 根据转换操作获取预期的文件扩展名
 * @param action - 转换操作类型
 * @returns 对应的文件扩展名
 */
function expectedExtByAction(
  action: ImageFormatAction,
): '.png' | '.jpeg' | '.webp' | '.gif' {
  switch (action) {
    case 'format_image_to_png':
      return '.png';
    case 'format_image_to_jpeg':
      return '.jpeg';
    case 'format_image_to_webp':
      return '.webp';
    case 'format_image_to_gif':
      return '.gif';
  }
}

/**
 * 图片格式转换工具
 * 将本地图片转换为 png/jpeg/webp/gif。outputPath 不传则默认输出到源文件同目录
 */
export const imageFormatTool: AnyAgentTool<ImageFormatToolParams> = {
  name: 'imageFormatTool',
  description:
    '将本地图片转换为 png/jpeg/webp/gif。outputPath 不传则默认输出到源文件同目录。',
  parameters: imageFormatToolParameters,
  execute: async (params: ImageFormatToolParams) => {
    const { path: inputPath, action, outputPath } = params;
    const isHave = (await isExistFolder(inputPath)) as boolean;
    if (!isHave) {
      return `文件不存在: ${inputPath}`;
    }
    if (!isStatFile(inputPath)) {
      return `仅支持传入文件路径: ${inputPath}`;
    }

    const fileName = path.basename(inputPath, path.extname(inputPath));
    const dirPath = path.dirname(inputPath);

    const expectedExt = expectedExtByAction(action);
    if (outputPath) {
      const outExt = path.extname(outputPath).toLowerCase();
      if (outExt !== expectedExt) {
        return `outputPath 扩展名应为 ${expectedExt}，当前为 ${outExt || '(无扩展名)'}`;
      }
    }

    const resolvedOutputPath =
      outputPath ?? path.join(dirPath, `${fileName}${expectedExt}`);

    if (action === 'format_image_to_gif') {
      await gifFormat(inputPath, resolvedOutputPath);
    } else {
      await sharpImageFormat(inputPath, resolvedOutputPath);
    }

    return JSON.stringify(
      { inputPath, outputPath: resolvedOutputPath },
      null,
      2,
    );
  },
};
