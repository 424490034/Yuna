/**
 * 流式适配器思考签名测试 — Anthropic signature_delta 必须透传到 think 事件
 */
import type { StreamTextResult, ToolSet } from 'ai';
import type { EdgeChatSseEvent } from '../../agents/edge/types';
import { adaptChatStream as adapt } from '../chatStreamAdapter';

/** 构造最小流式结果替身（适配器只消费 fullStream） */
const streamOf = (
  parts: Array<Record<string, unknown>>,
): StreamTextResult<ToolSet, never> =>
  ({
    fullStream: (async function* () {
      for (const part of parts) {
        yield part;
      }
    })(),
  }) as unknown as StreamTextResult<ToolSet, never>;

/** 关闭全部超时包装器，保证纯透传语义 */
const NO_TIMEOUT = { idleTimeoutMs: 0, firstItemTimeoutMs: 0, terminalGraceMs: 0 };

/** 收集适配器产出的事件 */
const collect = async (parts: Array<Record<string, unknown>>): Promise<EdgeChatSseEvent[]> => {
  const events: EdgeChatSseEvent[] = [];
  for await (const event of adapt(streamOf(parts), NO_TIMEOUT, { text: '' })) {
    events.push(event);
  }
  return events;
};

describe('adaptChatStream（思考签名透传）', () => {
  it('签名单独到达（空文本增量）→ 透传 think 事件且保留签名', async () => {
    // info Anthropic 的 signature_delta 在 SDK 中表现为 delta 为空的 reasoning-delta，
    // info 若被丢弃则思考块回传时缺少签名，provider 端会拒绝该历史消息
    const events = await collect([
      {
        type: 'reasoning-delta',
        delta: '',
        providerMetadata: { anthropic: { signature: 'sig_1' } },
      },
    ]);
    expect(events).toHaveLength(1);
    expect(events[0]).toEqual({ type: 'think', content: '', signature: 'sig_1' });
  });

  it('思考文本增量 → think 事件带正文且无签名', async () => {
    const events = await collect([{ type: 'reasoning-delta', delta: '思考内容' }]);
    expect(events[0]).toEqual({ type: 'think', content: '思考内容', signature: undefined });
  });

  it('既无正文也无签名的增量 → 不产出事件', async () => {
    const events = await collect([{ type: 'reasoning-delta', delta: '' }]);
    expect(events).toHaveLength(0);
  });

  it('签名也可来自 providerOptions（兼容形态）', async () => {
    const events = await collect([
      {
        type: 'reasoning-delta',
        delta: '',
        providerOptions: { anthropic: { signature: 'sig_2' } },
      },
    ]);
    expect(events[0]).toEqual({ type: 'think', content: '', signature: 'sig_2' });
  });

  it('正文与签名分两次到达时各自成事件', async () => {
    const events = await collect([
      { type: 'reasoning-delta', delta: '思考' },
      {
        type: 'reasoning-delta',
        delta: '',
        providerMetadata: { anthropic: { signature: 'sig_3' } },
      },
    ]);
    expect(events[0]).toEqual({ type: 'think', content: '思考', signature: undefined });
    expect(events[1]).toEqual({ type: 'think', content: '', signature: 'sig_3' });
  });
});

describe('adaptChatStream（脱敏思考密文透传）', () => {
  it('reasoning-start 携带 redactedData → 产出空正文 think 事件并携带密文', async () => {
    // info Anthropic redacted_thinking 整块到达：无 delta，元数据只在 reasoning-start 上
    const events = await collect([
      {
        type: 'reasoning-start',
        id: 'r1',
        providerMetadata: { anthropic: { redactedData: 'encrypted_blob' } },
      },
    ]);
    expect(events).toHaveLength(1);
    expect(events[0]).toEqual({ type: 'think', content: '', redactedData: 'encrypted_blob' });
  });

  it('普通 reasoning-start（无密文）→ 不产出事件', async () => {
    const events = await collect([{ type: 'reasoning-start', id: 'r2' }]);
    expect(events).toHaveLength(0);
  });

  it('普通思考流（start + delta）→ 仅 delta 产出正文事件', async () => {
    const events = await collect([
      { type: 'reasoning-start', id: 'r3' },
      { type: 'reasoning-delta', delta: '推理中' },
    ]);
    expect(events).toHaveLength(1);
    expect(events[0]).toEqual({ type: 'think', content: '推理中', signature: undefined });
  });
});

describe('adaptChatStream（Responses 思考项入签名槽）', () => {
  it('openai.reasoningItem 元数据 → 整项 JSON 作为签名透传', async () => {
    const item = { type: 'reasoning', id: 'rs_9', encrypted_content: 'enc' };
    const events = await collect([
      {
        type: 'reasoning-delta',
        delta: '',
        providerMetadata: { openai: { reasoningItem: item } },
      },
    ]);
    expect(events).toHaveLength(1);
    expect(events[0]).toEqual({ type: 'think', content: '', signature: JSON.stringify(item) });
  });
});
