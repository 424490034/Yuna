/**
 * cordisLanguageModel 终态失败透出测试
 *
 * 官方把适配器失败归一成终态 finish 的 failure 事实（message/code/status）；
 * 宿主桥若只取 reason.kind，对话层只会看到「error + 零产出」并按空停静默重试，
 * 用户永远看不到真实失败原因。用例覆盖：failure 透出为错误事件、无 failure 时
 * 保持原语义、调用方主动中止不算失败、非流式调用方拿到真实错误。
 */
import type { LanguageModelV3CallOptions, LanguageModelV3StreamPart } from '@ai-sdk/provider';

import {
  resetCordisLlmStreamSource,
  setCordisLlmStreamSource,
  type CordisLlmStreamChunk,
} from '../cordisLlmBridgeTypes';
import { createCordisLanguageModel } from '../cordisLanguageModel';
import { AiRuntimeError } from '../types';

/** 最小调用参数（prompt 为必填项） */
const CALL_OPTIONS: LanguageModelV3CallOptions = {
  prompt: [{ role: 'user', content: [{ type: 'text', text: 'ping' }] }],
};

/** 注入只产出给定 chunk 的插件流源 */
function installStreamChunks(chunks: CordisLlmStreamChunk[]): void {
  setCordisLlmStreamSource({
    llm: {
      stream: () =>
        (async function* (): AsyncGenerator<CordisLlmStreamChunk> {
          for (const chunk of chunks) {
            yield chunk;
          }
        })(),
    },
  });
}

/** 读尽桥接流片段 */
async function readStreamParts(
  model: ReturnType<typeof createCordisLanguageModel>,
  options: LanguageModelV3CallOptions = CALL_OPTIONS,
): Promise<LanguageModelV3StreamPart[]> {
  const result = await model.doStream(options);
  const parts: LanguageModelV3StreamPart[] = [];
  const reader = result.stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    parts.push(value);
  }
  return parts;
}

/** 取流内错误片段携带的错误对象 */
function pickStreamError(
  parts: LanguageModelV3StreamPart[],
): unknown {
  const part = parts.find((item) => item.type === 'error');
  return part === undefined ? undefined : part.error;
}

afterEach(() => {
  resetCordisLlmStreamSource();
});

describe('cordisLanguageModel 终态失败透出', () => {
  it('finish.error 的 failure 透出为带 message/code/status 的错误事件', async () => {
    installStreamChunks([
      {
        type: 'finish',
        reason: {
          kind: 'error',
          failure: {
            message: 'Trae reports the account SOLO quota is exhausted',
            code: 'QUOTA_EXHAUSTED',
            status: 429,
          },
        },
      },
    ]);
    const model = createCordisLanguageModel('trae', 'deepseek-v4.1-flash', 'Trae');
    const parts = await readStreamParts(model);
    const streamError = pickStreamError(parts);
    expect(streamError).toBeInstanceOf(AiRuntimeError);
    const error = streamError as AiRuntimeError;
    expect(error.message).toBe('Trae reports the account SOLO quota is exhausted');
    expect(error.code).toBe('QUOTA_EXHAUSTED');
    expect(error.statusCode).toBe(429);
    // info 插件适配器自带账号轮换/重试策略，宿主不叠加同路由重试
    expect(error.retryable).toBe(false);
    // info 终态 finish 仍照常下发，避免流契约缺终态片段
    const finish = parts.find((item) => item.type === 'finish');
    expect(finish && finish.type === 'finish' ? finish.finishReason.unified : undefined).toBe(
      'error',
    );
  });

  it('finish.error 无 failure 时保持原语义：只下发终态 finish', async () => {
    installStreamChunks([{ type: 'finish', reason: { kind: 'error' } }]);
    const model = createCordisLanguageModel('trae', 'deepseek-v4.1-flash', 'Trae');
    const parts = await readStreamParts(model);
    expect(pickStreamError(parts)).toBeUndefined();
    const finish = parts.find((item) => item.type === 'finish');
    expect(finish && finish.type === 'finish' ? finish.finishReason.unified : undefined).toBe(
      'error',
    );
  });

  it('调用方已中止时不把 aborted 当作失败（交给中止链路收口）', async () => {
    installStreamChunks([
      {
        type: 'finish',
        reason: { kind: 'aborted', failure: { message: 'aborted', code: 'ABORTED' } },
      },
    ]);
    const controller = new AbortController();
    controller.abort();
    const model = createCordisLanguageModel('trae', 'deepseek-v4.1-flash', 'Trae');
    const parts = await readStreamParts(model, {
      ...CALL_OPTIONS,
      abortSignal: controller.signal,
    });
    expect(pickStreamError(parts)).toBeUndefined();
  });

  it('非调用方中止的 aborted 仍透出失败原因', async () => {
    installStreamChunks([
      {
        type: 'finish',
        reason: { kind: 'aborted', failure: { message: '上游中断', code: 'ABORTED' } },
      },
    ]);
    const model = createCordisLanguageModel('trae', 'deepseek-v4.1-flash', 'Trae');
    const parts = await readStreamParts(model);
    const streamError = pickStreamError(parts);
    expect(streamError).toBeInstanceOf(AiRuntimeError);
    expect((streamError as AiRuntimeError).message).toBe('上游中断');
  });

  it('非流式 doGenerate 抛出真实失败原因', async () => {
    installStreamChunks([
      {
        type: 'finish',
        reason: {
          kind: 'error',
          failure: { message: '配额已耗尽', code: 'QUOTA_EXHAUSTED', status: 429 },
        },
      },
    ]);
    const model = createCordisLanguageModel('trae', 'deepseek-v4.1-flash', 'Trae');
    await expect(model.doGenerate(CALL_OPTIONS)).rejects.toThrow('配额已耗尽');
  });

  it('图片预算拒绝保留 offloadImages 并提供 detail 诊断信息', async () => {
    installStreamChunks([
      {
        type: 'finish',
        reason: {
          kind: 'error',
          failure: {
            message: 'request image budget exceeded; 2 more oldest occurrence(s) must be offloaded.',
            code: 'IMAGE_OFFLOAD_REQUIRED',
            status: 400,
            offloadImages: 2,
          },
        },
      },
    ]);
    const model = createCordisLanguageModel('trae', 'deepseek-v4.1-flash', 'Trae');
    const parts = await readStreamParts(model);
    const streamError = pickStreamError(parts);
    expect(streamError).toBeInstanceOf(AiRuntimeError);
    const error = streamError as AiRuntimeError;
    expect(error.code).toBe('IMAGE_OFFLOAD_REQUIRED');
    expect(error.detail).toContain('offloadImages=2');
    expect((error as AiRuntimeError & { offloadImages?: number }).offloadImages).toBe(2);
  });
});
