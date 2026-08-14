import { useState, useCallback, useRef, useEffect } from 'react';

// info SSE 事件类型（与 AI server 返回事件一致）
export interface StreamEvent {
  // info 事件类型
  type: 'text-delta' | 'think' | 'tool-call' | 'tool-result' | 'done' | 'error';
  // info 文本内容（text-delta/think 事件）
  content?: string;
  // info 工具名称（tool-call/tool-result 事件）
  toolName?: string;
  // info 工具参数（tool-call 事件）
  args?: Record<string, unknown>;
  // info 工具返回结果（tool-result 事件）
  result?: unknown;
  // info 对话完成原因（done 事件）
  finishReason?: string;
  // info 错误消息（error 事件）
  message?: string;
  // info 错误码（error 事件）
  code?: string;
}

// info useStreamEvents 状态
interface StreamState {
  // info 累积的文本内容
  text: string;
  // info 思考/推理内容
  think: string;
  // info 工具调用记录
  toolCalls: Array<{
    toolName: string;
    args: Record<string, unknown>;
    result?: unknown;
  }>;
  // info 是否正在流式输出
  isStreaming: boolean;
  // info 是否已完成
  isDone: boolean;
  // info 是否出错
  isError: boolean;
  // info 错误信息
  error?: string;
  // info 完成原因
  finishReason?: string;
}

// info 流式事件消费配置
interface UseStreamEventsConfig {
  // info 事件间的模拟延迟（毫秒），用于模拟流式效果
  delay?: number;
}

// info useStreamEvents 返回值
interface UseStreamEventsResult extends StreamState {
  // info 开始消费事件列表
  startConsuming: (events: StreamEvent[]) => void;
  // info 停止消费
  stopConsuming: () => void;
  // info 重置状态
  reset: () => void;
}

// info 默认状态
const DEFAULT_STATE: StreamState = {
  text: '',
  think: '',
  toolCalls: [],
  isStreaming: false,
  isDone: false,
  isError: false,
};

// info 流式事件消费 Hook
// info 将服务端返回的事件数组逐条消费，模拟流式输出效果
export function useStreamEvents(
  config?: UseStreamEventsConfig,
): UseStreamEventsResult {
  const [state, setState] = useState<StreamState>(DEFAULT_STATE);
  const delayMs = config?.delay ?? 16;
  const cancelRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // info 逐条消费事件
  const startConsuming = useCallback(
    (events: StreamEvent[]) => {
      // info 重置状态
      cancelRef.current = false;
      setState({
        ...DEFAULT_STATE,
        isStreaming: true,
      });

      let index = 0;

      const processNext = () => {
        if (cancelRef.current || index >= events.length) {
          if (!cancelRef.current && index >= events.length) {
            setState((prev) => ({ ...prev, isStreaming: false }));
          }
          return;
        }

        const event = events[index];
        index++;

        setState((prev) => {
          switch (event.type) {
            case 'text-delta':
              return {
                ...prev,
                text: prev.text + (event.content ?? ''),
              };

            case 'think':
              return {
                ...prev,
                think: prev.think + (event.content ?? ''),
              };

            case 'tool-call':
              return {
                ...prev,
                toolCalls: [
                  ...prev.toolCalls,
                  {
                    toolName: event.toolName ?? '',
                    args: event.args ?? {},
                  },
                ],
              };

            case 'tool-result':
              return {
                ...prev,
                toolCalls: (() => {
                  // info 按 toolName 匹配最后一个同名工具调用，避免结果挂错工具
                  const targetIndex = event.toolName
                    ? prev.toolCalls
                        .map((tc) => tc.toolName)
                        .lastIndexOf(event.toolName)
                    : prev.toolCalls.length - 1;
                  // info 未找到匹配的工具调用时保持原状
                  if (targetIndex === -1) return prev.toolCalls;
                  return prev.toolCalls.map((tc, i) =>
                    i === targetIndex
                      ? { ...tc, result: event.result }
                      : tc,
                  );
                })(),
              };

            case 'done':
              return {
                ...prev,
                isStreaming: false,
                isDone: true,
                finishReason: event.finishReason,
              };

            case 'error':
              return {
                ...prev,
                isStreaming: false,
                isError: true,
                error: event.message,
              };

            default:
              return prev;
          }
        });

        // info 继续处理下一个事件
        timerRef.current = setTimeout(processNext, delayMs);
      };

      processNext();
    },
    [delayMs],
  );

  // info 停止消费
  const stopConsuming = useCallback(() => {
    cancelRef.current = true;
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setState((prev) => ({ ...prev, isStreaming: false }));
  }, []);

  // info 重置状态
  const reset = useCallback(() => {
    cancelRef.current = true;
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setState(DEFAULT_STATE);
  }, []);

  // info 组件卸载时清理
  useEffect(() => {
    return () => {
      cancelRef.current = true;
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  return {
    ...state,
    startConsuming,
    stopConsuming,
    reset,
  };
}
