// info ACP 工具输出脱敏：把 rawOutput 中的内联 base64 图片结果脱敏为路径引用
// info 供工具卡渲染图片与下载；避免把大体积 base64 带入渲染/存储

// info 内联图片结果的最小长度门槛（小于此值不视为图片）
const INLINE_IMAGE_RESULT_LIMIT = 64 * 1024;

// info 图片扩展名匹配
const IMAGE_PATH_EXTENSION_RE = /\.(?:png|jpe?g|webp|gif)$/i;

// info 图片输出信息
export interface AcpImageOutput {
  // info 图片路径
  path: string;
  // info MIME 类型
  mimeType?: string;
  // info 来源标识
  source?: string;
}

// info 工具原始输出（可能包含内联 base64）
export interface AcpRawOutput {
  // info 结果（可能是内联 base64）
  result?: unknown;
  // info 已保存路径
  savedPath?: string;
  // info 图片信息
  image?: AcpImageOutput;
  // info 结果是否已被省略
  resultOmitted?: boolean;
  // info 省略原因
  resultOmittedReason?: string;
  // info 结果字节数
  resultBytes?: number;
  // info 其他透传字段
  [key: string]: unknown;
}

// info 是否疑似内联 base64 图片结果
function isProbablyInlineImageResult(value: string): boolean {
  return (
    value.length > INLINE_IMAGE_RESULT_LIMIT &&
    (value.startsWith('iVBORw0KGgo') ||
      value.startsWith('/9j/') ||
      value.startsWith('UklGR') ||
      value.startsWith('data:image/'))
  );
}

// info 是否图片路径
export function isImagePath(path: string): boolean {
  return IMAGE_PATH_EXTENSION_RE.test(path);
}

// info 由图片路径推断 MIME
export function mimeTypeFromImagePath(path: string): string {
  const lower = path.toLowerCase();
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) {
    return 'image/jpeg';
  }
  if (lower.endsWith('.webp')) {
    return 'image/webp';
  }
  if (lower.endsWith('.gif')) {
    return 'image/gif';
  }
  return 'image/png';
}

// info 脱敏 rawOutput：内联 base64 图片结果移除，转为路径引用
export function sanitizeAcpRawOutput(rawOutput?: AcpRawOutput): AcpRawOutput | undefined {
  if (!rawOutput) {
    return rawOutput;
  }
  const result = rawOutput.result;
  const savedPath = rawOutput.savedPath;
  if (typeof result !== 'string' || !isProbablyInlineImageResult(result)) {
    return rawOutput;
  }
  const { result: _result, ...rest } = rawOutput;
  const sanitized: AcpRawOutput = {
    ...rest,
    resultOmitted: true,
    resultOmittedReason: rawOutput.resultOmittedReason ?? 'image_base64',
    resultBytes: rawOutput.resultBytes ?? result.length,
  };
  if (rawOutput.image) {
    sanitized.image = rawOutput.image;
  } else if (typeof savedPath === 'string' && savedPath) {
    sanitized.image = {
      path: savedPath,
      mimeType: mimeTypeFromImagePath(savedPath),
      source: 'codex_image_generation',
    };
  }
  return sanitized;
}

// info 取图片路径（优先 image.path，回退 savedPath）
export function getAcpImagePath(rawOutput?: AcpRawOutput): string | undefined {
  if (!rawOutput) {
    return undefined;
  }
  const imagePath = rawOutput.image?.path;
  if (typeof imagePath === 'string' && imagePath) {
    return imagePath;
  }
  const savedPath = rawOutput.savedPath;
  if (
    typeof savedPath === 'string' &&
    savedPath &&
    (rawOutput.resultOmittedReason === 'image_base64' || isImagePath(savedPath))
  ) {
    return savedPath;
  }
  return undefined;
}

// info 取图片文件名
export function getAcpImageFileName(path: string): string {
  return path.split(/[/\\]/).pop() || 'generated-image.png';
}

// info 工具更新对象（可能同时含 camelCase/snake_case 的 rawOutput）
export interface AcpToolUpdateLike {
  // info camelCase 原始输出
  rawOutput?: AcpRawOutput;
  // info snake_case 原始输出
  raw_output?: AcpRawOutput;
  // info 其他字段
  [key: string]: unknown;
}

// info 对工具更新对象整体脱敏（两个命名键都处理）
export function sanitizeAcpToolUpdate<T extends AcpToolUpdateLike>(update: T): T {
  return {
    ...update,
    rawOutput: sanitizeAcpRawOutput(update.rawOutput),
    raw_output: sanitizeAcpRawOutput(update.raw_output),
  };
}
