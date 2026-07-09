import fs from 'fs';
import path from 'path';

export function isDirectoryRequest(
  normalizedUrl: string,
  physicalPath: string,
): boolean {
  return (
    (normalizedUrl === '' || normalizedUrl.endsWith('/')) &&
    fs.existsSync(physicalPath) &&
    fs.statSync(physicalPath).isDirectory()
  );
}

/** 判断是否为图片文件 */
function isImageFile(filename: string): boolean {
  const imageExtensions = [
    '.jpg',
    '.jpeg',
    '.png',
    '.gif',
    '.bmp',
    '.webp',
    '.svg',
    '.ico',
    '.tiff',
    '.tif',
  ];
  const ext = path.extname(filename).toLowerCase();
  return imageExtensions.includes(ext);
}

/** 判断是否为视频文件 */
function isVideoFile(filename: string): boolean {
  const videoExtensions = [
    '.mp4',
    '.webm',
    '.avi',
    '.mov',
    '.mkv',
    '.flv',
    '.wmv',
    '.m4v',
    '.3gp',
    '.ogg',
  ];
  const ext = path.extname(filename).toLowerCase();
  return videoExtensions.includes(ext);
}

/** 判断是否为音频文件 */
function isAudioFile(filename: string): boolean {
  const audioExtensions = [
    '.mp3',
    '.wav',
    '.flac',
    '.aac',
    '.ogg',
    '.wma',
    '.m4a',
    '.opus',
  ];
  const ext = path.extname(filename).toLowerCase();
  return audioExtensions.includes(ext);
}

/** 获取文件类型分类（供 API 端点使用） */
export function getFileItemType(filename: string): string {
  if (isImageFile(filename)) return 'image';
  if (isVideoFile(filename)) return 'video';
  if (isAudioFile(filename)) return 'audio';
  return 'other';
}

/** 格式化文件大小为易读字符串 */
export function formatFileSize(bytes: number): string {
  if (bytes === 0) return '-';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  const size = (bytes / Math.pow(1024, i)).toFixed(i >= 2 ? 2 : 1);
  return `${size} ${units[i]}`;
}

/**
 * 生成文件共享目录的重定向 HTML
 * 外部浏览器访问后自动跳转到 React SPA
 */
export function generateDirectoryListing(params: { baseUrl: string }): string {
  const target = `/file-browser.html?baseUrl=${encodeURIComponent(params.baseUrl)}`;

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta http-equiv="refresh" content="0;url=${target}">
<title>文件共享 - ${params.baseUrl}</title>
</head>
<body style="text-align:center;padding-top:40px;font-family:'Microsoft YaHei',sans-serif;">
<p>正在跳转到文件浏览器...</p>
<p>如未自动跳转，<a href="${target}">点击这里</a></p>
</body>
</html>`;
}
