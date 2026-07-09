import path from 'path';
import { LogicFuncProps } from '../../router';
import {
  CompressOptions,
  gifFormat,
  GifFormatOptions,
  imageFormat,
} from '../../utils/format/imageFormat';

export type ImageFormatRequest = {
  inputFile: string;
  outputFile: string;
  options?: CompressOptions | GifFormatOptions;
};

export type ImageFormatResponse = {
  url: string;
};

type ImageFormatProps = LogicFuncProps<ImageFormatResponse, ImageFormatRequest>;

export default async function (requestData: ImageFormatProps) {
  const {
    requestBody: { body },
  } = requestData;

  const { inputFile, outputFile, options } = body;

  const fileType = path.extname(inputFile).toLowerCase(); // 获取文件扩展名

  if (fileType === '.gif') {
    return {
      url: await gifFormat(inputFile, outputFile, options as GifFormatOptions),
    };
  }
  const exportFileType = path.extname(outputFile).toLowerCase(); // 获取文件扩展名

  if (['.jpg', '.jpeg', '.png', '.webp'].indexOf(exportFileType) === -1) {
    throw '导出图片仅支持.jpg,.jpeg,.png,.webp';
  }

  return {
    url: await imageFormat(inputFile, outputFile, options as CompressOptions),
  };
}
