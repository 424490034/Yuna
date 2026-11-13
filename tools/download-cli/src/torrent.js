import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inputError } from './errors.js';

// 判断字符串是否为 HTTP/FTP 下载链接
function isHttpLike(value) {
  return /^(https?|ftp):\/\//i.test(value);
}

// 判断字符串是否为磁力链接
function isMagnet(value) {
  return /^magnet:\?/i.test(value);
}

// 识别下载源类型
export function classifySource(source) {
  const value = String(source ?? '').trim();
  if (!value) {
    throw inputError('下载源不能为空');
  }
  if (isMagnet(value)) {
    return { kind: 'magnet', value };
  }
  if (isHttpLike(value)) {
    return { kind: 'uri', value };
  }
  if (/^file:\/\//i.test(value)) {
    return { kind: 'torrent-file', path: fileURLToPath(value) };
  }
  if (value.toLowerCase().endsWith('.torrent')) {
    return { kind: 'torrent-file', path: value };
  }
  // 已存在的本地文件也按种子处理
  if (fs.existsSync(value)) {
    return { kind: 'torrent-file', path: value };
  }
  throw inputError(
    `无法识别的下载源：${value}（支持 URL、magnet 链接或 .torrent 文件）`,
  );
}

// 加载下载源，种子文件转为 base64
export function loadSource(source, { fsImpl = fs } = {}) {
  const classified = classifySource(source);

  if (classified.kind === 'uri') {
    return { kind: 'uri', label: classified.value, uri: classified.value };
  }
  if (classified.kind === 'magnet') {
    return { kind: 'magnet', label: classified.value, torrent: classified.value };
  }

  const filePath = path.resolve(classified.path);
  let buffer;
  try {
    buffer = fsImpl.readFileSync(filePath);
  } catch (error) {
    throw inputError(`无法读取种子文件：${filePath}（${error.message}）`, {
      cause: error,
    });
  }
  if (!buffer || buffer.length === 0) {
    throw inputError(`种子文件为空：${filePath}`);
  }
  return {
    kind: 'torrent',
    label: filePath,
    torrent: buffer.toString('base64'),
  };
}
