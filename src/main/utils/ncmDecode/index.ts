import * as fs from 'fs';
import * as path from 'path';
import { isExistFolder, unlinkFile } from '../node/utils';
import { NCM_DECODE_TOOL_PATH } from '../../config/config';
import { exec } from 'child_process';

/**
 * 在文件夹中找到特定名称的文件并重命名为指定名称
 * @param folderPath 文件夹路径
 * @param targetName 要查找的文件名（包含扩展名）
 * @param newFileName 指定的新文件名（包含扩展名）
 * @returns 重命名后的新文件路径
 */
function renameSpecificFile(
  folderPath: string,
  targetName: string,
  newFileName: string
): string {
  // 检查文件夹是否存在
  if (!isExistFolder(folderPath)) {
    throw new Error(`Folder not found: ${folderPath}`);
  }

  // 获取文件夹中的所有文件
  const files = fs.readdirSync(folderPath);

  // 查找目标文件
  const targetFile = files.find((file) => {
    const fileExt = path.extname(file);
    const fileNameWithoutExt = path.basename(file, fileExt);

    return fileNameWithoutExt === targetName;
  });
  if (!targetFile) {
    throw new Error(`File not found: ${targetName} in folder ${folderPath}`);
  }
  const fileExt = path.extname(targetFile);

  const currentFilePath = path.join(folderPath, targetFile);
  const newFilePath = path.join(folderPath, `${newFileName}${fileExt}`);

  // 重命名文件
  fs.renameSync(currentFilePath, newFilePath);

  return newFilePath;
}
/**
 * 复制一个新的 ncm 缓存文件，并以时间戳重命名
 * @param ncmFilePath 输入的 ncm 文件路径
 * @returns 新文件的路径
 */
export function ncmDecode(ncmFilePath: string) {
  // 检查文件是否存在
  if (!isExistFolder(ncmFilePath)) {
    return '';
  }

  // 获取文件所在目录和扩展名
  const fileDir = path.dirname(ncmFilePath);
  const fileExt = path.extname(ncmFilePath);
  // 获取文件名，不带扩展名
  const fileNameWithoutExt = path.basename(ncmFilePath, fileExt);

  // 生成时间戳文件名
  const timestamp = Date.now();
  const newFileName = `${timestamp}${fileExt}`;
  const newFilePath = path.join(fileDir, newFileName);

  // 复制文件
  fs.copyFileSync(ncmFilePath, newFilePath);

  exec(`${NCM_DECODE_TOOL_PATH} ${newFilePath}`, () => {
    unlinkFile(newFilePath);
    renameSpecificFile(fileDir, `${timestamp}`, fileNameWithoutExt);
  });

  return newFilePath;
}
