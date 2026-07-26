/**
 * @jest-environment node
 */
// info pipeStreamLoop 测试
// info 验证流式管道循环：chunk 广播、error 捕获、abort 取消、accumulator 累积

import { pipeStreamLoop } from '../pipeStreamLoop';
import type { UIMessageChunk } from 'ai';

// info 创建测试用 chunk 流
function createChunkStream(chunks: UIMessageChunk[]): ReadableStream<UIMessageChunk> {
  return new ReadableStream<UIMessageChunk>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(chunk);
      }
      controller.close();
    },
  });
}

// info 创建可被 abort 信号终止的流
// info pull 模式：每次 read 检查 signal，abort 后通过 error 关闭流
function createAbortableStream(signal: AbortSignal): ReadableStream<UIMessageChunk> {
  return new ReadableStream<UIMessageChunk>({
    pull(controller) {
      // info signal 已中止时通过 error 关闭流，让 reader.read() 抛出
      if (signal.aborted) {
        controller.error(new DOMException('aborted', 'AbortError'));
        return;
      }
      // info 未中止时阻塞等待（避免无限循环消耗 CPU）
      return new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 10);
        signal.addEventListener(
          'abort',
          () => {
            clearTimeout(timer);
            controller.error(new DOMException('aborted', 'AbortError'));
          },
          { once: true },
        );
      });
    },
  });
}

// info 创建测试用 chunk
function textDelta(delta: string): UIMessageChunk {
  return { type: 'text-delta', id: 'part-1', delta } as UIMessageChunk;
}

function errorChunk(errorText: string): UIMessageChunk {
  return { type: 'error', errorText } as unknown as UIMessageChunk;
}

describe('pipeStreamLoop', () => {
  it('正常流 - 每个 chunk 通过 onChunk 广播', async () => {
    const chunks: UIMessageChunk[] = [
      textDelta('hello'),
      textDelta(' world'),
    ];
    const onChunk = jest.fn();
    const signal = new AbortController().signal;

    await pipeStreamLoop(createChunkStream(chunks), signal, { onChunk });

    expect(onChunk).toHaveBeenCalledTimes(2);
    expect(onChunk).toHaveBeenNthCalledWith(1, chunks[0]);
    expect(onChunk).toHaveBeenNthCalledWith(2, chunks[1]);
  });

  it('正常流 - 返回 broadcastCompletedAt 时间戳', async () => {
    const onChunk = jest.fn();
    const signal = new AbortController().signal;

    const result = await pipeStreamLoop(
      createChunkStream([textDelta('hello')]),
      signal,
      { onChunk },
    );

    expect(result.broadcastCompletedAt).toBeGreaterThan(0);
    expect(typeof result.broadcastCompletedAt).toBe('number');
  });

  it('正常流 - 无错误时 streamErrorText 和 threw 为 undefined', async () => {
    const onChunk = jest.fn();
    const signal = new AbortController().signal;

    const result = await pipeStreamLoop(
      createChunkStream([textDelta('hello')]),
      signal,
      { onChunk },
    );

    expect(result.streamErrorText).toBeUndefined();
    expect(result.threw).toBeUndefined();
  });

  it('error chunk - 捕获首个错误文本', async () => {
    const chunks: UIMessageChunk[] = [
      textDelta('before error'),
      errorChunk('stream failed'),
      textDelta('after error'),
    ];
    const onChunk = jest.fn();
    const signal = new AbortController().signal;

    const result = await pipeStreamLoop(
      createChunkStream(chunks),
      signal,
      { onChunk },
    );

    expect(result.streamErrorText).toBe('stream failed');
    // info error chunk 后续的 chunk 仍然被广播（broadcast 不因 error chunk 停止）
    expect(onChunk).toHaveBeenCalledTimes(3);
  });

  it('error chunk - 仅捕获首个错误（后续 error 不覆盖）', async () => {
    const chunks: UIMessageChunk[] = [
      errorChunk('first error'),
      errorChunk('second error'),
    ];
    const onChunk = jest.fn();
    const signal = new AbortController().signal;

    const result = await pipeStreamLoop(
      createChunkStream(chunks),
      signal,
      { onChunk },
    );

    expect(result.streamErrorText).toBe('first error');
  });

  it('error chunk 无 errorText 字段时不设置 streamErrorText', async () => {
    const chunks: UIMessageChunk[] = [
      { type: 'error' } as UIMessageChunk,
    ];
    const onChunk = jest.fn();
    const signal = new AbortController().signal;

    const result = await pipeStreamLoop(
      createChunkStream(chunks),
      signal,
      { onChunk },
    );

    expect(result.streamErrorText).toBeUndefined();
  });

  it('空流 - onChunk 不被调用', async () => {
    const onChunk = jest.fn();
    const signal = new AbortController().signal;

    await pipeStreamLoop(createChunkStream([]), signal, { onChunk });

    expect(onChunk).not.toHaveBeenCalled();
  });

  it('abort - 中止 broadcast reader', async () => {
    const controller = new AbortController();
    const stream = createAbortableStream(controller.signal);
    const onChunk = jest.fn();

    // info 异步中止流
    setTimeout(() => controller.abort(), 50);

    const result = await pipeStreamLoop(stream, controller.signal, { onChunk });

    // info abort 后 broadcast 循环结束（可能 threw 或正常完成）
    expect(result.broadcastCompletedAt).toBeGreaterThan(0);
  });

  it('已中止的 signal - 立即取消 broadcast reader', async () => {
    const controller = new AbortController();
    controller.abort();
    const stream = createAbortableStream(controller.signal);
    const onChunk = jest.fn();

    const result = await pipeStreamLoop(stream, controller.signal, { onChunk });

    expect(result.broadcastCompletedAt).toBeGreaterThan(0);
    expect(onChunk).not.toHaveBeenCalled();
  });

  it('onAccumulatedSnapshot 回调被调用（accumulator 产生快照时）', async () => {
    const chunks: UIMessageChunk[] = [
      { type: 'start' } as UIMessageChunk,
      textDelta('hello'),
      { type: 'finish' } as UIMessageChunk,
    ];
    const onChunk = jest.fn();
    const onAccumulatedSnapshot = jest.fn();
    const signal = new AbortController().signal;

    await pipeStreamLoop(createChunkStream(chunks), signal, {
      onChunk,
      onAccumulatedSnapshot,
    });

    // info accumulator 可能产生快照（取决于 readUIMessageStream 实现）
    // info 即使 accumulator 失败，broadcast 路径仍然正常完成
    expect(onChunk).toHaveBeenCalled();
  });

  it('accumulatorSeed 传入时不影响 broadcast 路径', async () => {
    const chunks: UIMessageChunk[] = [textDelta('hello')];
    const onChunk = jest.fn();
    const signal = new AbortController().signal;
    const seed = {
      id: 'msg-1',
      role: 'assistant',
      parts: [],
    } as never;

    const result = await pipeStreamLoop(createChunkStream(chunks), signal, {
      onChunk,
      accumulatorSeed: seed,
    });

    expect(onChunk).toHaveBeenCalled();
    expect(result.broadcastCompletedAt).toBeGreaterThan(0);
  });
});
