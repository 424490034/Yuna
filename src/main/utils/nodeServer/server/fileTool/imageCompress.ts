import path from 'path';
import { LogicFuncProps } from '../../router';
import { JpegOptions, PngOptions } from 'sharp';
import {
  ImageCustomOptions,
  jpegImageZip,
  pngImageZip,
} from '../../utils/compress/image';

type ImageFormatOptionsType =
  | (PngOptions & ImageCustomOptions)
  | (JpegOptions & ImageCustomOptions);

type ImageFormatType = {
  inputFile: string;
  outputFile: string;
  options: ImageFormatOptionsType;
};

export type ImageFormatRequest = {
  // info 批量时传入files
  files?: ImageFormatType[];
  // info 单个压缩
  inputFile?: string;
  outputFile?: string;
  options?: ImageFormatOptionsType;
};

export type ImageFormatResponse = {
  result: {
    status: boolean;
    url: string;
  }[];
};

type ImageFormatProps = LogicFuncProps<ImageFormatResponse, ImageFormatRequest>;

export default async function (requestData: ImageFormatProps) {
  const {
    requestBody: { body },
  } = requestData;

  const { files, ...rest } = body;

  if (files) {
    let isPass = false;

    const types = ['.jpg', '.jpeg', '.png'];

    if (Array.isArray(files)) {
      const filterFiles = files.filter((item) => {
        const fileType = path.extname(item.inputFile).toLowerCase(); // 获取文件扩展名

        return types.indexOf(fileType) !== -1;
      });

      isPass = filterFiles.length === files.length;
    }

    if (!isPass) {
      throw '压缩图片暂时仅支持.jpg,.jpeg,.png';
    }

    const results = await Promise.all(
      files.map(async (item: ImageFormatType) => {
        const fileType = path.extname(item.inputFile).toLowerCase(); // 获取文件扩展名
        if (fileType === '.jpg' || fileType === '.jpeg') {
          try {
            await jpegImageZip(
              item.inputFile,
              item.outputFile,
              item.options as JpegOptions & ImageCustomOptions,
            );
            return {
              status: true,
              url: item.outputFile,
            };
          } catch {
            return {
              status: false,
              url: item.outputFile,
            };
          }
        }
        if (fileType === '.png') {
          try {
            await pngImageZip(
              item.inputFile,
              item.outputFile,
              item.options as PngOptions & ImageCustomOptions,
            );
            return {
              status: true,
              url: item.outputFile,
            };
          } catch {
            return {
              status: false,
              url: item.outputFile,
            };
          }
        }
      }),
    );

    return {
      results,
    };
  }
  const { inputFile, outputFile, options } = rest;

  if (!inputFile || !outputFile) {
    throw '未传入必填参数';
  }

  const fileType = path.extname(inputFile).toLowerCase(); // 获取文件扩展名

  try {
    if (fileType === '.jpg' || fileType === '.jpeg') {
      await jpegImageZip(inputFile, outputFile, options as JpegOptions);
    }
    if (fileType === '.png') {
      await pngImageZip(inputFile, outputFile, options as PngOptions);
    }

    return [
      {
        status: true,
        url: outputFile,
      },
    ];
  } catch {
    return [
      {
        status: false,
        url: outputFile,
      },
    ];
  }
}
