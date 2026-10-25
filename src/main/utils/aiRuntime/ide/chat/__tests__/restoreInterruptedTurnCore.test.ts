/**
 * 中断轮恢复测试（W5.4）
 */
import {
  buildInterruptedTurnMessage,
  buildInterruptedTurnTranscript,
  shouldRestoreInterruptedTurn,
  INTERRUPTED_TURN_RESTORE_WINDOW_MS,
} from '../restoreInterruptedTurnCore';

describe('shouldRestoreInterruptedTurn', () => {
  const checkpoint = { threadId: 't1', updatedAt: 1000, text: '半截产出' };

  it('窗口内且非空时恢复', () => {
    expect(
      shouldRestoreInterruptedTurn(checkpoint, {
        now: 1000 + INTERRUPTED_TURN_RESTORE_WINDOW_MS - 1,
      }),
    ).toBe(true);
  });

  it('过期或空内容不恢复', () => {
    expect(
      shouldRestoreInterruptedTurn(checkpoint, {
        now: 1000 + INTERRUPTED_TURN_RESTORE_WINDOW_MS + 1,
      }),
    ).toBe(false);
    expect(
      shouldRestoreInterruptedTurn({ threadId: 't1', updatedAt: 1000, text: ' ' }, { now: 2000 }),
    ).toBe(false);
    expect(shouldRestoreInterruptedTurn(undefined, { now: 2000 })).toBe(false);
  });

  it('开关关闭不恢复', () => {
    expect(shouldRestoreInterruptedTurn(checkpoint, { now: 2000, enabled: false })).toBe(false);
  });

  it('恢复消息标记失败并保留 partial', () => {
    const message = buildInterruptedTurnMessage(checkpoint);
    expect(message.role).toBe('assistant');
    expect(message.status).toBe('failed');
    expect(message.content).toContain('半截产出');
    expect(message.content).toContain('中断');
  });
});

describe('buildInterruptedTurnMessage · 结构化优先', () => {
  /** 含未完成工具调用的结构化载荷 */
  const structured = JSON.stringify({
    _asyncAssistant: 1,
    v: 1,
    parts: [
      { type: 'text', text: '已读取入口文件' },
      {
        type: 'tool',
        toolUseId: 'call-1',
        name: 'read_file',
        args: { path: 'a.ts' },
        result: '',
        success: false,
      },
    ],
  });

  it('保留结构化工具块（未完成调用由回放层合成结果）', () => {
    const message = buildInterruptedTurnMessage({
      threadId: 't1',
      updatedAt: 1,
      text: '已读取入口文件',
      structured,
    });
    expect(message.content).toBe(structured);
    expect(message.status).toBe('failed');
  });

  it('旧记录缺少结构化字段时降级纯文本产出', () => {
    const message = buildInterruptedTurnMessage({
      threadId: 't1',
      updatedAt: 1,
      text: '半截产出',
      structured: '{ broken',
    });
    expect(message.content).toContain('半截产出');
    expect(message.content).toContain('中断');
  });

  it('续跑转录由结构化工具轨迹生成并标注未完成调用', () => {
    const transcript = buildInterruptedTurnTranscript({
      threadId: 't1',
      updatedAt: 1,
      text: '已读取入口文件',
      structured,
    });
    expect(transcript).toContain('[tool] read_file');
    expect(transcript).not.toContain('[result] read_file');
  });

  it('缺少结构化时以纯文本作为续跑转录', () => {
    expect(
      buildInterruptedTurnTranscript({ threadId: 't1', updatedAt: 1, text: '半截产出' }),
    ).toBe('半截产出');
    expect(buildInterruptedTurnTranscript({ threadId: 't1', updatedAt: 1, text: '  ' })).toBeNull();
  });
});
