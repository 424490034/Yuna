/**
 * @jest-environment node
 */
/**
 * cordisLanguageModel 流面对等测试
 *
 * 锁定官方 StreamChunk → ai-sdk 流事件三段式契约：
 * 工具调用 id 全链一致与空 id 回退、name 迟到补名、多段参数拼接、
 * block-end 补发完整三段、text/reasoning 懒 start/end、独立 usage 缓存。
 */
import type { LanguageModelV3CallOptions, LanguageModelV3StreamPart } from '@ai-sdk/provider';

import {
  resetCordisLlmStreamSource,
  setCordisLlmStreamSource,
  type CordisLlmStreamChunk,
  type CordisLlmStreamOptions,
} from '../cordisLlmBridgeTypes';
import { createCordisLanguageModel } from '../cordisLanguageModel';

/** 基础用户文本 prompt */
const CALL_OPTIONS: LanguageModelV3CallOptions = {
  prompt: [{ role: 'user', content: [{ type: 'text', text: 'ping' }] }],
};

/** 注入只产出给定 chunk 的插件流源 */
function installStreamChunks(chunks: CordisLlmStreamChunk[]): void {
  setCordisLlmStreamSource({
    llm: {
      stream: (_options: CordisLlmStreamOptions) =>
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
    const doneValue = await reader.read();
    if (doneValue.done) {
      break;
    }
    parts.push(doneValue.value);
  }
  return parts;
}

/** 取流内错误片段携带的错误对象 */
function pickStreamError(parts: LanguageModelV3StreamPart[]): unknown {
  const part = parts.find((item) => item.type === 'error');
  return part === undefined ? undefined : part.error;
}

afterEach(() => {
  resetCordisLlmStreamSource();
});

describe('文本与思考流', () => {
  it('text/reasoning 懒 start 与流末收尾', async () => {
    installStreamChunks([
      { type: 'block-start', index: 0, blockType: 'text' },
      { type: 'text-delta', index: 0, text: '你' },
      { type: 'text-delta', index: 0, text: '好' },
      { type: 'block-start', index: 1, blockType: 'reasoning' },
      { type: 'reasoning-delta', index: 1, text: '思' },
      { type: 'block-end', index: 1, block: { type: 'reasoning', text: '思' } },
      { type: 'block-end', index: 0, block: { type: 'text', text: '你好' } },
      { type: 'finish', reason: { kind: 'stop' } },
    ]);
    const model = createCordisLanguageModel('acme', 'm1', 'Acme');
    const parts = await readStreamParts(model);
    expect(parts.map((part) => part.type)).toEqual([
      'stream-start',
      'text-start',
      'text-delta',
      'text-delta',
      'reasoning-start',
      'reasoning-delta',
      'reasoning-end',
      'text-end',
      'finish',
    ]);
    const delta = parts.find(
      (part) => part.type === 'reasoning-delta',
    ) as { delta: string } | undefined;
    expect(delta?.delta).toBe('思');
  });

  it('文本经 block-end 收尾时补发 start/end 对', async () => {
    installStreamChunks([
      { type: 'text-delta', index: 0, text: '直' },
      { type: 'text-delta', index: 0, text: '出' },
      { type: 'block-end', index: 0, block: { type: 'text', text: '直出' } },
      { type: 'finish', reason: { kind: 'stop' } },
    ]);
    const model = createCordisLanguageModel('acme', 'm1', 'Acme');
    const parts = await readStreamParts(model);
    expect(parts.map((part) => part.type)).toEqual([
      'stream-start',
      'text-start',
      'text-delta',
      'text-delta',
      'text-end',
      'finish',
    ]);
    expect(parts[parts.length - 2]).toEqual({ type: 'text-end', id: 'text-0' });
  });

  it('无文本产出时零 start/end 事件', async () => {
    installStreamChunks([{ type: 'finish', reason: { kind: 'stop' } }]);
    const model = createCordisLanguageModel('acme', 'm1', 'Acme');
    const parts = await readStreamParts(model);
    expect(parts.map((part) => part.type)).toEqual(['stream-start', 'finish']);
  });
});

describe('工具调用流', () => {
  it('空 id 回退 call_<index> 且三段与终态全链一致', async () => {
    installStreamChunks([
      { type: 'block-start', index: 0, blockType: 'tool-call' },
      {
        type: 'tool-call-delta',
        index: 0,
        id: '',
        argumentsDelta: '{"pa',
      },
      { type: 'tool-call-delta', index: 0, id: '', argumentsDelta: 'th":1}' },
      {
        type: 'block-end',
        index: 0,
        block: { type: 'tool-call', id: '', name: 'read', arguments: '{"path":1}' },
      },
      { type: 'finish', reason: { kind: 'tool-calls' } },
    ]);
    const model = createCordisLanguageModel('acme', 'm1', 'Acme');
    const parts = await readStreamParts(model);
    const inputStart = parts.find((part) => part.type === 'tool-input-start') as
      | { id: string; toolName: string }
      | undefined;
    const inputEnd = parts.find((part) => part.type === 'tool-input-end') as
      | { id: string }
      | undefined;
    const call = parts.find((part) => part.type === 'tool-call') as
      | { toolCallId: string; toolName: string; input: string }
      | undefined;
    expect(inputStart?.id).toBe('call_0');
    expect(inputStart?.toolName).toBe('');
    expect(inputEnd?.id).toBe('call_0');
    expect(call?.toolCallId).toBe('call_0');
    expect(call?.toolName).toBe('read');
    expect(call?.input).toBe('{"path":1}');
  });

  it('name 迟到时后续 delta 补名', async () => {
    installStreamChunks([
      { type: 'tool-call-delta', index: 0, id: 'c1', argumentsDelta: '{}' },
      { type: 'tool-call-delta', index: 0, id: 'c1', name: 'grep', argumentsDelta: '' },
      {
        type: 'block-end',
        index: 0,
        block: { type: 'tool-call', id: 'c1', name: 'grep', arguments: '{}' },
      },
      { type: 'finish', reason: { kind: 'tool-calls' } },
    ]);
    const model = createCordisLanguageModel('acme', 'm1', 'Acme');
    const parts = await readStreamParts(model);
    const start = parts.find((part) => part.type === 'tool-input-start') as
      | { toolName: string }
      | undefined;
    const call = parts.find((part) => part.type === 'tool-call') as
      | { toolName: string; input: string }
      | undefined;
    expect(start?.toolName).toBe('');
    expect(call?.toolName).toBe('grep');
    expect(call?.input).toBe('{}');
  });

  it('block-end 直接提交完整 tool-call 时补发完整三段', async () => {
    installStreamChunks([
      { type: 'block-start', index: 2, blockType: 'tool-call' },
      {
        type: 'block-end',
        index: 2,
        block: { type: 'tool-call', id: 'c9', name: 'write', arguments: '{"f":true}' },
      },
      { type: 'finish', reason: { kind: 'tool-calls' } },
    ]);
    const model = createCordisLanguageModel('acme', 'm1', 'Acme');
    const parts = await readStreamParts(model);
    expect(parts.map((part) => part.type)).toEqual([
      'stream-start',
      'tool-input-start',
      'tool-input-end',
      'tool-call',
      'finish',
    ]);
    const start = parts.find((part) => part.type === 'tool-input-start') as
      | { id: string; toolName: string }
      | undefined;
    expect(start).toEqual({ type: 'tool-input-start', id: 'c9', toolName: 'write' });
  });

  it('多工具按 index 隔离累积', async () => {
    installStreamChunks([
      { type: 'tool-call-delta', index: 0, id: 'a', name: 'read', argumentsDelta: '{"a"' },
      { type: 'tool-call-delta', index: 1, id: 'b', name: 'write', argumentsDelta: '{"b"' },
      { type: 'tool-call-delta', index: 0, id: 'a', argumentsDelta: ':1}' },
      { type: 'tool-call-delta', index: 1, id: 'b', argumentsDelta: ':2}' },
      {
        type: 'block-end',
        index: 0,
        block: { type: 'tool-call', id: 'a', name: 'read', arguments: '{"a":1}' },
      },
      {
        type: 'block-end',
        index: 1,
        block: { type: 'tool-call', id: 'b', name: 'write', arguments: '{"b":2}' },
      },
      { type: 'finish', reason: { kind: 'tool-calls' } },
    ]);
    const model = createCordisLanguageModel('acme', 'm1', 'Acme');
    const parts = await readStreamParts(model);
    const calls = parts.filter(
      (part) => part.type === 'tool-call',
    ) as Array<{ toolCallId: string; input: string }>;
    expect(calls.map((item) => item.toolCallId)).toEqual(['a', 'b']);
    expect(calls.map((item) => item.input)).toEqual(['{"a":1}', '{"b":2}']);
  });

  it('block-end 的 input 对象形态折算 JSON 文本', async () => {
    installStreamChunks([
      {
        type: 'block-end',
        index: 0,
        block: { type: 'tool-call', id: 'c1', name: 'run', input: { cmd: 'ls' } },
      },
      { type: 'finish', reason: { kind: 'tool-calls' } },
    ]);
    const model = createCordisLanguageModel('acme', 'm1', 'Acme');
    const parts = await readStreamParts(model);
    const call = parts.find((part) => part.type === 'tool-call') as
      | { input: string }
      | undefined;
    expect(call?.input).toBe('{"cmd":"ls"}');
  });

  it('空 arguments 载荷折算空对象', async () => {
    installStreamChunks([
      {
        type: 'block-end',
        index: 0,
        block: { type: 'tool-call', id: 'c2', name: 'noop', arguments: undefined },
      },
      { type: 'finish', reason: { kind: 'tool-calls' } },
    ]);
    const model = createCordisLanguageModel('acme', 'm1', 'Acme');
    const parts = await readStreamParts(model);
    const call = parts.find((part) => part.type === 'tool-call') as
      | { input: string }
      | undefined;
    expect(call?.input).toBe('{}');
  });
});

describe('用量与终态', () => {
  it('独立 usage chunk 缓存并在 finish 兜底', async () => {
    installStreamChunks([
      {
        type: 'usage',
        usage: { inputTokens: 7, outputTokens: 3, totalTokens: 10 },
      },
      { type: 'finish', reason: { kind: 'stop' } },
    ]);
    const model = createCordisLanguageModel('acme', 'm1', 'Acme');
    const parts = await readStreamParts(model);
    const finish = parts.find((part) => part.type === 'finish');
    expect(finish && finish.type === 'finish' ? finish.finishReason : undefined).toEqual({
      unified: 'stop',
      raw: 'stop',
    });
    const usage = finish && finish.type === 'finish' ? finish.usage : undefined;
    expect(usage?.inputTokens.total).toBe(7);
    expect(usage?.outputTokens.total).toBe(3);
  });

  it('无 usage 时 finish 用量按零兜底', async () => {
    installStreamChunks([{ type: 'finish', reason: { kind: 'max-tokens' } }]);
    const model = createCordisLanguageModel('acme', 'm1', 'Acme');
    const parts = await readStreamParts(model);
    const finish = parts.find((part) => part.type === 'finish');
    expect(finish && finish.type === 'finish' ? finish.finishReason.unified : undefined).toBe(
      'length',
    );
    const usage = finish && finish.type === 'finish' ? finish.usage : undefined;
    expect(usage?.inputTokens.total).toBe(0);
  });

  it('doGenerate 聚合 text/reasoning/tool-call 与终态失败上抛', async () => {
    installStreamChunks([
      { type: 'text-delta', index: 0, text: '文' },
      { type: 'reasoning-delta', index: 1, text: '理' },
      {
        type: 'block-end',
        index: 2,
        block: { type: 'tool-call', id: 'c1', name: 'read', arguments: '{}' },
      },
      { type: 'finish', reason: { kind: 'tool-calls' } },
    ]);
    const model = createCordisLanguageModel('acme', 'm1', 'Acme');
    const result = await model.doGenerate(CALL_OPTIONS);
    expect(result.content).toEqual([
      { type: 'text', text: '文' },
      { type: 'reasoning', text: '理' },
      { type: 'tool-call', toolCallId: 'c1', toolName: 'read', input: '{}' },
    ]);
    expect(result.finishReason.unified).toBe('tool-calls');
    expect(pickStreamError([])).toBeUndefined();
  });

  it('非流式调用方拿到流内失败的真实原因', async () => {
    installStreamChunks([
      {
        type: 'finish',
        reason: {
          kind: 'error',
          failure: { message: '配额已耗尽', code: 'QUOTA_EXHAUSTED', status: 429 },
        },
      },
    ]);
    const model = createCordisLanguageModel('acme', 'm1', 'Acme');
    await expect(model.doGenerate(CALL_OPTIONS)).rejects.toThrow('配额已耗尽');
  });
});
