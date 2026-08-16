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

  // info 当前正在构建的事件（提升到 pull 之外，跨 chunk 保留状态）
  // info 修复：TCP 分片导致同一事件跨多个 reader.read() 时，原实现丢失中间状态
  let currentEvent: SSEEvent = {};
  // info 未以空行结尾的残行缓冲（跨 chunk 拼接）
  let pendingLine = '';

  // info 处理单行 SSE 字段，返回 true 表示遇到事件结束空行
  function processLine(
    line: string,
    enqueue: (chunk: UIMessageChunk) => void,
  ): boolean {
    // info 空行表示事件结束，处理累积的事件
    if (line.trim() === '') {
      if (currentEvent.data) {
        try {
          const chunk = JSON.parse(currentEvent.data) as UIMessageChunk;
          enqueue(chunk);
        } catch {
          // info JSON 解析失败，跳过 malformed 数据
        }
        currentEvent = {};
      }
      return true;
    }

    if (line.startsWith(':')) {
      // info SSE 注释行，跳过
      return false;
    }

    // info 解析 field:value
    const colonIndex = line.indexOf(':');
    if (colonIndex === -1) {
      return false;
    }

    const field = line.slice(0, colonIndex).trim();
    // info value 可能前导空格，按 SSE 规范去掉第一个空格
    let value = line.slice(colonIndex + 1);
    if (value.startsWith(' ')) {
      value = value.slice(1);
    }
    // info 剥离 CRLF 行尾 \r（SSE 规范允许 \r\n 作为行结束符）
    if (value.endsWith('\r')) {
      value = value.slice(0, -1);
    }

    switch (field) {
      case 'data':
        // info 同一事件的多行 data 按 SSE 规范以 \n 拼接
        currentEvent.data = currentEvent.data
          ? `${currentEvent.data}\n${value}`
          : value;
        break;
      case 'event':
        currentEvent.event = value;
        break;
      case 'id':
        currentEvent.id = value;
        break;
    }
    return false;
  }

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
          // info flush 尾部未以空行结尾的残行
          if (pendingLine) {
            processLine(pendingLine, (c) => controller.enqueue(c));
            pendingLine = '';
          }
          // info flush 最后一个未结束事件（服务端可能无尾部空行）
          if (currentEvent.data) {
            try {
              const chunk = JSON.parse(currentEvent.data) as UIMessageChunk;
              controller.enqueue(chunk);
            } catch {
              // info JSON 解析失败，跳过 malformed 数据
            }
            currentEvent = {};
          }
          controller.close();
          return;
        }

        // info 解码文本并按 SSE 格式分行
        const text = decoder.decode(value, { stream: true });
        const lines = text.split('\n');

        // info 将上一个 chunk 的残行与本 chunk 首行拼接
        if (pendingLine) {
          lines[0] = pendingLine + lines[0];
          pendingLine = '';
        }

        for (const line of lines) {
          // info 最后一行可能是不完整的（跨 chunk 边界），先缓冲
          if (line === lines[lines.length - 1] && !text.endsWith('\n')) {
            pendingLine = line;
            continue;
          }
          processLine(line, (c) => controller.enqueue(c));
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
