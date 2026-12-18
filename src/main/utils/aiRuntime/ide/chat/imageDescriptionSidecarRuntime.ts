/**
 * imageDescriptionSidecarRuntime — 描述 sidecar 的默认实例与读图渲染入口
 * 默认描述器复用本机图片转文字能力；测试或调用方可注入自定义描述器。
 */

import { ImageDescriptionSidecar } from './imageDescriptionSidecarService';
import type {
  ImageDescribeFn,
  ImageDescribeInput,
  ImageDescriptionRequest,
} from './imageDescriptionSidecarTypes';
import {
  buildImageDescriptionBlock,
  buildImageDescriptionFallback,
} from './imageDescriptionTextCore';

/** 默认描述器：复用本机带像素框的 OCR 布局识别（失败返回 null） */
async function describeWithLocalImageToText(input: ImageDescribeInput): Promise<string | null> {
  try {
    const { describeImageOcrForModel } = await import('./imageOcrLayoutRuntime');
    const text = await describeImageOcrForModel({
      data: input.bytes,
      mediaType: input.mimeType,
    });
    return text.trim() || null;
  } catch {
    return null;
  }
}

/** 自定义描述器实例表（按描述器身份隔离，便于测试注入） */
const customSidecars = new WeakMap<ImageDescribeFn, ImageDescriptionSidecar>();

/** 默认单例（未注入描述器时使用本机图片转文字） */
let defaultSidecar: ImageDescriptionSidecar | undefined;

/**
 * 获取描述 sidecar 实例。
 * @param describe 可选自定义描述器（测试或调用方注入）
 * @returns sidecar 实例
 */
export function imageDescriptionSidecarFor(
  describe?: ImageDescribeFn,
): ImageDescriptionSidecar {
  if (!describe) {
    defaultSidecar ??= new ImageDescriptionSidecar({ describe: describeWithLocalImageToText });
    return defaultSidecar;
  }
  const existing = customSidecars.get(describe);
  if (existing) {
    return existing;
  }
  const created = new ImageDescriptionSidecar({ describe });
  customSidecars.set(describe, created);
  return created;
}

/** 纯文本模型读图入参 */
export interface TextOnlyImageReadInput extends ImageDescriptionRequest {
  /** 展示路径（写入描述块） */
  displayPath: string;
  /** 自定义描述器 */
  describe?: ImageDescribeFn;
}

/**
 * 为纯文本模型渲染图片读取结果：命中/生成描述则返回描述块，否则返回降级文案。
 * @param input 读图入参
 * @returns 模型可见文本
 */
export async function renderTextOnlyImageRead(
  input: TextOnlyImageReadInput,
): Promise<string> {
  const sidecar = imageDescriptionSidecarFor(input.describe);
  const result = await sidecar.describeFor(input);
  return result.text
    ? buildImageDescriptionBlock(input.displayPath, result.text)
    : buildImageDescriptionFallback(input.displayPath);
}
