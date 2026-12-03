/**
 * 中断轮恢复测试（W5.4）
 */
import {
  buildInterruptedTurnCheckpointKey,
  buildInterruptedTurnMessage,
  buildInterruptedTurnRestorePlan,
  buildInterruptedTurnTranscript,
  buildUnfinishedTailMessage,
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

describe('buildInterruptedTurnRestorePlan · 顺序与幂等', () => {
  /** 含未完成工具调用的检查点 */
  const checkpoint = {
    threadId: 't1',
    updatedAt: 1,
    text: '已读取入口文件',
    structured: JSON.stringify({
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
    }),
  };

  it('恢复动作固定先落记录再 salvage', () => {
    const plan = buildInterruptedTurnRestorePlan({ checkpoint, messages: [], now: 2 });
    expect(plan.actions).toEqual(['restore-record', 'salvage']);
    expect(plan.record?.status).toBe('failed');
    expect(plan.transcript).toContain('[tool] read_file');
    expect(plan.actions.indexOf('restore-record')).toBeLessThan(
      plan.actions.indexOf('salvage'),
    );
  });

  it('无续跑转录时仅恢复记录', () => {
    const plan = buildInterruptedTurnRestorePlan({
      checkpoint: { threadId: 't1', updatedAt: 1, text: '  ' },
      messages: [],
      now: 2,
    });
    expect(plan.actions).toEqual([]);
    expect(plan.clear).toBe(true);
  });

  it('二次/并发恢复幂等：已恢复键不再插入记录', () => {
    const restoredKeys = new Set<string>();
    const first = buildInterruptedTurnRestorePlan({
      checkpoint,
      messages: [],
      restoredKeys,
      now: 2,
    });
    expect(first.record).not.toBeNull();
    restoredKeys.add(first.key);
    const second = buildInterruptedTurnRestorePlan({
      checkpoint,
      messages: [],
      restoredKeys,
      now: 2,
    });
    expect(second.actions).toEqual([]);
    expect(second.record).toBeNull();
    expect(second.duplicate).toBe(true);
  });

  it('已启动的空检查点恢复为失败占位（首 step 前中断不丢轮）', () => {
    const started = { threadId: 't-started', updatedAt: 1, text: '', started: true };
    expect(shouldRestoreInterruptedTurn(started, { now: 2 })).toBe(true);
    const plan = buildInterruptedTurnRestorePlan({ checkpoint: started, messages: [], now: 2 });
    expect(plan.actions).toEqual(['restore-record']);
    expect(plan.record?.status).toBe('failed');
    expect(plan.record?.content).toContain('中断轮未产出可读文本');
  });

  it('线程已有同内容记录时不再重复插入', () => {
    const restored = buildInterruptedTurnMessage(checkpoint);
    const plan = buildInterruptedTurnRestorePlan({
      checkpoint,
      messages: [{ role: 'assistant', content: restored.content }],
      now: 2,
    });
    expect(plan.actions).toEqual([]);
    expect(plan.duplicate).toBe(true);
  });

  it('旧检查点缺少代次时按 0 兼容', () => {
    const key = buildInterruptedTurnCheckpointKey(checkpoint);
    expect(key.startsWith(`t1\u00000\u0000`)).toBe(true);
    const plan = buildInterruptedTurnRestorePlan({ checkpoint, messages: [], now: 2 });
    expect(plan.record).not.toBeNull();
  });

  it('过期检查点不恢复且要求清理', () => {
    const plan = buildInterruptedTurnRestorePlan({
      checkpoint,
      messages: [],
      now: checkpoint.updatedAt + INTERRUPTED_TURN_RESTORE_WINDOW_MS + 1,
    });
    expect(plan.actions).toEqual([]);
    expect(plan.clear).toBe(true);
  });
});

describe('buildUnfinishedTailMessage', () => {
  it('尾部停在用户消息时补失败占位', () => {
    const record = buildUnfinishedTailMessage([
      { role: 'assistant', content: '上一轮回复' },
      { role: 'user', content: '新问题' },
    ]);
    expect(record?.status).toBe('failed');
    expect(record?.content).toContain('中断');
  });

  it('尾部已有助手回复时不补占位', () => {
    expect(
      buildUnfinishedTailMessage([
        { role: 'user', content: '问题' },
        { role: 'assistant', content: '回复' },
      ]),
    ).toBeNull();
  });

  it('系统通知与压缩卡不算未完成轮', () => {
    expect(
      buildUnfinishedTailMessage([{ role: 'user', content: '<system-notice>队列提示' }]),
    ).toBeNull();
    expect(
      buildUnfinishedTailMessage([
        { role: 'user', content: '压缩摘要', meta: { compaction: { level: 'summary' } } },
      ]),
    ).toBeNull();
  });

  it('侧栏起始上下文注入消息不算未完成轮', () => {
    expect(
      buildUnfinishedTailMessage([
        { role: 'user', content: '以下是主对话最近进展，供参考：…', meta: { sideContext: true } },
      ]),
    ).toBeNull();
  });
});
