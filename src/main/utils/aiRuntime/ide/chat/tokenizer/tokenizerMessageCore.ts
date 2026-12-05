/**
 * 模型消息计量（文本走统一门面，图片按平铺规则计价）
 *
 * 计量门面只处理文本；多模态消息里的图片部分按既有图片计价规则（`imageTokensCore`）
 * 单独累加，保证三条链路（估算 / 预算拟合 / 计量条）的口径一致。
 */
import {
  base64ImageSize,
  dataUrlImageSize,
  estimateImageTokens,
  type ImageSize,
  type ImageTokenTarget,
} from '../../../core/imageTokensCore';
import { countTokensSync } from './tokenizerFacade';
import { createMessageEstimateMemo } from './messageEstimateCache';
import type { TokenCountContext } from './tokenizerTypes';

/** 进程级消息估算记忆（按消息身份 + 结算门，跨轮复用） */
const sharedMessageMemo = createMessageEstimateMemo();

/** 多模态内容块形态 */
interface MessageContentPart {
  /** 块类型 */
  type?: string;
  /** 文本内容 */
  text?: string;
  /** 图片内容（data URL / base64 串或对象） */
  image?: unknown;
  /** 工具调用参数 */
  args?: unknown;
  /** 工具执行结果 */
  result?: unknown;
}

/** 安全 JSON 序列化（失败回退空串） */
function safeStringify(value: unknown): string {
  if (value === undefined || value === null) {
    return '';
  }
  try {
    return JSON.stringify(value) ?? '';
  } catch {
    return '';
  }
}

/** 取消息内容块数组（非数组形态返回空数组） */
function toContentParts(message: unknown): MessageContentPart[] {
  if (!message || typeof message !== 'object') {
    return [];
  }
  const content = (message as { content?: unknown }).content;
  if (!Array.isArray(content)) {
    return [];
  }
  const parts: MessageContentPart[] = [];
  for (const part of content) {
    if (part && typeof part === 'object') {
      parts.push(part as MessageContentPart);
    }
  }
  return parts;
}

/**
 * 抽取消息中的可计量文本
 *
 * 覆盖字符串正文、文本块、工具调用参数、工具执行结果与思考文本；
 * 图片等二进制块不计入文本。
 *
 * @param message 消息体
 * @returns 文本内容
 */
export function extractMessageText(message: unknown): string {
  if (typeof message === 'string') {
    return message;
  }
  if (!message || typeof message !== 'object') {
    return '';
  }
  const content = (message as { content?: unknown }).content;
  if (typeof content === 'string') {
    return content;
  }
  const parts: string[] = [];
  for (const part of toContentParts(message)) {
    if (typeof part.text === 'string' && part.text) {
      parts.push(part.text);
      continue;
    }
    if (part.args !== undefined) {
      parts.push(safeStringify(part.args));
      continue;
    }
    if (part.result !== undefined) {
      parts.push(safeStringify(part.result));
    }
  }
  return parts.join('\n');
}

/** 解析图片尺寸（data URL / base64 串） */
function resolveImageSize(image: unknown): ImageSize | null {
  if (typeof image !== 'string') {
    return null;
  }
  return dataUrlImageSize(image) ?? base64ImageSize(image);
}

/**
 * 抽取消息中的图片 token（按 provider/模型计价）
 *
 * @param message 消息体
 * @param target provider/model 身份（缺省走默认规则）
 * @returns 图片 token 数
 */
export function extractMessageImageTokens(
  message: unknown,
  target?: ImageTokenTarget,
): number {
  let total = 0;
  for (const part of toContentParts(message)) {
    if (part.type !== 'image') {
      continue;
    }
    total += estimateImageTokens(resolveImageSize(part.image), undefined, undefined, target);
  }
  return total;
}

/**
 * 计量模型消息序列（文本走统一门面，图片单独计价）
 *
 * @param messages 消息序列
 * @param context 计量上下文（模型与厂商）
 * @returns token 总数
 */
export function countModelMessagesTokens(
  messages: readonly unknown[],
  context: TokenCountContext,
): number {
  // info 图片按目标 provider/model 规则计价（未知 provider 内部回退默认规则）
  const imageTarget: ImageTokenTarget = {
    modelId: context.modelId,
    vendorId: context.vendorId,
  };
  let imageTokens = 0;
  let textTokens = 0;
  for (const message of messages) {
    imageTokens += extractMessageImageTokens(message, imageTarget);
    // info 先查身份记忆（结算门内才命中），未命中再走门面计数并写回
    const memoKey = message as object;
    const cached =
      memoKey && typeof memoKey === 'object' ? sharedMessageMemo.get(memoKey) : undefined;
    if (cached !== undefined) {
      textTokens += cached;
      continue;
    }
    const tokens = countTokensSync({
      modelId: context.modelId,
      vendorId: context.vendorId,
      texts: [extractMessageText(message)],
      messageCount: 1,
    }).tokens;
    if (memoKey && typeof memoKey === 'object') {
      sharedMessageMemo.set(memoKey, tokens);
    }
    textTokens += tokens;
  }
  return textTokens + imageTokens;
}
