import fs from 'fs';
import path from 'path';
import { PDFDocument } from 'pdf-lib';
import {
  isExistFolder,
  isStatFolder,
  mkdirFolder,
  readDirectoryRecursivelySync,
} from '../../node/utils';
import { jpegImageZip } from '../../nodeServer/utils/compress/image';
import { imageFormat } from '../../nodeServer/utils/format/imageFormat';
import { sendNotification } from '../../ElectronNotification';

type ImagesToPDFProps = {
  imagePaths: string[];
  outputPath: string;
  cacheFolder?: string;
  width?: number;
  height?: number;
};

/**
 * 将图片转换为 PDF
 * @param imagePaths 图片路径数组
 * @param outputPath 输出 PDF 文件路径
 */
async function imagesToPDF({
  imagePaths,
  outputPath,
  cacheFolder,
  width = 842,
  height = 595,
}: ImagesToPDFProps): Promise<void> {
  // 创建一个新的 PDF 文档
  const pdfDoc = await PDFDocument.create();

  for (const imagePath of imagePaths) {
    const fileName = path.basename(imagePath);
    let pdfImageFile;
    if (cacheFolder) {
      pdfImageFile = path.join(cacheFolder, fileName);
    }

    // 读取图片文件
    const imageBytes = fs.readFileSync(imagePath);
    const ext = path.extname(imagePath).toLowerCase();
    let image;

    // 根据图片类型嵌入到 PDF
    if (ext === '.jpg' || ext === '.jpeg') {
      if (pdfImageFile) {
        await jpegImageZip(imagePath, pdfImageFile);
        image = await pdfDoc.embedJpg(fs.readFileSync(pdfImageFile));
      } else {
        image = await pdfDoc.embedJpg(imageBytes);
      }
    } else if (ext === '.png') {
      // info 存在缓存文件夹 先进行压缩
      if (cacheFolder) {
        const jpgName = path.basename(imagePath, path.extname(imagePath));
        const formatImagePath = path.join(cacheFolder, `${jpgName}.jpeg`);
        await imageFormat(imagePath, formatImagePath);

        image = await pdfDoc.embedJpg(fs.readFileSync(formatImagePath));
      } else {
        image = await pdfDoc.embedPng(imageBytes);
      }
    } else {
      continue;
    }

    // 添加一页并设置图片为全页大小
    const page = pdfDoc.addPage([width, height]);
    page.drawImage(image, {
      x: 0,
      y: 0,
      width: width,
      height: height,
    });
  }

  // 保存 PDF 文件
  const pdfBytes = await pdfDoc.save();
  fs.writeFileSync(outputPath, pdfBytes);

  if (cacheFolder) {
    setTimeout(async () => {
      fs.rmSync(cacheFolder, { recursive: true, force: true });
      sendNotification({
        title: '操作完成',
        body: 'pdf合成完成',
      });
    }, 1500);
  }
}

const types = ['.png', '.jpg', '.jpeg'];

export async function folderImagesToPdf(folderPath: string) {
  const folderName = path.basename(folderPath);

  const dirPath = path.dirname(folderPath);

  const isHave = (await isExistFolder(folderPath)) && isStatFolder(folderPath);

  if (isHave) {
    const compressFolderName = path.join(dirPath, `pdf_cache_${folderName}`);

    mkdirFolder(compressFolderName);

    const files = await readDirectoryRecursivelySync(folderPath, 0);

    // info 过滤出所有 符合规范 文件
    const filterFiles: string[] = files.filter(
      (file) => types.indexOf(path.extname(file)) !== -1
    );

    await imagesToPDF({
      imagePaths: filterFiles,
      outputPath: path.join(dirPath, `compound_${Date.now()}.pdf`),
      cacheFolder: compressFolderName,
    });
  }
}
