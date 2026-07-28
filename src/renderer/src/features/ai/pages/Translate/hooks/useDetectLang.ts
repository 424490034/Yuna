// info 语言检测 Hook
// info 支持两种检测方法：
// info 1) 离线字符范围检测 — 基于 Unicode 字符范围快速判断常见语言
// info 2) LLM 检测 — 通过后端翻译服务的 detectLanguage 方法
// info auto 模式：短文本用 LLM，长文本先离线检测，失败回退 LLM
import { useCallback, useRef, useState } from 'react';
import { detectLanguageByRange } from '../utils/language';

// info 检测结果
interface DetectResult {
  // info 检测到的语言代码
  language: string | null;
  // info 是否正在检测
  isDetecting: boolean;
  // info 检测方法
  method: 'range' | 'llm' | null;
}

// info 检测方法类型
type DetectionMethod = 'range' | 'llm' | 'auto';

// info useDetectLang 返回值
interface UseDetectLangReturn {
  // info 检测语言
  detect: (text: string, modelId?: string) => Promise<string | null>;
  // info 检测到的语言代码
  detectedLanguage: string | null;
  // info 是否正在检测
  isDetecting: boolean;
  // info 重置检测状态
  reset: () => void;
}

// info 简单的 token 计数（英文按空格分词，中文按字符计数）
function countTokens(text: string): number {
  let count = 0;
  let inWord = false;
  for (const char of text) {
    if (char === ' ' || char === '\n' || char === '\t') {
      if (inWord) {
        count++;
        inWord = false;
      }
    } else {
      inWord = true;
      // info 中文字符每个算一个 token
      const code = char.charCodeAt(0);
      if (code >= 0x4e00 && code <= 0x9fff) {
        count++;
      }
    }
  }
  if (inWord) count++;
  return count;
}

// info 调用后端语言检测
async function detectWithLLM(
  text: string,
  modelId?: string,
  signal?: AbortSignal,
): Promise<string | null> {
  try {
    const port = (window as any).__electronApi?.getServePort?.() ?? 13114;
    const { NodeIPCServerUrl } = await import('../../../../../consts/request');

    const response = await fetch(
      `http://localhost:${port}/api${NodeIPCServerUrl.AppAITranslate}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: text.length > 500 ? text.slice(0, 500) : text,
          targetLanguage: 'en-us',
          sourceLanguage: 'auto',
          modelId,
          detectOnly: true,
        }),
        signal,
      },
    );

    if (!response.ok) return null;

    // info LLM 检测通过 translate 服务中转，直接返回结果
    // info 实际检测由后端 TranslateService.detectLanguage 处理
    const result = await response.text().catch(() => '');
    return result || null;
  } catch {
    return null;
  }
}

// info 创建 AbortController 管理
function createAbortController(): AbortController {
  return new AbortController();
}

// info 语言检测 Hook
export function useDetectLang(options?: { method?: DetectionMethod }): UseDetectLangReturn {
  const method = options?.method ?? 'auto';
  const [detectedLanguage, setDetectedLanguage] = useState<string | null>(null);
  const [isDetecting, setIsDetecting] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  // info 检测语言
  const detect = useCallback(
    async (text: string, modelId?: string): Promise<string | null> => {
      if (!text.trim()) return null;

      // info 取消上一次检测
      abortRef.current?.abort();
      const abortController = createAbortController();
      abortRef.current = abortController;

      setIsDetecting(true);

      try {
        const tokenCount = countTokens(text);
        const useRange = method === 'range' || (method === 'auto' && tokenCount > 100);

        if (useRange) {
          // info 离线字符范围检测
          const rangeResult = detectLanguageByRange(text);
          if (rangeResult) {
            setDetectedLanguage(rangeResult);
            setIsDetecting(false);
            return rangeResult;
          }

          // info 离线检测失败，回退 LLM
          if (method === 'auto') {
            const llmResult = await detectWithLLM(text, modelId, abortController.signal);
            if (llmResult) {
              setDetectedLanguage(llmResult);
              setIsDetecting(false);
              return llmResult;
            }
          }
        } else {
          // info 直接 LLM 检测
          const llmResult = await detectWithLLM(text, modelId, abortController.signal);
          if (llmResult) {
            setDetectedLanguage(llmResult);
            setIsDetecting(false);
            return llmResult;
          }
        }

        setDetectedLanguage(null);
        return null;
      } catch {
        setDetectedLanguage(null);
        return null;
      } finally {
        setIsDetecting(false);
      }
    },
    [method],
  );

  // info 重置检测状态
  const reset = useCallback(() => {
    abortRef.current?.abort();
    setDetectedLanguage(null);
    setIsDetecting(false);
  }, []);

  return {
    detect,
    detectedLanguage,
    isDetecting,
    reset,
  };
}