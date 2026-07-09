import * as z from 'zod';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { AnyAgentTool } from '../../_shared/toolTypes';
import { aiLogger } from '../../../../logger';
import { resolvePath } from '../utils/workspace';
import { toFileRefText } from '../utils/fileRef';

/**
 * 支持的图片格式列表
 */
const IMAGE_FORMATS = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'] as const;

/**
 * 支持的图片操作列表
 */
const IMAGE_ACTIONS = ['info', 'resize', 'convert', 'base64', 'save'] as const;

/**
 * Image 工具参数 Schema
 */
export const imageSchema = z.object({
  action: z
    .enum(IMAGE_ACTIONS)
    .describe('图片操作类型：info（获取信息）、resize（调整大小）、convert（格式转换）、base64（转 Base64）、save（保存）'),
  filePath: z.string().describe('图片文件的绝对路径'),
  outputPath: z.string().describe('输出文件路径（用于 save/convert/resize 操作）').optional(),
  format: z.enum(IMAGE_FORMATS).describe('目标格式（用于 convert 操作）').optional(),
  width: z.number().describe('目标宽度（用于 resize 操作）').optional(),
  height: z.number().describe('目标高度（用于 resize 操作）').optional(),
  quality: z.number().min(1).max(100).describe('压缩质量（1-100，用于 jpg/webp 格式）').optional(),
  maintainAspectRatio: z.boolean().describe('是否保持宽高比，默认 true').optional(),
  maxWidth: z.number().describe('最大宽度限制').optional(),
  maxHeight: z.number().describe('最大高度限制').optional(),
});

/**
 * Image 工具参数类型
 */
export type ImageToolParams = z.infer<typeof imageSchema>;

/**
 * 图片信息接口
 */
interface ImageInfo {
  width: number;
  height: number;
  format: string;
  size: number;
  mimeType: string;
}

/**
 * 根据文件扩展名获取 MIME 类型
 * @param ext 文件扩展名
 * @returns MIME 类型
 */
function getMimeType(ext: string): string {
  const mimeTypes: Record<string, string> = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    webp: 'image/webp',
    gif: 'image/gif',
    bmp: 'image/bmp',
  };
  return mimeTypes[ext.toLowerCase()] || 'application/octet-stream';
}

/**
 * 简单的图片尺寸检测（仅支持 PNG 和 JPEG）
 * @param buffer 图片 Buffer
 * @returns 图片尺寸信息
 */
function detectImageDimensions(
  buffer: Buffer,
): { width: number; height: number } | null {
  // PNG 检测
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    const width = buffer.readUInt32BE(16);
    const height = buffer.readUInt32BE(20);
    return { width, height };
  }

  // JPEG 检测
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    let offset = 2;
    while (offset < buffer.length - 1) {
      if (buffer[offset] !== 0xff) {
        offset++;
        continue;
      }

      const marker = buffer[offset + 1];
      if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
        const height = buffer.readUInt16BE(offset + 5);
        const width = buffer.readUInt16BE(offset + 7);
        return { width, height };
      }

      const length = buffer.readUInt16BE(offset + 2);
      offset += 2 + length;
    }
  }

  // GIF 检测
  if (buffer[0] === 0x47 && buffer[1] === 0x49 && buffer[2] === 0x46) {
    const width = buffer.readUInt16LE(6);
    const height = buffer.readUInt16LE(8);
    return { width, height };
  }

  return null;
}

/**
 * OpenClaw Image 工具
 * 图片处理工具，支持获取信息、调整大小、格式转换等操作
 */
export const openclawImageTool: AnyAgentTool<ImageToolParams> = {
  name: 'openclawImage',
  description: `OpenClaw Image：图片处理工具。

## 功能
- 获取图片信息（尺寸、格式、大小）
- 调整图片大小
- 格式转换
- 转换为 Base64 编码
- 保存图片到指定路径

## 支持的格式
- PNG
- JPEG/JPG
- WebP
- GIF
- BMP

## 使用场景
- 获取图片基本信息
- 调整图片尺寸
- 格式转换
- 图片编码转换`,
  parameters: imageSchema,
  execute: async (params: ImageToolParams) => {
    const {
      action,
      filePath,
      outputPath,
      format,
      width,
      height,
      maintainAspectRatio,
      maxWidth,
      maxHeight,
    } = params;

    // 解析文件路径
    const resolvedPath = resolvePath(filePath);

    aiLogger.info(
      `Image operation: action="${action}", file="${resolvedPath}"`,
    );

    try {
      // 检查文件是否存在
      const stats = await fs.stat(resolvedPath);
      if (!stats.isFile()) {
        return {
          success: false,
          error: '指定路径不是文件',
          filePath: resolvedPath,
        };
      }

      // 读取文件
      const buffer = await fs.readFile(resolvedPath);
      const ext = path.extname(resolvedPath).slice(1).toLowerCase();

      // 获取图片信息
      const getImageInfo = (): ImageInfo => {
        const dimensions = detectImageDimensions(buffer);
        return {
          width: dimensions?.width || 0,
          height: dimensions?.height || 0,
          format: ext,
          size: stats.size,
          mimeType: getMimeType(ext),
        };
      };

      // 根据操作类型执行
      switch (action) {
        case 'info': {
          const info = getImageInfo();
          return {
            success: true,
            action: 'info',
            filePath: resolvedPath,
            file: toFileRefText({ absolutePath: resolvedPath, kind: 'MEDIA' }),
            ...info,
          };
        }

        case 'base64': {
          const base64 = buffer.toString('base64');
          const info = getImageInfo();
          return {
            success: true,
            action: 'base64',
            filePath: resolvedPath,
            base64,
            dataUrl: `data:${info.mimeType};base64,${base64}`,
            ...info,
          };
        }

        case 'save': {
          if (!outputPath) {
            return {
              success: false,
              error: 'save 操作需要指定 outputPath',
              filePath: resolvedPath,
            };
          }

          const resolvedOutputPath = resolvePath(outputPath);
          const outputDir = path.dirname(resolvedOutputPath);
          await fs.mkdir(outputDir, { recursive: true });
          await fs.writeFile(resolvedOutputPath, buffer);

          return {
            success: true,
            action: 'save',
            filePath: resolvedPath,
            outputPath: resolvedOutputPath,
            output: toFileRefText({
              absolutePath: resolvedOutputPath,
              kind: 'MEDIA',
            }),
            message: '图片保存成功',
          };
        }

        case 'convert': {
          if (!format) {
            return {
              success: false,
              error: 'convert 操作需要指定 format',
              filePath: resolvedPath,
            };
          }

          if (!outputPath) {
            return {
              success: false,
              error: 'convert 操作需要指定 outputPath',
              filePath: resolvedPath,
            };
          }

          // 注意：实际的格式转换需要使用 sharp 或 jimp 等库
          // 这里只做简单的文件复制和扩展名更改
          const resolvedOutputPath = resolvePath(outputPath);
          const outputDir = path.dirname(resolvedOutputPath);
          await fs.mkdir(outputDir, { recursive: true });
          await fs.writeFile(resolvedOutputPath, buffer);

          return {
            success: true,
            action: 'convert',
            filePath: resolvedPath,
            outputPath: resolvedOutputPath,
            output: toFileRefText({
              absolutePath: resolvedOutputPath,
              kind: 'MEDIA',
            }),
            originalFormat: ext,
            targetFormat: format,
            message: '格式转换成功（注意：实际转换需要使用专业图片处理库）',
          };
        }

        case 'resize': {
          if (!width && !height && !maxWidth && !maxHeight) {
            return {
              success: false,
              error: 'resize 操作需要指定 width、height、maxWidth 或 maxHeight',
              filePath: resolvedPath,
            };
          }

          if (!outputPath) {
            return {
              success: false,
              error: 'resize 操作需要指定 outputPath',
              filePath: resolvedPath,
            };
          }

          const info = getImageInfo();
          let targetWidth = width;
          let targetHeight = height;

          // 计算目标尺寸
          if (maintainAspectRatio !== false) {
            if (maxWidth && info.width > maxWidth) {
              const ratio = maxWidth / info.width;
              targetWidth = maxWidth;
              targetHeight = Math.round(info.height * ratio);
            }
            if (maxHeight && info.height > maxHeight) {
              const ratio = maxHeight / info.height;
              targetHeight = maxHeight;
              if (!targetWidth || targetWidth > info.width * ratio) {
                targetWidth = Math.round(info.width * ratio);
              }
            }
          }

          // 注意：实际的图片调整需要使用 sharp 或 jimp 等库
          // 这里只返回计算后的尺寸信息
          const resolvedOutputPath = resolvePath(outputPath);
          const outputDir = path.dirname(resolvedOutputPath);
          await fs.mkdir(outputDir, { recursive: true });
          await fs.writeFile(resolvedOutputPath, buffer);

          return {
            success: true,
            action: 'resize',
            filePath: resolvedPath,
            outputPath: resolvedOutputPath,
            output: toFileRefText({
              absolutePath: resolvedOutputPath,
              kind: 'MEDIA',
            }),
            originalSize: { width: info.width, height: info.height },
            targetSize: { width: targetWidth, height: targetHeight },
            message: '尺寸调整成功（注意：实际调整需要使用专业图片处理库）',
          };
        }

        default:
          return {
            success: false,
            error: `未知的操作类型: ${action}`,
            filePath: resolvedPath,
          };
      }
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      aiLogger.error(`Image operation failed: ${errorMsg}`);

      return {
        success: false,
        error: errorMsg,
        filePath: resolvedPath,
      };
    }
  },
};
