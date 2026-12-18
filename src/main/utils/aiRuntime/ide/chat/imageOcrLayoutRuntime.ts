/**
 * imageOcrLayoutRuntime — 纯文本模型读图的本地 OCR 布局识别入口
 * 优先使用带像素框的本地 PaddleOCR；模型缺失或识别失败时回退到用户配置的
 * image_to_text 处理器，任意失败都返回空串由调用方降级，不阻断工具结果。
 */

import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';

import { aiLogger } from '../../../logger';
import { formatOcrLayoutForModel, formatPlainOcrForModel } from '../../core/imageOcrLayoutCore';
import { probeImageDecode } from './imageDecodeProbeService';

/** 参与 OCR 的图片最大字节数 */
const MAX_OCR_IMAGE_BYTES = 16 * 1024 * 1024;

/** OCR 运行时输入 */
export interface ImageOcrRuntimeInput {
  /** 图片字节 */
  data: Buffer;
  /** 图片 MIME（可选，用于按格式声明核对） */
  mediaType?: string;
  /** 取消信号 */
  signal?: AbortSignal;
}

/**
 * 按 MIME 选择临时文件扩展名。
 * @param mimeType 规范 MIME
 * @returns 文件扩展名
 */
function extensionForMime(mimeType: string): string {
  if (mimeType === 'image/png') return '.png';
  if (mimeType === 'image/webp') return '.webp';
  if (mimeType === 'image/jpeg') return '.jpg';
  if (mimeType === 'image/bmp') return '.bmp';
  if (mimeType === 'image/gif') return '.gif';
  return '.img';
}

/**
 * 识别图片并格式化为模型可见的带框文本或纯文本。
 * @param input 图片字节与取消信号
 * @returns 模型可见文本；失败返回空串
 */
export async function describeImageOcrForModel(input: ImageOcrRuntimeInput): Promise<string> {
  const data = input.data;
  if (!Buffer.isBuffer(data) || data.length === 0 || data.length > MAX_OCR_IMAGE_BYTES) {
    return '';
  }
  const probe = await probeImageDecode({
    bytes: data,
    ...(input.mediaType ? { declaredMimeType: input.mediaType } : {}),
    maxBytes: MAX_OCR_IMAGE_BYTES,
  });
  if (!probe.ok) {
    aiLogger.warn('[image-ocr] image decode probe failed', { kind: probe.kind, reason: probe.reason });
    return '';
  }
  const dimensions = { width: probe.width, height: probe.height };
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'yuna-image-ocr-'));
  const filePath = path.join(workDir, `image${extensionForMime(probe.mimeType)}`);
  try {
    await fs.writeFile(filePath, data);
    const { isLocalPaddleocrModelDownloaded, ocrModelPaths } = await import(
      '../../inference/ocrModelPaths'
    );
    if (isLocalPaddleocrModelDownloaded()) {
      try {
        const { ocrInferenceService } = await import('../../inference/OcrInferenceService');
        const result = await ocrInferenceService.recognizeLayout(
          ocrModelPaths(),
          filePath,
          input.signal,
        );
        const layoutText = formatOcrLayoutForModel(result.lines, dimensions);
        if (layoutText) {
          return layoutText;
        }
        const plainText = formatPlainOcrForModel(result.text);
        if (plainText) {
          return plainText;
        }
      } catch (error) {
        aiLogger.warn('[image-ocr] local paddleocr failed, falling back', { error: String(error) });
      }
    }
    if (input.signal?.aborted) {
      return '';
    }
    const { resolveProcessorConfigByFeature } = await import('../../inference/resolveProcessorConfig');
    const config = await resolveProcessorConfigByFeature('image_to_text');
    if (config.handler.id === 'local-paddleocr') {
      return '';
    }
    const result = await config.handler.imageToText(
      filePath,
      config.overrides,
      input.signal,
    );
    const layoutText = formatOcrLayoutForModel(result.lines ?? [], dimensions);
    if (layoutText) {
      return layoutText;
    }
    return formatPlainOcrForModel(result.text);
  } catch (error) {
    aiLogger.warn('[image-ocr] image OCR failed', { error: String(error) });
    return '';
  } finally {
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => undefined);
  }
}
