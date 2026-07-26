// info 流式管道循环 - 共享的 chunk 管道原语
// info 驱动 ReadableStream<UIMessageChunk>，通过 onChunk 广播每个 chunk
// info 并发运行 AI SDK 的 readUIMessageStream 累积最终消息快照
// info 参考 cherry-studio 的 pipeStreamLoop 实现，适配 yuan-platform 类型系统

import { readUIMessageStream, type UIMessageChunk, type UIMessage } from 'ai';

// info 管道循环选项
export interface PipeStreamLoopOptions<TMessage extends UIMessage> {
  // info 每个 chunk 的回调（broadcast 路径，同步调用）
  onChunk: (chunk: UIMessageChunk) => void;
  // info 累积器种子消息（可选）
  // info continue-conversation 场景需要传入已有消息让累积器恢复
  accumulatorSeed?: TMessage;
  // info 每次快照更新回调（可选，用于流式中获取 finalMessage）
  onAccumulatedSnapshot?: (msg: TMessage) => void;
}

// info 管道循环结果
export interface PipeStreamLoopResult<TMessage extends UIMessage> {
  // info 累积的最终消息（accumulator 完成后填充）
  finalMessage?: TMessage;
  // info 首个 in-stream error chunk 的错误文本（undefined 表示无错误 chunk）
  streamErrorText?: string;
  // info broadcast 循环或 pre-stream 设置阶段抛出的错误
  // info 包装为对象，保持 undefined 与"无错误"的可区分性
  threw?: { error: unknown };
  // info broadcast 循环完成时间戳（在 accumulator drain 之前捕获）
  // info 调用方据此跟踪 provider 端完成时间，不被 accumulator 延迟膨胀
  broadcastCompletedAt: number;
}

// info 流式管道循环主函数
// info 契约：
// info   1. 永不抛出 - 设置/广播错误返回为 threw；in-stream error chunk 捕获为 streamErrorText
// info   2. signal 仅取消 broadcast reader - accumulator 通过 Agent.stream 自然 drain
// info      （直接取消 accumulator reader 会与 AI SDK 的 controller.close() 竞态）
// info   3. accumulator 错误被吞掉 - broadcast 路径拥有终态状态权威
// info   4. broadcastCompletedAt 在 accumulator drain 之前捕获，避免膨胀完成时间
export async function pipeStreamLoop<TMessage extends UIMessage>(
  stream: ReadableStream<UIMessageChunk>,
  signal: AbortSignal,
  options: PipeStreamLoopOptions<TMessage>,
): Promise<PipeStreamLoopResult<TMessage>> {
  // info 分流为 broadcast 和 accumulator 两个独立消费者
  const [forBroadcast, forAccum] = stream.tee();

  // info 累积器：异步运行，更新 finalMessage 快照
  let finalMessage: TMessage | undefined;
  const accumulator = runAccumulator<TMessage>(
    forAccum,
    options.accumulatorSeed,
    (msg: TMessage) => {
      finalMessage = msg;
      options.onAccumulatedSnapshot?.(msg);
    },
  ).catch(() => {
    // info accumulator 失败非致命 - broadcast 路径拥有终态状态权威
  });

  // info broadcast reader：驱动 onChunk 回调
  const broadcastReader = forBroadcast.getReader();

  // info abort 处理：仅取消 broadcast reader，不触碰 accumulator
  const onAbort = () => {
    void broadcastReader.cancel(signal.reason).catch(() => {
      // info 取消失败静默处理 - 流可能已自然结束
    });
  };
  if (signal.aborted) onAbort();
  else signal.addEventListener('abort', onAbort, { once: true });

  // info 状态变量
  let streamErrorText: string | undefined;
  let threw: { error: unknown } | undefined;
  let broadcastCompletedAt: number;

  try {
    // info broadcast 循环：逐个读取 chunk 并回调
    // eslint-disable-next-line no-constant-condition
    while (true) {
      const { done, value } = await broadcastReader.read();
      if (done) break;
      // info 捕获首个 error chunk 的错误文本（后续 error 不覆盖）
      if (value.type === 'error') {
        const errorText = (value as { errorText?: string }).errorText;
        if (errorText && streamErrorText === undefined) {
          streamErrorText = errorText;
        }
      }
      options.onChunk(value);
    }
    broadcastCompletedAt = performance.now();
  } catch (error) {
    // info broadcast 循环抛出 - 包装为 threw，不向上传播
    threw = { error };
    broadcastCompletedAt = performance.now();
  } finally {
    // info 清理：移除 abort 监听器 + 释放 reader 锁
    signal.removeEventListener('abort', onAbort);
    broadcastReader.releaseLock();
  }

  // info 等待 accumulator 完成（已 catch，不会抛出）
  await accumulator;

  return { finalMessage, streamErrorText, threw, broadcastCompletedAt };
}

// info 累积器运行函数 - 使用 AI SDK 的 readUIMessageStream 累积消息快照
// info 每个 UIMessage 快照通过 onSnapshot 回调通知调用方
async function runAccumulator<TMessage extends UIMessage>(
  chunkStream: ReadableStream<UIMessageChunk>,
  seed: TMessage | undefined,
  onSnapshot: (msg: TMessage) => void,
): Promise<void> {
  // info readUIMessageStream 将 chunk 流转换为 UIMessage 流
  // info 泛型参数 TMessage 允许调用方使用自定义 UIMessage 子类型
  const uiStream = readUIMessageStream<TMessage>({
    stream: chunkStream,
    message: seed,
  });
  const reader = uiStream.getReader();
  try {
    // eslint-disable-next-line no-constant-condition
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        onSnapshot(value);
      }
    }
  } finally {
    reader.releaseLock();
  }
}
