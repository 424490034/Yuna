import sharp, { JpegOptions, PngOptions } from 'sharp';
import { ensureFileExists } from '../../../node/utils';

export type ImageCustomOptions = {
  width?: number;
  height?: number;
};

// info png图片转为
export const pngImageZip = async (
  inputFile: string,
  outputFile: string,
  options: PngOptions & ImageCustomOptions = {}
) => {
  try {
    ensureFileExists(outputFile);

    const pngSharp = sharp(inputFile);

    if (options.width || options.height) {
      pngSharp.resize(options.width, options.height);
    }

    // Step 2: 将 JPEG 转换回 PNG 格式
    return await pngSharp
      .png({
        quality: 50,
        compressionLevel: 9,
        effort: 10,
        ...options,
      }) // 设置 PNG 的压缩参数
      .toFile(outputFile);
  } catch (err) {
    throw `图片压缩异常,${err}`;
  }
};

export const jpegImageZip = async (
  inputFile: string,
  outputFile: string,
  options: JpegOptions & ImageCustomOptions = {}
) => {
  try {
    ensureFileExists(outputFile);

    return await sharp(inputFile)
      .jpeg({
        quality: 50, // info 质量，整数1-100（可选，默认80）
        progressive: true, // info 使用渐进式（隔行）扫描（可选，默认为false）
        optimizeScans: true,
        chromaSubsampling: '4:2:0', // 色度子采样，进一步减小文件大小
        ...options,
      })
      .toFile(outputFile);
  } catch (err) {
    throw `图片压缩异常,${err}`;
  }
};
