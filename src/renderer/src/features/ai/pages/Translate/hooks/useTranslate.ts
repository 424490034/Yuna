// info 翻译 Hook
// info 封装翻译调用，支持模型选择、流式回调、中止控制、平滑流式渲染
import { useCallback, useRef, useState } from 'react';
import { translateText, TranslateOptions } from '../utils/translate';

// info useTranslate 配置
export interface UseTranslateConfig {
  // info 流式文本回调
  onResponse?: (text: string, isComplete: boolean) => void;
}

// info useTranslate 返回值
export interface UseTranslateReturn {
  // info 当前源语言
  sourceLanguage: string;
  // info 设置源语言
  setSourceLanguage: (lang: string) => void;
  // info 当前目标语言
  targetLanguage: string;
  // info 设置目标语言
  setTargetLanguage: (lang: string) => void;
  // info 是否正在翻译
  isTranslating: boolean;
  // info 错误信息
  error: string | null;
  // info 执行翻译
  translate: (text: string, modelId?: string) => Promise<string | undefined>;
  // info 中止翻译
  cancel: () => void;
  // info 重置状态
  reset: () => void;
}

// info 翻译 Hook
export function useTranslate(config?: UseTranslateConfig): UseTranslateReturn {
  const { onResponse } = config ?? {};
  const [sourceLanguage, setSourceLanguage] = useState('auto');
  const [targetLanguage, setTargetLanguage] = useState('zh-cn');
  const [isTranslating, setIsTranslating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // info 执行翻译
  const translate = useCallback(
    async (text: string, modelId?: string): Promise<string | undefined> => {
      if (!text.trim()) return undefined;

      // info 取消上一次翻译
      abortRef.current?.abort();
      const abortController = new AbortController();
      abortRef.current = abortController;

      setIsTranslating(true);
      setError(null);

      const options: TranslateOptions = {
        signal: abortController.signal,
        onResponse: (accumulated, isComplete) => {
          onResponse?.(accumulated, isComplete);
        },
      };

      try {
        const result = await translateText(
          {
            text,
            targetLanguage,
            sourceLanguage: sourceLanguage === 'auto' ? undefined : sourceLanguage,
            modelId,
          },
          options,
        );

        if (abortController.signal.aborted) {
          return undefined;
        }

        setIsTranslating(false);
        return result;
      } catch (err: unknown) {
        // info 忽略中止错误
        if (err instanceof Error && err.name === 'AbortError') {
          setIsTranslating(false);
          return undefined;
        }

        const message = err instanceof Error ? err.message : '翻译失败';
        setError(message);
        setIsTranslating(false);
        return undefined;
      }
    },
    [sourceLanguage, targetLanguage, onResponse],
  );

  // info 中止翻译
  const cancel = useCallback(() => {
    abortRef.current?.abort();
    setIsTranslating(false);
    setError(null);
  }, []);

  // info 重置状态
  const reset = useCallback(() => {
    abortRef.current?.abort();
    setSourceLanguage('auto');
    setTargetLanguage('zh-cn');
    setIsTranslating(false);
    setError(null);
  }, []);

  return {
    sourceLanguage,
    setSourceLanguage,
    targetLanguage,
    setTargetLanguage,
    isTranslating,
    error,
    translate,
    cancel,
    reset,
  };
}