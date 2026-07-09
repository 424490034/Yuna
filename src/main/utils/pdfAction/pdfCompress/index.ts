import fs from 'fs';
import path from 'path';
import {
  isExistFolder,
  mkdirFolder,
  readDirectoryRecursivelySync,
} from '../../node/utils';
import pdf from 'pdf-poppler';
import { imagesMergeToPDF } from './imagesMergePdf';
import { compressionRatio } from '../../compressionRatio';
import { sendNotification } from '../../ElectronNotification';

async function convertPdfToImages(pdfPath: string, outputDir: string) {
  // 转换选项
  const opts = {
    format: 'jpeg', // 输出图片格式，可以是 'jpeg', 'png', 'ppm', 'tiff', 'xps', 'xml', 'xps1', 'xps2' 等
    out_dir: outputDir, // 输出目录
    out_prefix: 'outputImg', // 输出文件的前缀
    page: null, // 要转换的页码，可以是具体的页码或者一个页码范围，例如 [1, 3, 5] 或者 '1-5'
  };

  await pdf.convert(pdfPath, opts);
  return outputDir;
}

export async function pdfCompress(pdfPath: string) {
  const folderName = path.basename(pdfPath, path.extname(pdfPath));

  const dirPath = path.dirname(pdfPath);

  const isHave = await isExistFolder(pdfPath);

  if (isHave) {
    // info 压缩缓存文件
    const cacheFolderName = path.join(dirPath, `cache_${folderName}`);

    await mkdirFolder(cacheFolderName);

    const cachePath = path.join(cacheFolderName, `cache_format_${folderName}`);

    await mkdirFolder(cachePath);

    const imagesPath = await convertPdfToImages(pdfPath, cacheFolderName);

    const files = await readDirectoryRecursivelySync(imagesPath, 0);

    const outputPdfPath = path.join(dirPath, `${folderName}_compress.pdf`);

    await imagesMergeToPDF({
      imagePaths: files,
      outputPath: outputPdfPath,
      cacheFolder: cachePath,
    });
    fs.rmSync(cacheFolderName, { recursive: true, force: true });

    const ratio = compressionRatio(pdfPath, outputPdfPath);

    sendNotification({
      title: '操作完成',
      body: `pdf压缩完成${
        ratio && ratio?.compressionRatio
          ? `, 文件压缩比:${ratio.compressionRatio}%`
          : ''
      }`,
    });
  }
}
