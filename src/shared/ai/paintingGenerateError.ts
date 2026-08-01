// info 绘画生成错误类型
// info 与 cherry-studio 的 src/shared/ai/paintingGenerateError.ts 对齐
// info 定义绘画生成错误的错误码和错误类

// info 绘画生成错误码
export type PaintingGenerateErrorCode =
  | 'PROVIDER_DISABLED'
  | 'PROMPT_REQUIRED'
  | 'TEXT_DESC_REQUIRED'
  | 'IMAGE_REQUIRED'
  | 'IMAGE_RETRY_REQUIRED'
  | 'EDIT_IMAGE_REQUIRED'
  | 'INPUT_IMAGE_LIMIT_EXCEEDED'
  | 'MISSING_REQUIRED_FIELDS'
  | 'IMAGE_HANDLE_REQUIRED'
  | 'REQ_ERROR_TOKEN'
  | 'REQ_ERROR_NO_BALANCE'
  | 'OPERATION_FAILED'
  | 'GENERATE_FAILED'
  | 'IMAGE_MIX_FAILED'
  | 'CUSTOM_SIZE_REQUIRED'
  | 'CUSTOM_SIZE_RANGE'
  | 'CUSTOM_SIZE_DIVISIBLE'
  | 'CUSTOM_SIZE_PIXELS'
  | 'REMOTE_ERROR';

// info 绘画生成错误选项
export interface PaintingGenerateErrorOptions {
  message?: string;
  presentation?: 'modal' | 'toast';
  severity?: 'error' | 'warning';
}

// info 绘画生成错误类
export class PaintingGenerateError extends Error {
  code: PaintingGenerateErrorCode;
  presentation: 'modal' | 'toast';
  severity: 'error' | 'warning';

  constructor(code: PaintingGenerateErrorCode, options: PaintingGenerateErrorOptions = {}) {
    super(options.message || code);
    this.name = 'PaintingGenerateError';
    this.code = code;
    this.presentation = options.presentation || 'modal';
    this.severity = options.severity || 'error';
  }
}

// info 创建绘画生成错误
export function createPaintingGenerateError(
  code: PaintingGenerateErrorCode,
  options?: PaintingGenerateErrorOptions,
): PaintingGenerateError {
  return new PaintingGenerateError(code, options);
}

// info 标准化绘画生成错误
export function normalizePaintingGenerateError(error: unknown): Error {
  if (error instanceof PaintingGenerateError) {
    return error;
  }

  if (error instanceof Error) {
    return createPaintingGenerateError('REMOTE_ERROR', { message: error.message });
  }

  return createPaintingGenerateError('GENERATE_FAILED');
}