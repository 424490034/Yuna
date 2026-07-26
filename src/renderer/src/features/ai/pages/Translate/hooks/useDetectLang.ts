// info 语言检测 Hook
// info 封装 detectTextLanguage，提供稳定的回调与检测状态
import { useCallback, useEffect, useRef, useState } from 'react';
import { detectTextLanguage, isAbortError } from '../utils/translate';

// info 语言检测结果
export interface UseDetectLangResult {
  // info 检测中的语言代码（完成前为 null）
  detectedLanguage: string | null;
  // info 是否正在检测
  isDetecting: boolean;
  // info 错误信息（无可读错误时为 null）
  error: string | null;
  // info 触发检测（返回语言代码或 null）
  detect: (text: string) => Promise<string | null>;
  // info 重置状态
  reset: () => void;
}

// info useDetectLang：暴露稳定的 detect 函数与状态
export function useDetectLang(): UseDetectLangResult {
  const [detectedLanguage, setDetectedLanguage] = useState<string | null>(null);
  const [isDetecting, setIsDetecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // info 持有当前 AbortController，用于在重新检测或卸载时中止
  const controllerRef = useRef<AbortController | null>(null);

  // info 重置状态并中止进行中的检测
  const reset = useCallback(() => {
    controllerRef.current?.abort();
    controllerRef.current = null;
    setIsDetecting(false);
    setDetectedLanguage(null);
    setError(null);
  }, []);

  // info 触发语言检测
  // info 新调用会中止前一次进行中的检测，确保结果一致
  const detect = useCallback(async (text: string): Promise<string | null> => {
    const trimmed = text.trim();
    if (!trimmed) {
      setDetectedLanguage(null);
      return null;
    }

    // info 中止前一次进行中的检测
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;

    setIsDetecting(true);
    setError(null);

    try {
      const result = await detectTextLanguage(
        { text: trimmed },
        { signal: controller.signal },
      );
      // info 中止后的结果丢弃
      if (controller.signal.aborted) return null;
      const normalized = result || 'unknown';
      setDetectedLanguage(normalized);
      return normalized;
    } catch (err) {
      // info 用户主动中止，静默丢弃
      if (isAbortError(err) || controller.signal.aborted) {
        return null;
      }
      const message = err instanceof Error ? err.message : String(err);
      setError(message);
      return null;
    } finally {
      // info 仅当当前 controller 仍是本次调用时才清理状态
      if (controllerRef.current === controller) {
        controllerRef.current = null;
        setIsDetecting(false);
      }
    }
  }, []);

  // info 卸载时中止进行中的检测
  useEffect(() => {
    return () => {
      controllerRef.current?.abort();
      controllerRef.current = null;
    };
  }, []);

  return {
    detectedLanguage,
    isDetecting,
    error,
    detect,
    reset,
  };
}
