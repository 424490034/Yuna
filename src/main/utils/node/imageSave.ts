import path from 'path';
import fs from 'fs';
import { WALLPAPER_SCREENSHOT_PATH } from '../../config/folderAssets';
import { v4 as uuidV4 } from 'uuid';

export function base64ToLocalImage(base64String: string, folderPath: string) {
  const base64Data = base64String.replace(/^data:image\/\w+;base64,/, '');

  // 定义文件名和路径
  const fileName = `${uuidV4().replaceAll('-', '')}.png`;
  const filePath = path.join(folderPath, fileName);
  // 检查并创建文件夹
  if (!fs.existsSync(folderPath)) {
    fs.mkdirSync(folderPath, { recursive: true });
  }

  // 将 Base64 数据写入文件
  fs.writeFile(filePath, base64Data, 'base64', () => {
    return;
  });

  return `${folderPath}/${fileName}`.replaceAll('\\', '/');
}

export function wallpaperSaveImage(base64String: string) {
  const path = WALLPAPER_SCREENSHOT_PATH;

  const fileName = base64ToLocalImage(base64String, path);

  return fileName;
}
