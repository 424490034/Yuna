/**
 * TranslationOverlayContext — 翻译覆盖层双 Provider 模式。
 *
 * - TranslationOverlaySetterProvider（写侧）：提供 setTranslationOverlay / clearTranslationOverlay，
 *   由 MessageMenubar 消费，向消息添加翻译覆盖。
 * - TranslationOverlayContext（读侧）：提供 translationMap，
 *   由 useV2RenderingPipeline 消费，将翻译内容合并为 data-translation parts。
 *
 * 对齐 cherry-studio TranslationOverlaySetter / TranslationOverlay 模式。
 */

import { createContext, useContext, useState, useMemo, useCallback } from 'react';
import type { ReactNode } from 'react';

// info 翻译内容
export interface TranslatedContent {
  // info 源文本
  sourceText: string;
  // info 翻译文本
  translatedText: string;
  // info 目标语言代码（如 "zh", "en"）
  targetLang: string;
}

// info 写侧上下文值（给 MessageMenubar 使用）
export interface TranslationOverlaySetterValue {
  // info 设置翻译覆盖
  setTranslationOverlay: (messageId: string, content: TranslatedContent) => void;
  // info 清除翻译覆盖
  clearTranslationOverlay: (messageId: string) => void;
}

// info 读侧上下文值（给渲染管线使用）
export interface TranslationOverlayValue {
  // info 翻译覆盖 Map（消息 ID → 翻译内容）
  translationMap: Map<string, TranslatedContent>;
}

// info 写侧 Context
const TranslationOverlaySetterReactContext = createContext<TranslationOverlaySetterValue | null>(null);

// info 读侧 Context
const TranslationOverlayReaderContext = createContext<TranslationOverlayValue | null>(null);

// info TranslationOverlaySetterProvider Props
interface TranslationOverlaySetterProviderProps {
  children: ReactNode;
}

/**
 * TranslationOverlaySetterProvider — 翻译覆盖写侧 Provider。
 *
 * 套装包裹 TranslationOverlayReaderContext（读侧），
 * 子组件可通过 useTranslationOverlay / useTranslationOverlaySetter 获取对应能力。
 */
export function TranslationOverlaySetterProvider({
  children,
}: TranslationOverlaySetterProviderProps): JSX.Element {
  // info 翻译覆盖 Map 状态
  const [translationMap, setTranslationMap] = useState<Map<string, TranslatedContent>>(new Map());

  // info 设置翻译覆盖
  const setTranslationOverlay = useCallback(
    (messageId: string, content: TranslatedContent) => {
      setTranslationMap((prev) => {
        const next = new Map(prev);
        next.set(messageId, content);
        return next;
      });
    },
    [],
  );

  // info 清除翻译覆盖
  const clearTranslationOverlay = useCallback((messageId: string) => {
    setTranslationMap((prev) => {
      const next = new Map(prev);
      next.delete(messageId);
      return next;
    });
  }, []);

  // info 写侧值（稳定引用）
  const setterValue = useMemo<TranslationOverlaySetterValue>(
    () => ({
      setTranslationOverlay,
      clearTranslationOverlay,
    }),
    [setTranslationOverlay, clearTranslationOverlay],
  );

  // info 读侧值（稳定引用）
  const readerValue = useMemo<TranslationOverlayValue>(
    () => ({ translationMap }),
    [translationMap],
  );

  return (
    <TranslationOverlaySetterReactContext.Provider value={setterValue}>
      <TranslationOverlayReaderContext.Provider value={readerValue}>
        {children}
      </TranslationOverlayReaderContext.Provider>
    </TranslationOverlaySetterReactContext.Provider>
  );
}

/**
 * useTranslationOverlay — 获取翻译覆盖（读侧）。
 *
 * 由渲染管线消费，获取 translationMap 用于合并翻译 parts。
 * 在 Provider 外部调用返回 null。
 */
export function useTranslationOverlay(): TranslationOverlayValue | null {
  return useContext(TranslationOverlayReaderContext);
}

/**
 * useTranslationOverlaySetter — 获取翻译覆盖设置器（写侧）。
 *
 * 由 MessageMenubar 消费，用于添加/清除翻译覆盖。
 * 在 Provider 外部调用返回 null。
 */
export function useTranslationOverlaySetter(): TranslationOverlaySetterValue | null {
  return useContext(TranslationOverlaySetterReactContext);
}