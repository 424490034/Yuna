import path from 'path';
import { gifFormat, imageFormat } from '../nodeServer/utils/format/imageFormat';
import { FileFormatType } from '.';
import { jpegImageZip, pngImageZip } from '../nodeServer/utils/compress/image';
import { compressionRatio } from '../compressionRatio';
import { sendNotification } from '../ElectronNotification';

export function fileTypeImageFormat(filePath: string, type: FileFormatType) {
  const fileName = path.basename(filePath, path.extname(filePath));

  const dirPath = path.dirname(filePath);

  const func = {
    format_image_to_png: async () => {
      const outPath = path.join(dirPath, fileName + '.png');
      await imageFormat(filePath, outPath);
      sendNotification({
        title: '操作完成',
        body: `转换完成`,
      });
    },
    format_image_to_jpeg: async () => {
      const outPath = path.join(dirPath, fileName + '.jpeg');
      await imageFormat(filePath, outPath);
      sendNotification({
        title: '操作完成',
        body: `转换完成`,
      });
    },
    format_image_to_webp: async () => {
      const outPath = path.join(dirPath, fileName + '.webp');
      await imageFormat(filePath, outPath);
      sendNotification({
        title: '操作完成',
        body: `转换完成`,
      });
    },
    format_image_to_gif: async () => {
      const outPath = path.join(dirPath, fileName + '.gif');
      await gifFormat(filePath, outPath);
      sendNotification({
        title: '操作完成',
        body: '图片转为gif已完成',
      });
    },
    compress_image: async () => {
      const fileExt = path.extname(filePath);

      if (fileExt === '.png') {
        const pngOutPutPath = path.join(dirPath, `compress_${fileName}.png`);
        await pngImageZip(filePath, pngOutPutPath);
        const ratio = compressionRatio(filePath, pngOutPutPath);

        sendNotification({
          title: '操作完成',
          body: `压缩完成${
            ratio && ratio?.compressionRatio
              ? `, 文件压缩比:${ratio.compressionRatio}%`
              : ''
          }`,
        });
      } else if (fileExt === 'jpg' || fileExt === 'jpeg') {
        const jpgOutPutPath = path.join(dirPath, `compress_${fileName}.jpeg`);
        await jpegImageZip(filePath, jpgOutPutPath);
        const ratio = compressionRatio(filePath, jpgOutPutPath);
        sendNotification({
          title: '操作完成',
          body: `压缩完成${
            ratio && ratio?.compressionRatio
              ? `, 文件压缩比:${ratio.compressionRatio}%`
              : ''
          }`,
        });
      } else {
        setTimeout(() => {
          sendNotification({
            title: '图片压缩限制',
            body: '目前仅支持jpg,jpeg,png图片压缩,如有需要请联系作者支持',
          });
        }, 1000);
        return;
      }
    },
  }[type];

  if (func) {
    func?.();
  }

  return;
}
