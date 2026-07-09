// info mediaType 统一推断表
// info 从文件路径/URL 推断 mime 类型，覆盖常见文本/图片/音视频/PDF/文档
// info 参考 cherry-studio messages/fileProcessor.ts 的 EXT_TO_MEDIA_TYPE

// info 扩展名 → mime 映射表（小写键）
const EXT_TO_MEDIA_TYPE: Record<string, string> = {
  // info 文本
  txt: 'text/plain',
  md: 'text/markdown',
  markdown: 'text/markdown',
  csv: 'text/csv',
  html: 'text/html',
  xml: 'text/xml',
  json: 'application/json',
  // info 图片
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  bmp: 'image/bmp',
  tiff: 'image/tiff',
  ico: 'image/x-icon',
  // info 音频
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  flac: 'audio/flac',
  // info 视频
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  avi: 'video/x-msvideo',
  mkv: 'video/x-matroska',
  // info 文档
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  // info 压缩包
  zip: 'application/zip',
  gz: 'application/gzip',
  '7z': 'application/x-7z-compressed',
  rar: 'application/x-rar-compressed',
  // info 代码
  js: 'text/javascript',
  ts: 'text/typescript',
  tsx: 'text/typescript',
  jsx: 'text/javascript',
  py: 'text/x-python',
  java: 'text/x-java',
  c: 'text/x-c',
  cpp: 'text/x-c++',
  h: 'text/x-c',
  rs: 'text/x-rust',
  go: 'text/x-go',
  rb: 'text/x-ruby',
  php: 'text/x-php',
  sh: 'text/x-shellscript',
};

// info 默认 mime（无法识别时）
const DEFAULT_MEDIA_TYPE = 'application/octet-stream';

// info 从文件路径或 URL 推断 mime 类型
// info 不区分大小写；扩展名未知时返回 application/octet-stream
export function inferMediaType(filePathOrUrl: string): string {
  if (!filePathOrUrl || typeof filePathOrUrl !== 'string') {
    return DEFAULT_MEDIA_TYPE;
  }

  // info 去除 query string 和 hash（URL 场景）
  const cleanPath = filePathOrUrl.split('?')[0]?.split('#')[0];
  if (!cleanPath) return DEFAULT_MEDIA_TYPE;

  // info 提取最后一个 . 后的扩展名
  const lastDot = cleanPath.lastIndexOf('.');
  if (lastDot < 0 || lastDot === cleanPath.length - 1) {
    return DEFAULT_MEDIA_TYPE;
  }

  const ext = cleanPath.slice(lastDot + 1).toLowerCase();
  return EXT_TO_MEDIA_TYPE[ext] ?? DEFAULT_MEDIA_TYPE;
}

// info 判断是否为图片 mime
export function isImageMediaType(mime: string): boolean {
  return typeof mime === 'string' && mime.startsWith('image/');
}

// info 判断是否为 PDF
export function isPdfMediaType(mime: string): boolean {
  return mime === 'application/pdf';
}

// info 判断是否为音视频
export function isAudioVideoMediaType(mime: string): boolean {
  if (typeof mime !== 'string') return false;
  return mime.startsWith('audio/') || mime.startsWith('video/');
}

// info 获取所有已知扩展名（调试/导出用）
export function getKnownExtensions(): string[] {
  return Object.keys(EXT_TO_MEDIA_TYPE);
}
