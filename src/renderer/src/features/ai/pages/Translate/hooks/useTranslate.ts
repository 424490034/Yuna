// info 翻译 Hook
// info 封装 translateText 调用，提供 isTranslating 状态、cancel、流式回调
import { useCallback, useEffect, useRef, useState } from 'react';
import { isAbortError, translateText } from '../utils/translate';

// info useTranslate 配置项
export interface UseTranslateOptions {
  // info 流式文本回调（累积文本、是否完成）
  onResponse?: (text: string, isComplete: boolean) => void;
  // info 是否在出错时显示 toast（保留扩展点，默认由调用方处理）
  showErrorToast?: boolean;
}

// info useTranslate 返回值
export interface UseTranslateResult {
  // info 当前翻译的目标语言代码
  targetLanguage: string;
  // info 设置目标语言
  setTargetLanguage: (lang: string) => void;
  // info 当前翻译的源语言代码（auto 表示自动检测）
  sourceLanguage: string;
  // info 设置源语言
  setSourceLanguage: (lang: string) => void;
  // info 是否正在翻译
  isTranslating: boolean;
  // info 错误信息（无可读错误时为 null）
  error: string | null;
  // info 触发翻译（返回译文或 undefined）
  translate: (text: string) => Promise<string | undefined>;
  // info 中止进行中的翻译
  cancel: () => void;
  // info 重置状态
  reset: () => void;
}

// info useTranslate：暴露稳定的 translate 函数与状态
export function useTranslate(options?: UseTranslateOptions): UseTranslateResult {
  const { onResponse } = options ?? {};

  const [sourceLanguage, setSourceLanguage] = useState<string>('auto');
  const [targetLanguage, setTargetLanguage] = useState<string>('en-us');
  const [isTranslating, setIsTranslating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // info 持有当前 AbortController，用于中止进行中的翻译
  const controllerRef = useRef<AbortController | null>(null);
  // info onResponse 回调的最新引用，避免闭包过期
  const onResponseRef = useRef(onResponse);
  useEffect(() => {
    onResponseRef.current = onResponse;
  });

  // info 中止进行中的翻译
  const cancel = useCallback(() => {
    controllerRef.current?.abort();
    controllerRef.current = null;
    setIsTranslating(false);
  }, []);

  // info 重置状态（同时取消进行中翻译）
  const reset = useCallback(() => {
    cancel();
    setError(null);
  }, [cancel]);

  // info 触发翻译
  // info 新调用会中止前一次进行中的翻译，确保结果一致
  const translate = useCallback(
    async (text: string): Promise<string | undefined> => {
      const trimmed = text.trim();
      if (!trimmed) return undefined;

      // info 中止前一次进行中的翻译
      controllerRef.current?.abort();
      const controller = new AbortController();
      controllerRef.current = controller;

      setIsTranslating(true);
      setError(null);

      // info 包装 onResponse：在调用方回调前过滤已中止的调用
      const guardedOnResponse = (accumulated: string, isComplete: boolean): void => {
        if (controller.signal.aborted) return;
        onResponseRef.current?.(accumulated, isComplete);
      };

      try {
        const result = await translateText(
          {
            text: trimmed,
            targetLanguage,
            sourceLanguage,
          },
          {
            signal: controller.signal,
            onResponse: guardedOnResponse,
          },
        );

        // info 中止后的结果丢弃
        if (controller.signal.aborted) return undefined;
        return result;
      } catch (err) {
        // info 用户主动中止，静默丢弃
        if (isAbortError(err) || controller.signal.aborted) {
          return undefined;
        }
        const message = err instanceof Error ? err.message : String(err);
        setError(message);
        return undefined;
      } finally {
        // info 仅当当前 controller 仍是本次调用时才清理状态
        if (controllerRef.current === controller) {
          controllerRef.current = null;
          setIsTranslating(false);
        }
      }
    },
    [sourceLanguage, targetLanguage],
  );

  // info 卸载时中止进行中的翻译
  useEffect(() => {
    return () => {
      controllerRef.current?.abort();
      controllerRef.current = null;
    };
  }, []);

  return {
    targetLanguage,
    setTargetLanguage,
    sourceLanguage,
    setSourceLanguage,
    isTranslating,
    error,
    translate,
    cancel,
    reset,
  };
}
