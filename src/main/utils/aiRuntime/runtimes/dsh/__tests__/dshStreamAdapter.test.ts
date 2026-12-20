/**
 * @jest-environment node
 */
// dshStreamAdapter 单元测试：0.3 实时助手流帧、持久结算去重与工具结果新形态
import type { DshStreamSink } from '../dshStreamAdapter';
import { DshStreamAdapter } from '../dshStreamAdapter';
import {
  dshAssistantMessageData,
  dshEvent,
  dshStreamChunk,
  dshStreamEnd,
  dshStreamStart,
  dshToolCallData,
  dshToolResultData,
} from './helpers/dshEventFixtures';

// 构造对 sink 回调的 jest 桩
function createSink(): { sink: DshStreamSink; enqueue: jest.Mock; onAssistantUsage: jest.Mock } {
  const enqueue = jest.fn();
  const onAssistantUsage = jest.fn();
  const sink: DshStreamSink = {
    enqueue,
    onAssistantUsage,
    onTurnEnd: jest.fn(),
    onApiRetry: jest.fn(),
    onCompaction: jest.fn(),
    onAutonomousTurnState: jest.fn(),
    onPlanMode: jest.fn(),
  };
  return { sink, enqueue, onAssistantUsage };
}

describe('DshStreamAdapter 实时助手流', () => {
  it('实时帧流式产出文本块，持久 assistant/message 不重复补齐并以真实 seq 记账', () => {
    const { sink, enqueue, onAssistantUsage } = createSink();
    const adapter = new DshStreamAdapter(sink);
    adapter.beginTurn();
    adapter.handleAssistantStreamFrame(dshStreamStart('a1', 1, 1));
    adapter.handleAssistantStreamFrame(dshStreamChunk('a1', 0, { type: 'text-delta', index: 0, text: '你好' }));
    adapter.handleAssistantStreamFrame(
      dshStreamChunk('a1', 1, {
        type: 'usage',
        usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 2 },
      }),
    );
    adapter.handleAssistantStreamFrame(dshStreamEnd('a1', { kind: 'committed', eventType: 'assistant/message', seq: 7 }));
    adapter.handleEvent(
      dshEvent(
        'assistant/message',
        dshAssistantMessageData({
          turn: 1,
          step: 1,
          content: [{ type: 'text', text: '你好' }],
          usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 2 },
          model: 'reply-model',
        }),
        7,
      ),
    );

    const chunks = enqueue.mock.calls.map((call) => call[0] as { type: string; id?: string });
    expect(chunks.map((chunk) => chunk.type)).toEqual(['text-start', 'text-delta', 'message-metadata']);
    expect(chunks[1].id).toBe('dsh-1-0');
    expect(onAssistantUsage).toHaveBeenCalledWith(
      expect.objectContaining({
        turn: 1,
        seq: 7,
        usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 2 },
        model: 'reply-model',
      }),
    );
  });

  it('已放弃尝试删除实时观测标记，结算消息到来时从持久内容补齐块', () => {
    const { sink, enqueue, onAssistantUsage } = createSink();
    const adapter = new DshStreamAdapter(sink);
    adapter.beginTurn();
    adapter.handleAssistantStreamFrame(dshStreamStart('a2', 2, 1));
    adapter.handleAssistantStreamFrame(dshStreamEnd('a2', { kind: 'abandoned' }));
    adapter.handleEvent(
      dshEvent(
        'assistant/message',
        dshAssistantMessageData({
          turn: 2,
          step: 1,
          content: [{ type: 'text', text: '补发文本' }],
          usage: { inputTokens: 3, outputTokens: 4 },
        }),
        9,
      ),
    );

    const chunks = enqueue.mock.calls.map((call) => call[0] as { type: string; delta?: string });
    expect(chunks.map((chunk) => chunk.type)).toEqual([
      'text-start',
      'text-delta',
      'text-end',
      'message-metadata',
    ]);
    expect(chunks[1].delta).toBe('补发文本');
    expect(onAssistantUsage).toHaveBeenCalledWith(expect.objectContaining({ turn: 2, seq: 9 }));
  });

  it('未观测到实时流时从持久消息补齐思考与文本块并触发自主轮次', () => {
    const { sink, enqueue } = createSink();
    const adapter = new DshStreamAdapter(sink);
    adapter.handleEvent(
      dshEvent(
        'assistant/message',
        dshAssistantMessageData({
          turn: 3,
          step: 1,
          content: [
            { type: 'reasoning', text: '先思考' },
            { type: 'text', text: '再答复' },
          ],
          usage: { inputTokens: 1, outputTokens: 2 },
        }),
        11,
      ),
    );

    expect(sink.onAutonomousTurnState).toHaveBeenCalledWith('started');
    const chunks = enqueue.mock.calls.map((call) => call[0] as { type: string; id?: string; delta?: string });
    expect(chunks.map((chunk) => chunk.type)).toEqual([
      'reasoning-start',
      'reasoning-delta',
      'reasoning-end',
      'text-start',
      'text-delta',
      'text-end',
      'message-metadata',
    ]);
    expect(chunks[0].id).toBe('dsh-1-0');
    expect(chunks[1].delta).toBe('先思考');
    expect(chunks[3].id).toBe('dsh-1-1');
    expect(chunks[4].delta).toBe('再答复');
  });

  it('未知尝试身份的 chunk 与 end 帧直接忽略', () => {
    const { sink, enqueue } = createSink();
    const adapter = new DshStreamAdapter(sink);
    adapter.handleAssistantStreamFrame(dshStreamChunk('missing', 0, { type: 'text-delta', index: 0, text: 'x' }));
    adapter.handleAssistantStreamFrame(dshStreamEnd('missing', { kind: 'abandoned' }));
    expect(enqueue).not.toHaveBeenCalled();
  });

  it('tool/result 直接读取消息调用身份与错误标记', () => {
    const { sink, enqueue } = createSink();
    const adapter = new DshStreamAdapter(sink);
    adapter.beginTurn();
    adapter.handleEvent(dshEvent('tool/call', dshToolCallData({ callId: 'c1', arguments: '{"cmd":"ls"}' }), 1));
    adapter.handleEvent(
      dshEvent(
        'tool/result',
        dshToolResultData({ toolCallId: 'c1', content: [{ type: 'text', text: '{"ok":true}' }] }),
        2,
      ),
    );
    const successChunks = enqueue.mock.calls.map(
      (call) => call[0] as { type: string; toolCallId?: string; output?: unknown; providerMetadata?: Record<string, unknown> },
    );
    expect(successChunks.map((chunk) => chunk.type)).toEqual([
      'tool-input-start',
      'tool-input-available',
      'tool-output-available',
    ]);
    expect(successChunks[2].toolCallId).toBe('c1');
    expect(successChunks[2].output).toEqual({ ok: true });
    expect(successChunks[2].providerMetadata).toEqual({
      'dsh-agent': { transport: expect.any(String), tool: { type: 'builtin', name: 'bash' } },
    });

    adapter.handleEvent(dshEvent('tool/call', dshToolCallData({ callId: 'c2', arguments: '{}' }), 3));
    const error = { name: 'ToolError', code: 'E_FAIL', reason: '失败原因' };
    adapter.handleEvent(
      dshEvent(
        'tool/result',
        dshToolResultData({
          toolCallId: 'c2',
          content: [{ type: 'text', text: '工具失败文本' }],
          isError: true,
          error,
        }),
        4,
      ),
    );
    const last = enqueue.mock.calls[enqueue.mock.calls.length - 1]?.[0] as {
      type: string;
      toolCallId?: string;
      errorText?: string;
      providerMetadata?: Record<string, Record<string, unknown>>;
    };
    expect(last.type).toBe('tool-output-error');
    expect(last.toolCallId).toBe('c2');
    expect(last.errorText).toBe('工具失败文本');
    expect(last.providerMetadata?.['dsh-agent'].error).toEqual(error);
  });
});
