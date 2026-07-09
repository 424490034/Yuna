import * as fs from 'node:fs';
import path from 'node:path';

function isImageFile(filePath: string): boolean {
  const ext = path.extname(filePath).toLowerCase();
  return [
    '.jpg',
    '.jpeg',
    '.jfif',
    '.pjpeg',
    '.pjp',
    '.png',
    'apng',
    '.gif',
    '.bmp',
    '.avif',
    '.webp',
    '.ico',
  ].includes(ext);
}

type Imgs = {
  url: string;
  filePath: string;
  index: number;
};

export function getImgsByImgUrl(imgUrl: string) {
  const directoryPath = path.dirname(imgUrl);
  const files = fs.readdirSync(directoryPath); // 读取目录内容
  const imgs: Imgs[] = [];
  let index = 0;
  let currentIndex = 0;
  files.forEach((file) => {
    const filePath = path.join(directoryPath, file);

    if (isImageFile(filePath)) {
      if (filePath == imgUrl) currentIndex = index;
      imgs.push({ url: `pearrec://${filePath}`, filePath: filePath, index });
      index++;
    }
  });
  return { imgs, currentIndex };
}
