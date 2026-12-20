/**
 * @jest-environment node
 */
// dshChildFlow 单元测试：子会话实时助手流帧、缓冲回放与工具结果新形态
jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import type { UIMessageChunk } from 'ai';
import { DshSubagentCoordinator, type DshSubagentSink } from '../dshChildFlow';
import {
  dshAssistantMessageData,
  dshEvent,
  dshStreamChunk,
  dshStreamEnd,
  dshStreamStart,
  dshToolCallData,
  dshToolResultData,
} from './helpers/dshEventFixtures';

// 构造子代理 sink 桩
function createSink(): { sink: DshSubagentSink; emitFlowChunk: jest.Mock; recordChildUsage: jest.Mock } {
  const emitFlowChunk = jest.fn();
  const recordChildUsage = jest.fn();
  const sink: DshSubagentSink = {
    currentTurnToken: jest.fn(() => 42),
    emitFlowChunk,
    emitTaskEvent: jest.fn(),
    emitTasks: jest.fn(),
    emitWorkState: jest.fn(),
    recordChildUsage,
  };
  return { sink, emitFlowChunk, recordChildUsage };
}

// 构造主流上的可生成子会话工具输入块
function anchorChunk(callId: string, toolName: string, input: Record<string, unknown>): UIMessageChunk {
  return { type: 'tool-input-available', toolCallId: callId, toolName, input } as unknown as UIMessageChunk;
}

// 构造子代理生命周期开始边缘
function lifecycleStart(childSessionId: string, runId: string) {
  return {
    phase: 'start' as const,
    runId,
    childSessionId,
    parentSessionId: 'main',
    provider: 'subagent-spawn-in-process',
  };
}

describe('DshSubagentCoordinator 实时助手流', () => {
  it('绑定前缓冲实时帧与持久事件，绑定后按到达顺序回放且不重复补齐', () => {
    const { sink, emitFlowChunk, recordChildUsage } = createSink();
    const coordinator = new DshSubagentCoordinator('main', sink);
    coordinator.noteMainChunk(anchorChunk('call-1', 'subagent', { description: '调研任务' }));
    coordinator.handleChildAssistantFrame('child-1', dshStreamStart('a1', 1, 1));
    coordinator.handleChildAssistantFrame('child-1', dshStreamChunk('a1', 0, { type: 'text-delta', index: 0, text: '子回复' }));
    coordinator.handleChildEvent(
      'child-1',
      dshEvent(
        'assistant/message',
        dshAssistantMessageData({
          turn: 1,
          step: 1,
          content: [{ type: 'text', text: '子回复' }],
          usage: { inputTokens: 2, outputTokens: 3 },
          model: 'child-model',
        }),
        6,
      ),
    );
    expect(emitFlowChunk).not.toHaveBeenCalled();

    coordinator.handleLifecycle(lifecycleStart('child-1', 'run-1'));

    const emitted = emitFlowChunk.mock.calls.map(
      (call) => call[1] as { type: string; delta?: string; providerMetadata?: Record<string, Record<string, unknown>> },
    );
    expect(emitted.map((chunk) => chunk.type)).toEqual(['text-start', 'text-delta']);
    expect(emitted[1].delta).toBe('子回复');
    expect(emitted[0].providerMetadata?.['dsh-agent']).toEqual(
      expect.objectContaining({ parentToolCallId: 'call-1', childSessionId: 'child-1' }),
    );
    expect(emitFlowChunk.mock.calls[0][0]).toBe('call-1');
    expect(emitFlowChunk.mock.calls[0][2]).toBe(42);
    expect(recordChildUsage).toHaveBeenCalledWith({
      childSessionId: 'child-1',
      turn: 1,
      seq: 6,
      usage: { inputTokens: 2, outputTokens: 3 },
      model: 'child-model',
    });
    expect(sink.emitTasks).toHaveBeenCalledWith([
      { id: 'child-1', type: 'subagent', description: '调研任务', toolCallId: 'call-1' },
    ]);
  });

  it('未观测到实时流的子会话从持久 assistant/message 补齐思考与文本块', () => {
    const { sink, emitFlowChunk, recordChildUsage } = createSink();
    const coordinator = new DshSubagentCoordinator('main', sink);
    coordinator.noteMainChunk(anchorChunk('call-2', 'subagent', { description: '备份' }));
    coordinator.handleLifecycle(lifecycleStart('child-2', 'run-2'));
    coordinator.handleChildEvent(
      'child-2',
      dshEvent(
        'assistant/message',
        dshAssistantMessageData({
          turn: 1,
          step: 1,
          content: [
            { type: 'reasoning', text: '想' },
            { type: 'text', text: '答' },
          ],
          usage: { inputTokens: 4, outputTokens: 5 },
        }),
        12,
      ),
    );

    const emitted = emitFlowChunk.mock.calls.map(
      (call) => call[1] as { type: string; delta?: string; id?: string },
    );
    expect(emitted.map((chunk) => chunk.type)).toEqual([
      'reasoning-start',
      'reasoning-delta',
      'reasoning-end',
      'text-start',
      'text-delta',
      'text-end',
    ]);
    expect(emitted[1].delta).toBe('想');
    expect(emitted[4].delta).toBe('答');
    expect(recordChildUsage).toHaveBeenCalledWith(
      expect.objectContaining({ childSessionId: 'child-2', turn: 1, seq: 12 }),
    );
  });

  it('已放弃尝试后结算消息回退为持久内容补齐', () => {
    const { sink, emitFlowChunk } = createSink();
    const coordinator = new DshSubagentCoordinator('main', sink);
    coordinator.noteMainChunk(anchorChunk('call-4', 'subagent', { description: '重试' }));
    coordinator.handleLifecycle(lifecycleStart('child-4', 'run-4'));
    coordinator.handleChildAssistantFrame('child-4', dshStreamStart('a4', 1, 1));
    coordinator.handleChildAssistantFrame('child-4', dshStreamEnd('a4', { kind: 'abandoned' }));
    coordinator.handleChildEvent(
      'child-4',
      dshEvent('assistant/message', dshAssistantMessageData({ turn: 1, step: 1, content: [{ type: 'text', text: '重试答复' }] }), 21),
    );
    const emitted = emitFlowChunk.mock.calls.map((call) => call[1] as { type: string; delta?: string });
    expect(emitted.map((chunk) => chunk.type)).toEqual(['text-start', 'text-delta', 'text-end']);
    expect(emitted[1].delta).toBe('重试答复');
  });

  it('子会话 tool/result 读取消息调用身份与错误标记', () => {
    const { sink, emitFlowChunk } = createSink();
    const coordinator = new DshSubagentCoordinator('main', sink);
    coordinator.noteMainChunk(anchorChunk('call-3', 'subagent', { description: '工具' }));
    coordinator.handleLifecycle(lifecycleStart('child-3', 'run-3'));
    coordinator.handleChildEvent(
      'child-3',
      dshEvent('tool/call', dshToolCallData({ callId: 'tc1', name: 'bash', arguments: '{"cmd":"pwd"}' }), 1),
    );
    coordinator.handleChildEvent(
      'child-3',
      dshEvent(
        'tool/result',
        dshToolResultData({ toolCallId: 'tc1', content: [{ type: 'text', text: '失败原因' }], isError: true }),
        2,
      ),
    );
    coordinator.handleChildEvent(
      'child-3',
      dshEvent('tool/call', dshToolCallData({ callId: 'tc2', name: 'bash', arguments: '{}' }), 3),
    );
    coordinator.handleChildEvent(
      'child-3',
      dshEvent('tool/result', dshToolResultData({ toolCallId: 'tc2', content: [{ type: 'text', text: 'ok' }] }), 4),
    );

    const emitted = emitFlowChunk.mock.calls.map(
      (call) => call[1] as { type: string; toolCallId?: string; errorText?: string; output?: unknown },
    );
    expect(emitted.map((chunk) => chunk.type)).toEqual([
      'tool-input-start',
      'tool-input-available',
      'tool-output-error',
      'tool-input-start',
      'tool-input-available',
      'tool-output-available',
    ]);
    expect(emitted[2]).toEqual(expect.objectContaining({ toolCallId: 'tc1', errorText: '失败原因' }));
    expect(emitted[5]).toEqual(
      expect.objectContaining({ toolCallId: 'tc2', output: [{ type: 'text', text: 'ok' }] }),
    );
  });

  it('关闭协调器时清空子会话并重置后台工作状态', () => {
    const { sink } = createSink();
    const coordinator = new DshSubagentCoordinator('main', sink);
    coordinator.noteMainChunk(anchorChunk('call-5', 'subagent', { description: '收尾' }));
    coordinator.handleLifecycle(lifecycleStart('child-5', 'run-5'));
    expect(sink.emitWorkState).toHaveBeenLastCalledWith(true);
    coordinator.close();
    expect(sink.emitWorkState).toHaveBeenLastCalledWith(false);
    expect(sink.emitFlowChunk).not.toHaveBeenCalled();
  });
});
