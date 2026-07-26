// info 翻译持久化后端
// info 提供翻译结果的内存缓存，支持按消息/语言查询和清除
// info 翻译结果以 data-translation part 形式注入到消息中

import { aiLogger } from '../../../logger';
import type { PersistentMessage, PersistentMessagePart } from './types';

const logger = aiLogger;

// info 翻译缓存条目
export interface TranslationEntry {
  // info 消息 part ID
  messagePartId: string;
  // info 目标语言代码
  targetLang: string;
  // info 源文本
  sourceText: string;
  // info 翻译后的文本
  translatedText: string;
  // info 创建时间戳
  createdAt: number;
}

// info 翻译持久化后端
// info 维护 messagePartId + targetLang 到翻译条目的内存缓存
// info 支持按消息、语言维度查询和清除
export class TranslationBackend {
  // info 翻译缓存 Map（key = messagePartId::targetLang）
  private readonly cache: Map<string, TranslationEntry> = new Map();

  // info 生成缓存 key
  // info 使用 :: 作为分隔符避免 messagePartId 中可能出现的冒号冲突
  private makeKey(messagePartId: string, targetLang: string): string {
    return `${messagePartId}::${targetLang}`;
  }

  // info 存储翻译
  // info 相同 messagePartId + targetLang 的翻译会覆盖旧条目
  storeTranslation(
    messagePartId: string,
    targetLang: string,
    sourceText: string,
    translatedText: string,
  ): void {
    const entry: TranslationEntry = {
      messagePartId,
      targetLang,
      sourceText,
      translatedText,
      createdAt: Date.now(),
    };

    this.cache.set(this.makeKey(messagePartId, targetLang), entry);

    logger.info('[TranslationBackend] 翻译已缓存', {
      messagePartId,
      targetLang,
      sourceLength: sourceText.length,
      translatedLength: translatedText.length,
    });
  }

  // info 获取缓存的翻译
  // info 返回 undefined 表示无缓存
  getTranslation(
    messagePartId: string,
    targetLang: string,
  ): TranslationEntry | undefined {
    return this.cache.get(this.makeKey(messagePartId, targetLang));
  }

  // info 检查是否有缓存
  hasTranslation(messagePartId: string, targetLang: string): boolean {
    return this.cache.has(this.makeKey(messagePartId, targetLang));
  }

  // info 清除翻译
  // info 无参数：清除所有翻译
  // info 仅 messagePartId：清除该消息的所有语言翻译
  // info messagePartId + targetLang：清除特定翻译
  clearTranslation(messagePartId?: string, targetLang?: string): void {
    if (!messagePartId) {
      const cleared = this.cache.size;
      this.cache.clear();

      if (cleared > 0) {
        logger.info('[TranslationBackend] 已清除所有翻译缓存', { cleared });
      }
      return;
    }

    if (!targetLang) {
      // info 清除该消息的所有语言翻译
      let cleared = 0;
      for (const [key, entry] of this.cache) {
        if (entry.messagePartId === messagePartId) {
          this.cache.delete(key);
          cleared++;
        }
      }

      if (cleared > 0) {
        logger.info('[TranslationBackend] 已清除消息的所有语言翻译', {
          messagePartId,
          cleared,
        });
      }
      return;
    }

    // info 清除特定翻译
    const key = this.makeKey(messagePartId, targetLang);
    if (this.cache.delete(key)) {
      logger.info('[TranslationBackend] 已清除特定翻译', {
        messagePartId,
        targetLang,
      });
    }
  }

  // info 获取消息的所有语言翻译
  // info 返回该消息所有已缓存的语言翻译条目，无翻译时返回空数组
  getTranslationsForMessage(messagePartId: string): TranslationEntry[] {
    const entries: TranslationEntry[] = [];
    for (const entry of this.cache.values()) {
      if (entry.messagePartId === messagePartId) {
        entries.push(entry);
      }
    }
    return entries;
  }

  // info 获取已缓存的所有目标语言（去重）
  // info 返回所有出现过目标语言的唯一列表
  getSupportedLanguages(): string[] {
    const langs = new Set<string>();
    for (const entry of this.cache.values()) {
      langs.add(entry.targetLang);
    }
    return Array.from(langs);
  }

  // info 将翻译以 data-translation part 形式注入到消息中
  // info 替换消息中已有的 data-translation part，保留其他 part 不变
  // info 无缓存翻译时原样返回消息
  injectTranslationPart(
    message: PersistentMessage,
    messagePartId: string,
    targetLang: string,
    sourceLanguage?: string,
  ): PersistentMessage {
    const entry = this.getTranslation(messagePartId, targetLang);
    if (!entry) {
      return message;
    }

    const existingParts = message.parts ?? [];
    // info 移除已有的 data-translation part，避免重复
    const baseParts = existingParts.filter((p) => p.type !== 'data-translation');

    // info 构建新的 data-translation part
    const translationPart: PersistentMessagePart = {
      type: 'data-translation',
      sourceText: entry.sourceText,
      translatedText: entry.translatedText,
      targetLanguage: entry.targetLang,
      ...(sourceLanguage !== undefined && { sourceLanguage }),
    };

    return {
      ...message,
      parts: [...baseParts, translationPart],
    };
  }
}
