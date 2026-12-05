/**
 * Responses SSE 解析器思考密文捕获测试 — 思考项完成时整项 JSON 入签名槽下发
 */
import type { LanguageModelV3StreamPart } from '@ai-sdk/provider';
import {
  handleResponsesEvent,
  createStreamState,
  finalizeResponsesStream,
} from '../nativeResponsesSseParser';

/** 执行事件并收集产出分片 */
const drain = (
  event: Parameters<typeof handleResponsesEvent>[0],
  state = createStreamState(),
): LanguageModelV3StreamPart[] => [...handleResponsesEvent(event, state)];

describe('handleResponsesEvent（思考项密文捕获）', () => {
  it('思考项完成且携带密文（此前无摘要增量）→ start + 摘要首吐 + 整项 JSON 分片', () => {
    const item = {
      type: 'reasoning',
      id: 'rs_1',
      encrypted_content: 'enc_blob',
      summary: [{ type: 'summary_text', text: '推理' }],
    };
    const parts = drain({ type: 'response.output_item.done', item });
    expect(parts).toHaveLength(2);
    expect(parts[0]).toMatchObject({ type: 'reasoning-start' });
    const delta = parts[1] as {
      type: string;
      delta: string;
      providerMetadata?: { openai?: { reasoningItem?: unknown } };
    };
    expect(delta.type).toBe('reasoning-delta');
    // info 摘要首吐保证签名有正文可挂（空文本签名块会被落库侧按孤立签名丢弃）
    expect(delta.delta).toBe('推理');
    expect(delta.providerMetadata?.openai?.reasoningItem).toEqual(item);
  });

  it('思考项完成但无密文（未带 include）→ 不产出分片', () => {
    const parts = drain({
      type: 'response.output_item.done',
      item: { type: 'reasoning', id: 'rs_2', summary: [] },
    });
    expect(parts).toHaveLength(0);
  });

  it('已完成思考项不重复补 start（摘要增量已开块时仅追加签名分片）', () => {
    const state = createStreamState();
    state.reasoningStarted = true;
    const parts = drain(
      {
        type: 'response.output_item.done',
        item: { type: 'reasoning', id: 'rs_3', encrypted_content: 'enc' },
      },
      state,
    );
    expect(parts).toHaveLength(1);
    expect(parts[0]).toMatchObject({ type: 'reasoning-delta', delta: '' });
  });

  it('函数调用项完成 → 照常产出工具分片（既有链路回归）', () => {
    const parts = drain({
      type: 'response.output_item.done',
      item: {
        type: 'function_call',
        id: 'fc_1',
        call_id: 'call_1',
        name: 'read',
        arguments: '{"path":"a.ts"}',
      },
    });
    const types = parts.map((part) => part.type);
    expect(types).toContain('tool-call');
  });

  it('工具调用参数新字段（computer.takeover）原样透传', () => {
    const parts = drain({
      type: 'response.output_item.done',
      item: {
        type: 'function_call',
        id: 'fc_takeover',
        call_id: 'call_takeover',
        name: 'computer',
        arguments: '{"action":"click","takeover":true}',
      },
    });
    const toolCall = parts.find((part) => part.type === 'tool-call') as
      | { input?: string }
      | undefined;
    expect(toolCall?.input).toContain('"takeover":true');
  });

  it('Responses usage 缓存读写归属（cached_tokens + TTL 桶）', () => {
    const state = createStreamState();
    drain(
      {
        type: 'response.completed',
        response: {
          status: 'completed',
          usage: {
            input_tokens: 1000,
            output_tokens: 200,
            input_tokens_details: { cached_tokens: 400 },
            cache_write_tokens_details: {
              ephemeral_5m_input_tokens: 100,
            },
          },
        },
      },
      state,
    );
    const finish = [...finalizeResponsesStream(state)].find(
      (part) => part.type === 'finish',
    ) as {
      usage?: {
        inputTokens?: {
          total?: number;
          cacheRead?: number;
          cacheWrite?: number;
          noCache?: number;
        };
      };
    };
    expect(finish?.usage?.inputTokens?.cacheRead).toBe(400);
    expect(finish?.usage?.inputTokens?.cacheWrite).toBe(100);
    expect(finish?.usage?.inputTokens?.noCache).toBe(500);
  });

  it('思考结束分片携带块级 duration 元数据', () => {
    const state = createStreamState();
    drain(
      {
        type: 'response.reasoning_summary_text.delta',
        delta: '思考',
      },
      state,
    );
    const end = [...finalizeResponsesStream(state)].find(
      (part) => part.type === 'reasoning-end',
    ) as {
      providerMetadata?: { yuna?: { durationMs?: number } };
    };
    expect(typeof end?.providerMetadata?.yuna?.durationMs).toBe('number');
  });

  it('usage 顶层 seconds（语音计费）随 usage.raw 透传', () => {
    const state = createStreamState();
    drain(
      {
        type: 'response.completed',
        response: {
          status: 'completed',
          usage: { output_tokens: 1, seconds: 12.5 },
        },
      },
      state,
    );
    const finish = [...finalizeResponsesStream(state)].find(
      (part) => part.type === 'finish',
    );
    expect(
      (finish as { usage?: { raw?: Record<string, unknown> } }).usage?.raw,
    ).toMatchObject({ seconds: 12.5 });
  });
});
