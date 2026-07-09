import sharp, { Sharp } from 'sharp';
import path from 'path';

export type CompressOptions = {
  jpegQuality?: number; // JPEG 转换质量 (0-100)
  pngCompressionLevel?: number; // PNG 转换等级 (0-9)
  webpQuality?: number; // WebP 转换质量 (0-100)
};

/**
 * 转换图片文件
 * @param inputFile - 输入图片路径
 * @param outputFile - 输出图片路径
 * @param options - 转换选项
 * @returns Promise<void> - 转换完成的 Promise
 */
export const imageFormat = async (
  inputFile: string,
  outputFile: string,
  options: CompressOptions = {}
): Promise<string> => {
  const {
    jpegQuality = 80,
    pngCompressionLevel = 9,
    webpQuality = 80,
  } = options;

  const format = path.extname(outputFile).toLowerCase(); // 获取文件扩展名
  const pipeline: Sharp = sharp(inputFile);

  switch (format) {
    case '.jpg':
    case '.jpeg':
      pipeline.toFormat('jpeg').jpeg({ quality: jpegQuality });
      break;
    case '.png':
      pipeline.toFormat('png').png({ compressionLevel: pngCompressionLevel });
      break;
    case '.webp':
      pipeline.toFormat('webp').webp({ quality: webpQuality });
      break;
    default:
      throw new Error(
        `Unsupported file format: ${format}. Only JPEG, PNG, and WebP are supported.`
      );
  }

  await pipeline.toFile(outputFile);

  return outputFile;
};

export type GifFormatOptions = {
  colours: number; // 颜色的数量，默认是 256。
};

// info gif转换
export const gifFormat = async (
  inputFile: string,
  outputFile: string,
  gifFormatOptions: GifFormatOptions = { colours: 10 }
): Promise<string> => {
  await sharp(inputFile, {
    animated: true,
    limitInputPixels: false,
  })
    .gif(gifFormatOptions)
    .toFile(outputFile);

  return outputFile;
};
