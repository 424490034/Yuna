import * as z from 'zod';
import path from 'node:path';
import { isExistFolder, isStatFile } from '../../../node/utils';
import {
  jpegImageZip,
  pngImageZip,
} from '../../../nodeServer/utils/compress/image';
import { compressionRatio } from '../../../compressionRatio';
import type { AnyAgentTool } from '../_shared/toolTypes';

/** 图片压缩工具的参数定义 */
const imageCompressToolParameters = z.object({
  path: z.string().describe('要压缩的图片文件绝对路径（仅支持 png/jpg/jpeg）'),
  outputPath: z.string().describe('输出文件绝对路径。不传则默认与源文件同目录生成').optional(),
});

/** 图片压缩工具的参数类型 */
type ImageCompressToolParams = z.infer<typeof imageCompressToolParameters>;

/** 压缩结果数据结构 */
type CompressResult = {
  inputPath: string;
  outputPath: string;
  compressionRatio: string | null;
  sourceSize: number | null;
  newSize: number | null;
};

/**
 * 图片压缩工具
 * 压缩本地图片（仅支持 png/jpg/jpeg）。outputPath 不传则默认输出到源文件同目录
 */
export const imageCompressTool: AnyAgentTool<ImageCompressToolParams> = {
  name: 'imageCompressTool',
  description:
    '压缩本地图片（仅支持 png/jpg/jpeg）。outputPath 不传则默认输出到源文件同目录。',
  parameters: imageCompressToolParameters,
  execute: async (params: ImageCompressToolParams) => {
    const { path: inputPath, outputPath } = params;
    const isHave = (await isExistFolder(inputPath)) as boolean;
    if (!isHave) {
      return `文件不存在: ${inputPath}`;
    }
    if (!isStatFile(inputPath)) {
      return `仅支持传入文件路径: ${inputPath}`;
    }

    const fileName = path.basename(inputPath, path.extname(inputPath));
    const dirPath = path.dirname(inputPath);
    const inputExt = path.extname(inputPath).toLowerCase();

    // 处理 PNG 图片压缩
    if (inputExt === '.png') {
      const resolvedOutputPath =
        outputPath ?? path.join(dirPath, `compress_${fileName}.png`);
      if (outputPath) {
        const outExt = path.extname(outputPath).toLowerCase();
        if (outExt !== '.png') {
          return `PNG 压缩输出扩展名应为 .png，当前为 ${outExt || '(无扩展名)'}`;
        }
      }

      await pngImageZip(inputPath, resolvedOutputPath);
      const ratio = compressionRatio(inputPath, resolvedOutputPath);
      const result: CompressResult = {
        inputPath,
        outputPath: resolvedOutputPath,
        compressionRatio: ratio?.compressionRatio ?? null,
        sourceSize: ratio?.sourceSize ?? null,
        newSize: ratio?.newSize ?? null,
      };
      return JSON.stringify(result, null, 2);
    }

    // 处理 JPG/JPEG 图片压缩
    if (inputExt === '.jpg' || inputExt === '.jpeg') {
      const resolvedOutputPath =
        outputPath ?? path.join(dirPath, `compress_${fileName}.jpeg`);
      if (outputPath) {
        const outExt = path.extname(outputPath).toLowerCase();
        if (outExt !== '.jpg' && outExt !== '.jpeg') {
          return `JPG/JPEG 压缩输出扩展名应为 .jpg 或 .jpeg，当前为 ${outExt || '(无扩展名)'}`;
        }
      }

      await jpegImageZip(inputPath, resolvedOutputPath);
      const ratio = compressionRatio(inputPath, resolvedOutputPath);
      const result: CompressResult = {
        inputPath,
        outputPath: resolvedOutputPath,
        compressionRatio: ratio?.compressionRatio ?? null,
        sourceSize: ratio?.sourceSize ?? null,
        newSize: ratio?.newSize ?? null,
      };
      return JSON.stringify(result, null, 2);
    }

    return '目前仅支持 png/jpg/jpeg 图片压缩。';
  },
};
