import { useState, useCallback, useRef } from 'react';
import { useAIKKModelNext, useAIKKModelCurrent } from '../../../../../apis/ai/aiKK';
import type { ModelInfo } from '../../../../../apis/ai/aiKK';

/** 模型切换 Hook - 封装模型切换逻辑 + 闪变动画 */
export function useModelSwitch(
  /** 精灵球 DOM 引用 */
  orbRef: React.RefObject<HTMLDivElement | null>,
  /** 心情变更回调 */
  onMoodChange: (mood: 'thinking' | 'happy' | 'idle') => void,
) {
  /** 当前模型 */
  const [currentModel, setCurrentModel] = useState<ModelInfo | null>(null);
  /** 模型切换请求 */
  const [, modelNextFetch] = useAIKKModelNext();
  /** 模型当前请求 */
  const [, modelCurrentFetch] = useAIKKModelCurrent();
  /** 闪变动画定时器 */
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** 心情变更回调引用 - 避免闭包陷阱 */
  const onMoodChangeRef = useRef(onMoodChange);
  onMoodChangeRef.current = onMoodChange;

  /** 初始化获取当前模型 */
  const initCurrentModel = useCallback(async () => {
    try {
      /** 发起当前模型请求，从 AxiosResponse.data 获取实际数据 */
      const response = await modelCurrentFetch();
      if (response?.data?.model) {
        setCurrentModel(response.data.model);
      }
    } catch {
      /* 忽略初始化错误 */
    }
  }, [modelCurrentFetch]);

  /** 模型切换闪变动画 */
  const flashModelSwitch = useCallback((color: string) => {
    if (!orbRef.current) return;

    /** 清理上一次闪变定时器 */
    if (flashTimerRef.current) {
      clearTimeout(flashTimerRef.current);
    }

    /** 应用闪变效果 */
    orbRef.current.style.transition = 'filter 0.15s';
    orbRef.current.style.filter = `brightness(1.5) drop-shadow(0 0 15px ${color})`;

    flashTimerRef.current = setTimeout(() => {
      /** 恢复默认样式 */
      if (orbRef.current) {
        orbRef.current.style.filter = '';
        orbRef.current.style.transition = '';
      }
      flashTimerRef.current = null;
    }, 400);
  }, [orbRef]);

  /** 切换到下一个模型 */
  const switchToNext = useCallback(async () => {
    /** 标记为思考中 */
    onMoodChangeRef.current('thinking');
    try {
      /** 发起切换请求，从 AxiosResponse.data 获取实际数据 */
      const response = await modelNextFetch();
      if (response?.data?.model) {
        setCurrentModel(response.data.model);
        flashModelSwitch(response.data.model.color);
        /** 切换成功，短暂开心 */
        onMoodChangeRef.current('happy');
        setTimeout(() => onMoodChangeRef.current('idle'), 2000);
      } else {
        /** 无模型信息，回到空闲 */
        onMoodChangeRef.current('idle');
      }
    } catch {
      /** 切换失败，回到空闲 */
      onMoodChangeRef.current('idle');
    }
  }, [modelNextFetch, flashModelSwitch]);

  /** 更新当前模型（从 IPC 推送或初始化获取） */
  const updateCurrentModel = useCallback((model: ModelInfo) => {
    setCurrentModel(model);
  }, []);

  return {
    currentModel,
    initCurrentModel,
    switchToNext,
    updateCurrentModel,
    flashModelSwitch,
  };
}
