// info EventSourceStream — 将 fetch Response.body 解析为 ReadableStream<UIMessageChunk>
import type { UIMessageChunk } from 'ai';

// info SSE 行解析结果
interface SSEEvent {
  // info 事件类型
  event?: string;
  // info 数据内容
  data?: string;
  // info 事件 ID
  id?: string;
}

// info 将 SSE 文本流转换为 UIMessageChunk 可读流
export function parseSSEStream(
  readable: ReadableStream<Uint8Array>,
  abortSignal?: AbortSignal,
): ReadableStream<UIMessageChunk> {
  // info 文本解码器
  const decoder = new TextDecoder();
  // info 流读取器
  const reader = readable.getReader();

  return new ReadableStream<UIMessageChunk>({
    async pull(controller) {
      // info 检查中止信号
      if (abortSignal?.aborted) {
        controller.close();
        return;
      }

      try {
        // info 读取下一块
        const { done, value } = await reader.read();
        if (done) {
          controller.close();
          return;
        }

        // info 解码文本并按 SSE 格式分行
        const text = decoder.decode(value, { stream: true });
        const lines = text.split('\n');

        // info 当前正在构建的事件
        let currentEvent: SSEEvent = {};

        for (const line of lines) {
          // info 跳过空行和注释
          if (line.trim() === '') {
            // info 空行表示事件结束，处理累积的事件
            if (currentEvent.data) {
              try {
                const chunk = JSON.parse(currentEvent.data) as UIMessageChunk;
                controller.enqueue(chunk);
              } catch {
                // info JSON 解析失败，跳过 malformed 数据
              }
              currentEvent = {};
            }
            continue;
          }

          if (line.startsWith(':')) {
            // info SSE 注释行，跳过
            continue;
          }

          // info 解析 field:value
          const colonIndex = line.indexOf(':');
          if (colonIndex === -1) {
            continue;
          }

          const field = line.slice(0, colonIndex).trim();
          // info value 可能前导空格，按 SSE 规范去掉第一个空格
          let value = line.slice(colonIndex + 1);
          if (value.startsWith(' ')) {
            value = value.slice(1);
          }

          switch (field) {
            case 'data':
              currentEvent.data = (currentEvent.data ?? '') + value;
              break;
            case 'event':
              currentEvent.event = value;
              break;
            case 'id':
              currentEvent.id = value;
              break;
          }
        }
      } catch (error) {
        // info 流读取错误
        controller.error(error);
      }
    },

    cancel() {
      // info 取消读取时释放 reader
      reader.cancel().catch(() => {
        // info 静默忽略 cancel 错误
      });
    },
  });
}
