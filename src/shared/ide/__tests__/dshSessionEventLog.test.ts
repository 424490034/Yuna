/** 会话事件日志与表面契约测试。 */
import { appendDshSessionEvent, foldDshSessionSurface, validateDshSessionEventLog } from '../dshSessionEventLog';
import type { DshSessionEvent } from '../dshSessionEventTypes';

/** 生成真实人类文本消息。 */
function userEvent(text: string = 'hello'): DshSessionEvent {
  return {
    type: 'user/message', seq: 0, time: 100, surfaceOp: 'append',
    data: { id: 'u1', role: 'user', content: [{ type: 'text', text }], source: { kind: 'user' } },
  };
}

/** 生成有真实模型来源与结算字段的助手消息。 */
function assistantEvent(): DshSessionEvent {
  return {
    type: 'assistant/message', seq: 1, time: 101, surfaceOp: 'append',
    data: {
      turn: 0, step: 0, stream: [{ type: 'text-chunks', time0: 101, index: 0, dt: [], texts: ['hi'] }],
      usage: { inputTokens: 2, outputTokens: 1 },
      message: {
        id: 'a1', role: 'assistant', content: [{ type: 'text', text: 'hi' }],
        source: { kind: 'model', provider: 'p', model: 'm' },
      },
    },
  };
}

/** 生成一次未形成表面消息的失败模型尝试。 */
function assistantAttemptEvent(): DshSessionEvent {
  return {
    type: 'assistant/attempt', seq: 1, time: 101,
    data: {
      turn: 0, step: 0,
      stream: [{ type: 'text-chunks', time0: 101, index: 0, dt: [], texts: ['partial'] }],
    },
  };
}

describe('DSH session event log', () => {
  it('从空日志分配连续的 seq 并保留真实用户消息', () => {
    const first = appendDshSessionEvent([], {
      type: 'user/message', time: 100, surfaceOp: 'append',
      data: { id: 'u1', role: 'user', content: [{ type: 'text', text: 'hello' }], source: { kind: 'user' } },
    });
    expect(first.event.seq).toBe(0);
    expect(first.log).toHaveLength(1);
  });

  it('拒绝跳号、缺失 data 和非法信封字段', () => {
    const event = userEvent();
    expect(() => validateDshSessionEventLog([{ ...event, seq: 1 }])).toThrow('does not match');
    expect(() => validateDshSessionEventLog([{ ...event, data: undefined }])).toThrow('data is required');
    expect(() => validateDshSessionEventLog([{ ...event, extra: true }])).toThrow('invalid field');
  });

  it('按官方插件记录契约保留带 ignorable 的 plugin 事件', () => {
    const pluginRecord = {
      type: 'plugin:future.record/state', seq: 1, time: 2, data: { x: 1 }, ignorable: true as const,
    };
    expect(validateDshSessionEventLog([userEvent(), pluginRecord])).toHaveLength(2);
    expect(() => validateDshSessionEventLog([
      userEvent(), { ...pluginRecord, ignorable: undefined },
    ])).toThrow('must be ignorable');
  });

  it('拒绝不合法的 plugin 记录名、表面元数据和非插件 ignorable 事件', () => {
    const pluginRecord = {
      type: 'plugin:future.record', seq: 1, time: 2, data: { x: 1 }, ignorable: true as const,
    };
    expect(() => validateDshSessionEventLog([
      userEvent(), { ...pluginRecord, type: 'plugin:Future/record' },
    ])).toThrow('invalid syntax');
    expect(() => validateDshSessionEventLog([
      userEvent(), { ...pluginRecord, surfaceOp: 'append' as const },
    ])).toThrow('cannot carry surface metadata');
    expect(() => validateDshSessionEventLog([
      userEvent(), { type: 'custom/ignored', seq: 1, time: 2, data: {}, ignorable: true as const },
    ])).toThrow('must use the plugin: namespace');
  });

  it('保留第三方必需的模块增强事件且不允许其进入模型表面', () => {
    const extension = { type: 'extension/required', seq: 1, time: 2, data: { value: 1 } };
    expect(validateDshSessionEventLog([userEvent(), extension])[1].type).toBe('extension/required');
    expect(() => validateDshSessionEventLog([
      userEvent(), { ...extension, surfaceOp: 'append' as const },
    ])).toThrow('cannot carry surface metadata');
  });

  it('区分没有表面消息的助手尝试与已结算助手消息', () => {
    expect(validateDshSessionEventLog([userEvent(), assistantAttemptEvent()])[1].type).toBe('assistant/attempt');
    expect(validateDshSessionEventLog([userEvent(), assistantEvent()])[1].type).toBe('assistant/message');
  });

  it('拒绝助手尝试携带消息字段以及助手消息缺少真实来源', () => {
    const attempt = JSON.parse(JSON.stringify(assistantAttemptEvent())) as { data: Record<string, unknown> };
    attempt.data.message = { id: 'forged' };
    expect(() => validateDshSessionEventLog([userEvent(), attempt as unknown as DshSessionEvent])).toThrow('invalid field');
    const assistant = JSON.parse(JSON.stringify(assistantEvent())) as { data: { message: { source: Record<string, unknown> } } };
    delete assistant.data.message.source.model;
    expect(() => validateDshSessionEventLog([userEvent(), assistant as unknown as DshSessionEvent])).toThrow('model');
  });

  it('只允许已结算助手消息携带 surfaceOp 且拒绝不可信 sourceEventSeqs', () => {
    const attemptWithSurface = { ...assistantAttemptEvent(), surfaceOp: 'append' as const };
    expect(() => validateDshSessionEventLog([userEvent(), attemptWithSurface])).toThrow('surface metadata');
    const { surfaceOp: _surfaceOp, ...messageWithoutSurface } = assistantEvent();
    expect(() => validateDshSessionEventLog([userEvent(), messageWithoutSurface])).toThrow('requires surfaceOp');
    expect(() => validateDshSessionEventLog([
      userEvent(), { ...assistantEvent(), sourceEventSeqs: [0] },
    ])).toThrow('cannot carry sourceEventSeqs');
  });

  it('拒绝把补造字段写入助手消息或 usage', () => {
    const assistant = assistantEvent();
    const broken = JSON.parse(JSON.stringify(assistant)) as unknown as { data: { message: { source: Record<string, unknown> }; usage: Record<string, unknown> } };
    delete broken.data.message.source.provider;
    expect(() => validateDshSessionEventLog([userEvent(), broken])).toThrow('provider');
    const missingOutput = JSON.parse(JSON.stringify(assistant)) as unknown as { data: { usage: Record<string, unknown> } };
    delete missingOutput.data.usage.outputTokens;
    expect(() => validateDshSessionEventLog([userEvent(), missingOutput])).toThrow('outputTokens');
  });

  it('只允许 replace 覆盖当前表面并引用全部被替换节点', () => {
    const first = userEvent();
    const second = assistantEvent();
    const replacement: DshSessionEvent = {
      type: 'system/message', seq: 2, time: 102,
      surfaceOp: { op: 'replace', startSeq: 0, endSeq: 0 }, sourceEventSeqs: [0],
      data: { message: { id: 's1', role: 'system', content: [{ type: 'text', text: 'summary' }], source: { kind: 'system-prompt' } } },
    };
    expect(foldDshSessionSurface([first, second, replacement]).nodes).toEqual([2, 1]);
    expect(() => foldDshSessionSurface([first, second, { ...replacement, sourceEventSeqs: [1] }])).toThrow('shadowed');
  });

  it('校验显式用户重命名的来源和消息序号列表', () => {
    const rename = {
      type: 'session/title', seq: 1, time: 101,
      data: { title: '新标题', messageSeqs: [], source: { kind: 'user' } },
    };
    expect(validateDshSessionEventLog([userEvent(), rename])[1].type).toBe('session/title');
    expect(() => validateDshSessionEventLog([{ ...rename, seq: 0, data: { title: 1, messageSeqs: [], source: { kind: 'user' } } }])).toThrow('title');
  });
});


