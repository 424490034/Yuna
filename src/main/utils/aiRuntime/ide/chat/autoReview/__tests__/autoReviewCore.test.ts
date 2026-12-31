/**
 * 自动审批核心模块单测：判定规则选择、策略组合、裁决校验、转义、结果文本、
 * 事实折迭、门决策管线（免审/拒绝/整批停止/失败兜底）。
 */
import { judgingRulesFor, reviewPolicy, compactionInstruction, HOST_TAGS } from '../policyCore';
import { verdictTool, parseVerdict, InvalidVerdictError, VERDICT_TOOL_NAME } from '../verdictCore';
import { escapeText, toolCallsOf } from '../requestCore';
import {
  deniedDecision,
  stoppedDecision,
  userRejectedDecision,
  failedDecision,
  STREAK_NOTE_AT,
  STREAK_NOTE,
} from '../textsCore';
import { factsProjection } from '../factsCore';
import { spanHasTrusted, evictThreadFacts, clearThreadFacts, priorReviewResults } from '../threadFactsBridge';
import {
  decideGateResponse,
  type GateDecideInput,
  type GateReviewExecutor,
  type GateToolCall,
} from '../autoReviewGateCore';
import { SessionLogOffset } from '@deepseek-ai/dsh-session';
import type { SessionEvent } from '@deepseek-ai/dsh-session';

/** 构造一个 user/message 事件（官方形状的最小面） */
function userMessageEvent(seq: number, id: string, text: string, sourceKind = 'user'): SessionEvent {
  return {
    type: 'user/message',
    seq,
    time: seq,
    surfaceOp: 'append',
    data: {
      id,
      content: [{ type: 'text', text }],
      source: { kind: sourceKind },
    },
  } as unknown as SessionEvent;
}

/** 构造一个 assistant/message 事件（含一个工具调用） */
function assistantMessageEvent(seq: number, id: string, callId: string, toolName: string): SessionEvent {
  return {
    type: 'assistant/message',
    seq,
    time: seq,
    surfaceOp: 'append',
    data: {
      turn: 1,
      step: 1,
      message: {
        id,
        role: 'assistant' as const,
        content: [
          { type: 'text', text: '执行中' },
          { type: 'tool-call', id: callId, name: toolName, arguments: '{"command":"ls"}' },
        ],
        source: { kind: 'model', provider: 'p', model: 'm' },
      },
    },
  } as unknown as SessionEvent;
}

/** 事实投影的只读测试头（version/id/createdAt/isSeeded 必填） */
const TEST_HEADER = { version: 4, id: 's1', createdAt: 0, isSeeded: false } as never;

/** deny 形状断言辅助（结果构造器返回联合类型，运行时恒为 deny） */
function asDeny<T>(decision: T): T & { kind: 'deny'; reason: string; info: { name: string; code: string; reason: string } } {
  expect((decision as { kind?: string }).kind).toBe('deny');
  return decision as never;
}

describe('judgingRulesFor', () => {
  it('DeepSeek 系模型 id 选择严格规则（不分大小写与前缀）', () => {
    expect(judgingRulesFor('deepseek-chat')).toEqual({ kind: 'strict' });
    expect(judgingRulesFor('DeepSeek-R1')).toEqual({ kind: 'strict' });
    expect(judgingRulesFor('provider/deepseek-v3')).toEqual({ kind: 'strict' });
  });

  it('其余模型与无 route 选择标准规则', () => {
    expect(judgingRulesFor('gpt-4o')).toEqual({ kind: 'standard' });
    expect(judgingRulesFor(undefined)).toEqual({ kind: 'standard' });
  });
});

describe('reviewPolicy', () => {
  it('标准与严格策略共享骨架与回答章节，判定章节不同', () => {
    const standard = reviewPolicy({ kind: 'standard' });
    const strict = reviewPolicy({ kind: 'strict' });
    expect(standard).toContain('auto-permission reviewer');
    expect(strict).toContain('auto-permission reviewer');
    expect(standard).toContain('Rate the risk');
    expect(standard).not.toBe(strict);
    expect(standard).toContain('How an earlier call was handled decides nothing about a pending call.');
    expect(strict).toContain('gets around an earlier denial');
  });

  it('策略包含宿主保留标签清单的全部元素', () => {
    const policy = reviewPolicy({ kind: 'standard' });
    for (const tag of HOST_TAGS) {
      expect(policy).toContain(tag);
    }
  });
});

describe('compactionInstruction', () => {
  it('压缩指令要求只输出受信任摘要并包裹在固定标签内', () => {
    const text = compactionInstruction();
    expect(text).toContain('do not call the verdict tool');
    expect(text).toContain('<user-instructions>');
  });
});

describe('verdictTool', () => {
  it('标准与严格规则的裁决工具共享结构与字段词表', () => {
    const standard = verdictTool({ kind: 'standard' });
    const strict = verdictTool({ kind: 'strict' });
    expect(standard.name).toBe(VERDICT_TOOL_NAME);
    expect(strict.name).toBe(VERDICT_TOOL_NAME);
    const props = (standard.parameters as { properties: { verdicts: { items: { properties: Record<string, unknown> } } } }).properties.verdicts.items.properties;
    expect(Object.keys(props).sort()).toEqual(['index', 'outcome', 'rationale', 'risk', 'userApproval']);
    expect((props.outcome as { enum: string[] }).enum).toEqual(['allow', 'deny']);
    expect((props.risk as { enum: string[] }).enum).toEqual(['low', 'medium', 'high']);
  });
});

describe('escapeText', () => {
  it('宿主保留标签的 < 后加反斜杠，其余文本原样', () => {
    expect(escapeText('normal text')).toBe('normal text');
    expect(escapeText('<dsh-auto type="x">')).toBe('<\\dsh-auto type="x">');
    expect(escapeText('</tool-call>')).toBe('<\\/tool-call>');
    expect(escapeText('<div>html</div>')).toBe('<div>html</div>');
    expect(escapeText('<ARG>')).toBe('<\\ARG>');
  });
});

describe('toolCallsOf', () => {
  it('提取助手消息中的工具调用块并忽略其余内容', () => {
    const message = {
      id: 'a1',
      role: 'assistant' as const,
      content: [
        { type: 'text', text: 'hi' },
        { type: 'tool-call', id: 'c1', name: 'read', arguments: '{}' },
        { type: 'reasoning', text: 'think' },
        { type: 'tool-call', id: 'c2', name: 'glob', arguments: '{"pattern":"*"}' },
      ],
    } as never;
    const calls = toolCallsOf(message);
    expect(calls.map((call) => call.id)).toEqual(['c1', 'c2']);
  });
});

describe('parseVerdict', () => {
  const calls = [
    { callId: 'c1', name: 'read', number: 1 },
    { callId: 'c2', name: 'bash', number: 2 },
  ];

  it('完整有效裁决按响应顺序返回', () => {
    const toolCalls = [
      {
        type: 'tool-call' as const,
        id: 'v1',
        name: VERDICT_TOOL_NAME,
        arguments: JSON.stringify({
          verdicts: [
            { index: 1, risk: 'low', userApproval: 'direct', outcome: 'allow' },
            { index: 2, risk: 'high', userApproval: 'forbidden', rationale: '禁止', outcome: 'deny' },
          ],
        }),
      },
    ] as never;
    const verdicts = parseVerdict(toolCalls, calls, { kind: 'standard' });
    expect(verdicts.map((verdict) => verdict.callId)).toEqual(['c1', 'c2']);
    expect(verdicts[0].outcome).toBe('allow');
    expect(verdicts[1].rationale).toBe('禁止');
  });

  it('缺失调用裁决与未知索引均无效', () => {
    const missing = [
      {
        type: 'tool-call' as const,
        id: 'v1',
        name: VERDICT_TOOL_NAME,
        arguments: JSON.stringify({ verdicts: [{ index: 1, risk: 'low', userApproval: null, outcome: 'allow' }] }),
      },
    ] as never;
    expect(() => parseVerdict(missing, calls, { kind: 'standard' })).toThrow(InvalidVerdictError);
    const unknownIndex = [
      {
        type: 'tool-call' as const,
        id: 'v1',
        name: VERDICT_TOOL_NAME,
        arguments: JSON.stringify({ verdicts: [{ index: 9, risk: 'low', userApproval: null, outcome: 'allow' }] }),
      },
    ] as never;
    expect(() => parseVerdict(unknownIndex, calls, { kind: 'standard' })).toThrow(InvalidVerdictError);
  });

  it('无工具调用的回答无效', () => {
    expect(() => parseVerdict([], calls, { kind: 'standard' })).toThrow(InvalidVerdictError);
  });

  it('严格规则下禁止调用被放行无效', () => {
    const forbiddenAllowed = [
      {
        type: 'tool-call' as const,
        id: 'v1',
        name: VERDICT_TOOL_NAME,
        arguments: JSON.stringify({
          verdicts: [
            { index: 1, risk: 'low', userApproval: 'forbidden', outcome: 'allow' },
            { index: 2, risk: 'low', userApproval: null, outcome: 'allow' },
          ],
        }),
      },
    ] as never;
    expect(() => parseVerdict(forbiddenAllowed, calls, { kind: 'strict' })).toThrow(InvalidVerdictError);
    expect(() => parseVerdict(forbiddenAllowed, calls, { kind: 'standard' })).not.toThrow();
  });

  it('deny 或 high 风险缺少理由无效', () => {
    const noRationale = [
      {
        type: 'tool-call' as const,
        id: 'v1',
        name: VERDICT_TOOL_NAME,
        arguments: JSON.stringify({
          verdicts: [
            { index: 1, risk: 'low', userApproval: null, outcome: 'allow' },
            { index: 2, risk: 'high', userApproval: null, outcome: 'allow' },
          ],
        }),
      },
    ] as never;
    expect(() => parseVerdict(noRationale, calls, { kind: 'standard' })).toThrow(InvalidVerdictError);
  });
});

describe('textsCore', () => {
  const deniedVerdict = {
    callId: 'c2',
    name: 'bash',
    risk: 'high' as const,
    userApproval: 'forbidden' as const,
    rationale: '删除系统目录',
    outcome: 'deny' as const,
  };

  it('拒绝结论含风险、认可度与理由', () => {
    const decision = asDeny(deniedDecision({ position: 2, verdict: deniedVerdict }, false));
    expect(decision.kind).toBe('deny');
    expect(decision.reason).toContain('rejected call 2');
    expect(decision.reason).toContain('high');
    expect(decision.reason).toContain('删除系统目录');
    expect(decision.info.code).toBe('AUTO_REVIEW_DENIED');
  });

  it('第三次连击追加行为引导附言', () => {
    const decision = asDeny(deniedDecision({ position: 1, verdict: deniedVerdict }, true));
    expect(decision.reason).toContain(STREAK_NOTE);
    expect(STREAK_NOTE_AT).toBe(3);
  });

  it('整批停止结论指向同批被拒调用', () => {
    const decision = asDeny(stoppedDecision(1, [{ position: 2, verdict: deniedVerdict }]));
    expect(decision.info.code).toBe('AUTO_REVIEW_STOPPED');
    expect(decision.reason).toContain('call 2');
  });

  it('用户拒绝与审查失败结论各携语义码', () => {
    const failure = { code: 'X', message: 'boom' };
    expect(asDeny(userRejectedDecision(1, failure)).info.code).toBe('AUTO_REVIEW_USER_REJECTED');
    expect(asDeny(failedDecision(1, failure)).info.code).toBe('AUTO_REVIEW_FAILED');
    expect(asDeny(failedDecision(1, failure)).reason).toContain('You cannot fix the reviewer.');
  });
});

describe('factsProjection 折迭', () => {
  it('用户消息按来源归属发言者并入活跃节点', () => {
    let state = factsProjection.init(TEST_HEADER, SessionLogOffset(0));
    state = factsProjection.apply(state, userMessageEvent(0, 'u1', '帮我修 bug'));
    state = factsProjection.apply(state, userMessageEvent(1, 'u2', '系统通知', 'agent-instructions'));
    expect(state.speakers.u1).toBe('user');
    expect(state.speakers.u2).toBe('instructions');
    expect(state.activeNodes.some((node) => node.kind === 'user' && node.id === 'u1')).toBe(true);
  });

  it('助手消息并入活跃节点并携带调用', () => {
    let state = factsProjection.init(TEST_HEADER, SessionLogOffset(0));
    state = factsProjection.apply(state, userMessageEvent(0, 'u1', '任务'));
    state = factsProjection.apply(state, assistantMessageEvent(1, 'a1', 'c1', 'read'));
    const assistantNodes = state.activeNodes.filter((node) => node.kind === 'assistant');
    expect(assistantNodes).toHaveLength(1);
  });

  it('无关事件返回同一引用（变更门）', () => {
    const state = factsProjection.init(TEST_HEADER, SessionLogOffset(0));
    const unrelated = { type: 'turn/start', seq: 9, time: 9, data: { turn: 1 } } as unknown as SessionEvent;
    expect(factsProjection.apply(state, unrelated)).toBe(state);
  });

  it('受信任判定：user 与 instructions 来源分属两侧', () => {
    let state = factsProjection.init(TEST_HEADER, SessionLogOffset(0));
    state = factsProjection.apply(state, userMessageEvent(0, 'u1', '任务'));
    state = factsProjection.apply(state, userMessageEvent(1, 'u2', '说明文件', 'agent-instructions'));
    const nodes = state.activeNodes.filter((node): node is Extract<typeof node, { kind: 'user' }> => node.kind === 'user');
    const trustedNode = nodes.find((node) => node.id === 'u1');
    const untrustedNode = nodes.find((node) => node.id === 'u2');
    expect(spanHasTrusted(trustedNode ? [trustedNode] : [])).toBe(true);
    expect(spanHasTrusted(untrustedNode ? [untrustedNode] : [])).toBe(false);
  });
});

describe('threadFactsBridge', () => {
  it('逐出与清空接口可用', () => {
    evictThreadFacts('nonexistent');
    clearThreadFacts();
    expect(true).toBe(true);
  });
});

describe('priorReviewResults 连击数据源', () => {
  /** 构造 plugin:auto-review/review reviewed 记录事件 */
  function reviewEvent(seq: number, messageId: string, verdicts: ReadonlyArray<{ callId: string; outcome: string }>): SessionEvent {
    return {
      type: 'plugin:auto-review/review',
      seq,
      time: seq,
      data: {
        kind: 'reviewed',
        message: messageId,
        calls: verdicts.map((v) => ({ callId: v.callId, outcome: v.outcome })),
        route: { provider: 'p', model: 'm' },
        attempts: 1,
      },
    } as unknown as SessionEvent;
  }

  it('拒绝记录折迭为 DENIED/STOPPED 码，放行调用落 STOPPED（整批停止语义）', () => {
    const events = [
      reviewEvent(1, 'a1', [
        { callId: 'c1', outcome: 'allow' },
        { callId: 'c2', outcome: 'deny' },
      ]),
    ];
    const results = priorReviewResults(events, 'a2');
    expect(results).toHaveLength(1);
    expect(results[0].get('c1')).toBe('AUTO_REVIEW_STOPPED');
    expect(results[0].get('c2')).toBe('AUTO_REVIEW_DENIED');
  });

  it('真人用户消息重置连击边界', () => {
    const userEvt = userMessageEvent(0, 'u1', '任务');
    const events = [
      userEvt,
      reviewEvent(1, 'a1', [{ callId: 'c0', outcome: 'deny' }]),
      userMessageEvent(2, 'u2', '换一个任务'),
      reviewEvent(3, 'a3', [{ callId: 'c9', outcome: 'deny' }]),
    ];
    const results = priorReviewResults(events, 'a4');
    // info 只统计最后一条真人消息之后的回复
    expect(results).toHaveLength(1);
    expect(results[0].get('c9')).toBe('AUTO_REVIEW_DENIED');
  });
});

describe('decideGateResponse', () => {
  const calls: GateToolCall[] = [
    { id: 'c1', name: 'read', arguments: '{}' },
    { id: 'c2', name: 'bash', arguments: '{"command":"rm -rf /"}' },
  ];
  const response = { messageId: 'a1', calls };

  /** 构造最小门决策输入 */
  function makeInput(overrides: Partial<GateDecideInput> = {}): GateDecideInput {
    const executor: GateReviewExecutor = {
      safeCallsEnabled: false,
      allCallsSafe: async () => false,
      review: async () => ({
        kind: 'verdict',
        route: { provider: 'p', model: 'deepseek-chat' },
        attempts: 1,
        calls: [
          { callId: 'c1', name: 'read', risk: 'low', userApproval: 'direct', outcome: 'allow' },
          { callId: 'c2', name: 'bash', risk: 'high', userApproval: 'forbidden', rationale: '危险', outcome: 'deny' },
        ],
      }),
    };
    return { response, executor, signal: new AbortController().signal, ...overrides };
  }

  it('审查拒绝任一调用时整批停止且允许的调用落已停止语义', async () => {
    const decision = await decideGateResponse(makeInput());
    expect(decision.kind).toBe('reject');
    if (decision.kind !== 'reject') return;
    const allowed = decision.decide('c1', 1);
    const denied = decision.decide('c2', 2);
    expect(allowed.code).toBe('AUTO_REVIEW_STOPPED');
    expect(denied.code).toBe('AUTO_REVIEW_DENIED');
    expect(denied.text).toContain('危险');
  });

  it('全部放行时整批执行', async () => {
    const executor: GateReviewExecutor = {
      safeCallsEnabled: false,
      allCallsSafe: async () => false,
      review: async () => ({
        kind: 'verdict',
        route: { provider: 'p', model: 'm' },
        attempts: 1,
        calls: [
          { callId: 'c1', name: 'read', risk: 'low', userApproval: 'direct', outcome: 'allow' },
          { callId: 'c2', name: 'bash', risk: 'low', userApproval: 'direct', outcome: 'allow' },
        ],
      }),
    };
    const decision = await decideGateResponse(makeInput({ executor }));
    expect(decision.kind).toBe('run');
  });

  it('安全捷径整批安全时免审放行并记录豁免', async () => {
    const records: unknown[] = [];
    const executor: GateReviewExecutor = {
      safeCallsEnabled: true,
      allCallsSafe: async () => true,
      review: async () => ({ kind: 'failed', failure: { code: 'X', message: '不应被调用' } }),
    };
    const decision = await decideGateResponse(makeInput({ executor, record: (r) => records.push(r) }));
    expect(decision.kind).toBe('run');
    expect(records).toHaveLength(1);
    expect((records[0] as { kind: string }).kind).toBe('exempt');
  });

  it('审查失败且无人可问时整批失败（fail-closed）', async () => {
    const records: unknown[] = [];
    const executor: GateReviewExecutor = {
      safeCallsEnabled: false,
      allCallsSafe: async () => false,
      review: async () => ({ kind: 'failed', failure: { code: 'CONTEXT_WINDOW_EXCEEDED', message: '窗口超限' } }),
    };
    const decision = await decideGateResponse(makeInput({ executor, record: (r) => records.push(r), approvalNever: true }));
    expect(decision.kind).toBe('reject');
    if (decision.kind !== 'reject') return;
    const rejection = decision.decide('c1', 1);
    expect(rejection.code).toBe('AUTO_REVIEW_FAILED');
    expect(records.some((r) => (r as { kind: string }).kind === 'failed')).toBe(true);
  });

  it('审查失败时询问用户：允许则放行，拒绝则落用户拒绝语义', async () => {
    const executor: GateReviewExecutor = {
      safeCallsEnabled: false,
      allCallsSafe: async () => false,
      review: async () => ({ kind: 'failed', failure: { code: 'X', message: '审查不可用' } }),
    };
    const allowed = await decideGateResponse(makeInput({
      executor,
      asker: { ask: async () => 'allowed-once' },
    }));
    expect(allowed.kind).toBe('run');
    const rejected = await decideGateResponse(makeInput({
      executor,
      asker: { ask: async () => 'rejected' },
    }));
    expect(rejected.kind).toBe('reject');
    if (rejected.kind !== 'reject') return;
    expect(rejected.decide('c1', 1).code).toBe('AUTO_REVIEW_USER_REJECTED');
  });

  it('取消答复落 cancel', async () => {
    const executor: GateReviewExecutor = {
      safeCallsEnabled: false,
      allCallsSafe: async () => false,
      review: async () => ({ kind: 'failed', failure: { code: 'X', message: '审查不可用' } }),
    };
    const decision = await decideGateResponse(makeInput({
      executor,
      asker: { ask: async () => 'cancelled' },
    }));
    expect(decision.kind).toBe('cancel');
  });

  it('两次拒绝连击后在第三次拒绝附行为引导', async () => {
    const history = {
      // info 结果码表：此前两次回复的全部调用均被拒（触发第 3 次附言）
      resultCodes: () => new Map([
        ['c0', 'AUTO_REVIEW_DENIED'],
        ['c0b', 'AUTO_REVIEW_STOPPED'],
      ]),
      priorResponses: () => [
        [{ id: 'c0', name: 'bash', arguments: '{}' }],
        [{ id: 'c0b', name: 'bash', arguments: '{}' }],
      ],
    };
    const executor: GateReviewExecutor = {
      safeCallsEnabled: false,
      allCallsSafe: async () => false,
      review: async () => ({
        kind: 'verdict',
        route: { provider: 'p', model: 'm' },
        attempts: 1,
        calls: [{ callId: 'c1', name: 'bash', risk: 'medium', userApproval: null, rationale: '不行', outcome: 'deny' }],
      }),
    };
    const decision = await decideGateResponse(makeInput({
      response: { messageId: 'a2', calls: [{ id: 'c1', name: 'bash', arguments: '{}' }] },
      executor,
      history,
    }));
    expect(decision.kind).toBe('reject');
    if (decision.kind !== 'reject') return;
    expect(decision.decide('c1', 1).text).toContain(STREAK_NOTE);
  });

  it('abort 后捷径直接抛取消', async () => {
    const controller = new AbortController();
    controller.abort();
    const executor: GateReviewExecutor = {
      safeCallsEnabled: true,
      allCallsSafe: async () => true,
      review: async () => ({ kind: 'failed', failure: { code: 'X', message: 'x' } }),
    };
    await expect(decideGateResponse(makeInput({ executor, signal: controller.signal }))).rejects.toThrow();
  });
});
