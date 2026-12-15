/**
 * 中断轮恢复测试（W5.4）
 */
import {
  buildInterruptedTurnCheckpointKey,
  buildInterruptedTurnMessage,
  buildInterruptedTurnRestoreEmissions,
  buildInterruptedTurnRestorePlan,
  buildInterruptedTurnTranscript,
  buildReplayGuardNotice,
  buildRestoredSubagentsNotice,
  buildUnfinishedTailMessage,
  collectStartedToolCallIds,
  lastToolBatchStarted,
  selectContinuingSubagentsForLastBatch,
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
          result: '读取完成',
          success: true,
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

  it('语音讨论 Brief 卡片消息不算未完成轮', () => {
    expect(
      buildUnfinishedTailMessage([
        { role: 'assistant', content: '上一轮回复' },
        { role: 'user', content: '', meta: { voiceBrief: { sessionId: 'disc-1' } } },
      ]),
    ).toBeNull();
  });
});

describe('中断恢复重放语义（P0-03）', () => {
  /** 构造含单个工具块的检查点 */
  function checkpointWithTool(options: {
    result: string;
    success: boolean;
    startedToolCallIds?: readonly string[];
  }) {
    return {
      threadId: 't1',
      updatedAt: 1,
      text: '执行中',
      structured: JSON.stringify({
        _asyncAssistant: 1,
        v: 1,
        parts: [
          { type: 'text', text: '执行中' },
          {
            type: 'tool',
            toolUseId: 'call_1',
            name: 'write',
            args: { path: 'a.ts' },
            result: options.result,
            success: options.success,
          },
        ],
      }),
      ...(options.startedToolCallIds ? { startedToolCallIds: options.startedToolCallIds } : {}),
    };
  }

  it('最后一批存在未完成工具块时禁止重放且不产出 salvage', () => {
    const plan = buildInterruptedTurnRestorePlan({
      checkpoint: checkpointWithTool({ result: '', success: false }),
      messages: [],
      now: 2,
    });
    expect(plan.replayToolsAllowed).toBe(false);
    expect(plan.suppressedToolCallIds).toEqual(['call_1']);
    expect(plan.actions).not.toContain('salvage');
  });

  it('最后一批全部完成时允许重放并保留 salvage', () => {
    const plan = buildInterruptedTurnRestorePlan({
      checkpoint: checkpointWithTool({ result: '写入完成', success: true }),
      messages: [],
      now: 2,
    });
    expect(plan.replayToolsAllowed).toBe(true);
    expect(plan.suppressedToolCallIds).toEqual([]);
    expect(plan.actions).toContain('salvage');
  });

  it('startedToolCallIds 命中时即使已有结果也禁止重放', () => {
    const plan = buildInterruptedTurnRestorePlan({
      checkpoint: checkpointWithTool({
        result: '写入完成',
        success: true,
        startedToolCallIds: ['call_1'],
      }),
      messages: [],
      now: 2,
    });
    expect(plan.replayToolsAllowed).toBe(false);
    expect(plan.suppressedToolCallIds).toEqual(['call_1']);
  });

  it('子代理通知只取最后一批交集且不含过期条目', () => {
    const plan = buildInterruptedTurnRestorePlan({
      checkpoint: checkpointWithTool({ result: '', success: false }),
      messages: [],
      now: 2,
      continuingSubagents: { call_1: ['Cut'], call_old: ['Stale'] },
    });
    expect(plan.restoredSubagentIds).toEqual(['Cut']);
    expect(plan.actions).toContain('restored-subagents');
    expect(plan.restoredSubagentsNotice).toContain('Cut');
    expect(plan.restoredSubagentsNotice).not.toContain('Stale');
  });

  it('通知文案声明已中断且禁止重复派发，不声称仍在运行', () => {
    const notice = buildRestoredSubagentsNotice(['Cut', 'Cut', 'Kid']);
    expect(notice).not.toBeNull();
    expect(notice).toContain('已被中断');
    expect(notice).toContain('请勿重新派发');
    expect(notice).toContain('Cut');
    expect(notice).toContain('Kid');
    expect(notice).not.toContain('仍在运行');
    expect(notice).not.toContain('they go on');
  });

  it('旧检查点无结构化字段时零漂移（允许重放、无通知）', () => {
    const plan = buildInterruptedTurnRestorePlan({
      checkpoint: { threadId: 't1', updatedAt: 1, text: '半截产出' },
      messages: [],
      now: 2,
    });
    expect(plan.replayToolsAllowed).toBe(true);
    expect(plan.restoredSubagentIds).toEqual([]);
    expect(plan.restoredSubagentsNotice).toBeNull();
  });

  it('二次恢复仍禁止重放并携带抑制集合', () => {
    const checkpoint = checkpointWithTool({ result: '', success: false });
    const restoredKeys = new Set<string>([buildInterruptedTurnCheckpointKey(checkpoint)]);
    const plan = buildInterruptedTurnRestorePlan({
      checkpoint,
      messages: [],
      restoredKeys,
      now: 2,
    });
    expect(plan.duplicate).toBe(true);
    expect(plan.replayToolsAllowed).toBe(false);
    expect(plan.suppressedToolCallIds).toEqual(['call_1']);
    expect(plan.actions).toEqual([]);
  });

  it('lastToolBatchStarted / selectContinuingSubagentsForLastBatch 纯函数口径', () => {
    const checkpoint = checkpointWithTool({ result: '', success: false });
    expect(lastToolBatchStarted(checkpoint)).toBe(true);
    expect(selectContinuingSubagentsForLastBatch(checkpoint, { call_1: ['Cut', 'Cut'] })).toEqual([
      'Cut',
    ]);
  });

  it('collectStartedToolCallIds 只提取结果未知的已启动调用', () => {
    const structured = JSON.stringify({
      _asyncAssistant: 1,
      v: 1,
      parts: [
        { type: 'tool', toolUseId: 'c1', name: 'a', args: {}, result: '', success: false },
        { type: 'tool', toolUseId: 'c2', name: 'b', args: {}, result: 'ok', success: true },
      ],
    });
    expect(collectStartedToolCallIds(structured)).toEqual(['c1']);
    expect(collectStartedToolCallIds(undefined)).toEqual([]);
    expect(collectStartedToolCallIds('{ broken')).toEqual([]);
  });
});

describe('恢复产出装配（P1-01 接线）', () => {
  /** 构造含最后一批工具调用的检查点 */
  function checkpointWithTool(result: string) {
    return {
      threadId: 't1',
      updatedAt: 1,
      text: '执行中',
      structured: JSON.stringify({
        _asyncAssistant: 1,
        v: 1,
        parts: [
          { type: 'text', text: '执行中' },
          {
            type: 'tool',
            toolUseId: 'call_1',
            name: 'write',
            args: { path: 'a.ts' },
            result,
            success: result !== '',
          },
        ],
      }),
    };
  }

  it('未完成批次产出失败记录 + 隐藏子代理通知 + 隐藏重放抑制通知', () => {
    const plan = buildInterruptedTurnRestorePlan({
      checkpoint: checkpointWithTool(''),
      messages: [],
      now: 2,
      continuingSubagents: { call_1: ['Cut'] },
    });
    const emissions = buildInterruptedTurnRestoreEmissions(plan);

    const record = emissions.find((item) => item.kind === 'record');
    expect(record?.role).toBe('assistant');
    expect(record?.status).toBe('failed');
    expect(record?.display).toBeUndefined();

    const subagentNotice = emissions.find((item) => item.kind === 'restored-subagents');
    expect(subagentNotice?.role).toBe('user');
    expect(subagentNotice?.display).toBe(false);
    expect(subagentNotice?.content).toContain('Cut');
    expect(subagentNotice?.content).toContain('请勿重新派发');

    const replayGuard = emissions.find((item) => item.kind === 'replay-guard');
    expect(replayGuard?.role).toBe('user');
    expect(replayGuard?.display).toBe(false);
    expect(replayGuard?.content).toContain('call_1');
    expect(replayGuard?.content).toContain('请勿重新发起或重放');
  });

  it('全部完成的最后一批不产出重放抑制通知', () => {
    const plan = buildInterruptedTurnRestorePlan({
      checkpoint: checkpointWithTool('写入完成'),
      messages: [],
      now: 2,
    });
    const emissions = buildInterruptedTurnRestoreEmissions(plan);
    expect(plan.replayToolsAllowed).toBe(true);
    expect(emissions.some((item) => item.kind === 'replay-guard')).toBe(false);
  });

  it('过期检查点不产出任何消息', () => {
    const plan = buildInterruptedTurnRestorePlan({
      checkpoint: { ...checkpointWithTool(''), updatedAt: 1 },
      messages: [],
      now: INTERRUPTED_TURN_RESTORE_WINDOW_MS + 10,
    });
    expect(plan.actions).toEqual([]);
    expect(plan.duplicate).toBe(false);
    expect(buildInterruptedTurnRestoreEmissions(plan)).toEqual([]);
  });

  it('二次恢复不重复落记录但仍补齐隐藏通知', () => {
    const checkpoint = checkpointWithTool('');
    const restoredKeys = new Set<string>([buildInterruptedTurnCheckpointKey(checkpoint)]);
    const plan = buildInterruptedTurnRestorePlan({
      checkpoint,
      messages: [],
      restoredKeys,
      now: 2,
      continuingSubagents: { call_1: ['Cut'] },
    });
    const emissions = buildInterruptedTurnRestoreEmissions(plan);
    expect(emissions.some((item) => item.kind === 'record')).toBe(false);
    expect(emissions.some((item) => item.kind === 'restored-subagents')).toBe(true);
    expect(emissions.some((item) => item.kind === 'replay-guard')).toBe(true);
  });

  it('重放抑制通知去重、空集返回 null 且不声称仍在运行', () => {
    expect(buildReplayGuardNotice([])).toBeNull();
    expect(buildReplayGuardNotice(['  ', ''])).toBeNull();
    const notice = buildReplayGuardNotice(['call_1', 'call_1', 'call_2']);
    expect(notice).toContain('call_1');
    expect(notice).toContain('call_2');
    expect(notice?.match(/call_1/g)).toHaveLength(1);
    expect(notice).not.toContain('仍在运行');
  });
});
