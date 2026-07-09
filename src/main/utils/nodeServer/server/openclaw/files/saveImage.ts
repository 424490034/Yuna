import { dialog } from 'electron';
import { copyFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { homedir } from 'node:os';
import type { LogicFuncProps } from '../../../router';

/** 保存图片文件（弹出系统保存对话框） */
export default async function ({ requestBody }: LogicFuncProps<Record<string, unknown>, unknown>) {
  const { base64, mimeType, filePath, defaultFileName } = (requestBody.body || {}) as Record<string, unknown>;
  const fileName = typeof defaultFileName === 'string' ? defaultFileName : 'image.png';
  const ext = fileName.includes('.')
    ? fileName.split('.').pop()!
    : (typeof mimeType === 'string' ? mimeType.split('/')[1] || 'png' : 'png');
  const result = await dialog.showSaveDialog({
    defaultPath: join(homedir(), 'Downloads', fileName),
    filters: [
      { name: 'Images', extensions: [ext, 'png', 'jpg', 'jpeg', 'webp', 'gif'] },
      { name: 'All Files', extensions: ['*'] },
    ],
  });
  if (result.canceled || !result.filePath) {
    return { success: false };
  }
  if (typeof filePath === 'string' && filePath) {
    await copyFile(filePath, result.filePath);
  } else if (typeof base64 === 'string' && base64) {
    await writeFile(result.filePath, Buffer.from(base64, 'base64'));
  } else {
    return { success: false, error: '未提供图片数据' };
  }
  return { success: true, savedPath: result.filePath };
}
