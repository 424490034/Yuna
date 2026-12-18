/**
 * @jest-environment node
 */
/**
 * cordisInteractionBridge 单元测试：提问门/审批门事件生命周期与中止语义。
 *
 * 覆盖：
 *   1. 提问卡下发后，答案提交落定即推送撤卡事件
 *   2. 提问等待被中止时推送撤卡事件并按官方口径抛 ASK_ABORTED（不伪造空选择答案）
 *   3. 审批卡下发后，审批门落定（允许/中止）即推送撤卡事件
 */
import {
  createCordisApprovalResolver,
  createCordisUserQuestionAnswerer,
  mapToolApprovalWaitOutcome,
} from '../cordisInteractionBridge';
import {
  configureCordisUserQuestionAnswerer,
  createCordisUserQuestionService,
  resetCordisUserQuestionAnswerer,
} from '../cordisUserQuestionService';
import type { CordisUserQuestionRequest } from '../cordisUserQuestionService';
import { resolveToolApproval, resolveUserInput } from '../../../../chat/agentInteractionCore';
import type { InteractionUserInputRequest } from '../../../../chat/agentInteractionCore';

/** 收集推送事件的来源工厂 */
function buildSource(threadId: string, signal: AbortSignal, events: Record<string, unknown>[]) {
  return {
    threadId,
    signal,
    emit: (payload: Record<string, unknown>) => {
      events.push(payload);
    },
  };
}

/** 构造 CUA 审批形态的单题请求 */
function buildCuaQuestion(): CordisUserQuestionRequest {
  return {
    questions: [
      {
        id: 'cua-app-access',
        question: 'Allow computer use to control WPS?',
        detail: '应用访问审批',
        options: [{ label: 'Allow for this session' }, { label: 'Deny' }],
      },
    ],
  };
}

describe('createCordisUserQuestionAnswerer', () => {
  it('答案提交落定后返回答案并推送撤卡事件', async () => {
    const events: Record<string, unknown>[] = [];
    const controller = new AbortController();
    const answerer = createCordisUserQuestionAnswerer(
      buildSource('bridge-q1', controller.signal, events),
    );
    const pending = Promise.resolve(answerer(buildCuaQuestion()));
    const requestEvent = events.find((event) => event.type === 'user_input_request');
    expect(requestEvent).toBeDefined();
    const request = requestEvent?.request as InteractionUserInputRequest;
    expect(resolveUserInput(request.requestId, { data: { 'cua-app-access': 'Allow for this session' } })).toBe('resolved');
    await expect(pending).resolves.toEqual({
      answers: [{ id: 'cua-app-access', selected: ['Allow for this session'] }],
    });
    expect(events.map((event) => event.type)).toEqual(['user_input_request', 'user_input_dismissed']);
    expect(events[1]).toMatchObject({ threadId: 'bridge-q1', requestId: request.requestId });
  });

  it('等待被中止时推送撤卡事件并抛 ASK_ABORTED', async () => {
    const events: Record<string, unknown>[] = [];
    const controller = new AbortController();
    const answerer = createCordisUserQuestionAnswerer(
      buildSource('bridge-q2', controller.signal, events),
    );
    const pending = Promise.resolve(answerer({ ...buildCuaQuestion(), signal: controller.signal }));
    expect(events.map((event) => event.type)).toEqual(['user_input_request']);
    const requestId = (events[0]?.request as InteractionUserInputRequest).requestId;
    controller.abort();
    await expect(pending).rejects.toMatchObject({ code: 'ASK_ABORTED' });
    expect(events.map((event) => event.type)).toEqual(['user_input_request', 'user_input_dismissed']);
    expect(events[1]).toMatchObject({ threadId: 'bridge-q2', requestId });
  });

  it('经问答服务调用时中止同样映射为 ASK_ABORTED', async () => {
    const events: Record<string, unknown>[] = [];
    const controller = new AbortController();
    const answerer = createCordisUserQuestionAnswerer(
      buildSource('bridge-q3', controller.signal, events),
    );
    const service = createCordisUserQuestionService({
      waterfall: async () => undefined,
    });
    configureCordisUserQuestionAnswerer(answerer);
    try {
      const pending = service.ask({ ...buildCuaQuestion(), signal: controller.signal });
      // info 等待服务走完 waterfall await 并进入宿主应答器（同步下发提问卡）
      await Promise.resolve();
      expect(events.map((event) => event.type)).toEqual(['user_input_request']);
      controller.abort();
      await expect(pending).rejects.toMatchObject({ code: 'ASK_ABORTED' });
      expect(events.map((event) => event.type)).toEqual(['user_input_request', 'user_input_dismissed']);
    } finally {
      resetCordisUserQuestionAnswerer();
    }
  });
});

describe('createCordisApprovalResolver', () => {
  it('审批允许后推送撤卡事件并返回 allowed-once', async () => {
    const events: Record<string, unknown>[] = [];
    const controller = new AbortController();
    const resolver = createCordisApprovalResolver(buildSource('bridge-a1', controller.signal, events));
    const pending = Promise.resolve(
      resolver({
        agent: { session: {} },
        toolName: 'run_command',
        reason: '需要执行命令',
      }),
    );
    expect(events.map((event) => event.type)).toEqual(['tool_approval_request']);
    const approvalId = String(events[0]?.approvalId);
    expect(resolveToolApproval(approvalId, true)).toBe(true);
    await expect(pending).resolves.toBe('allowed-once');
    expect(events.map((event) => event.type)).toEqual([
      'tool_approval_request',
      'tool_approval_dismissed',
    ]);
    expect(events[1]).toMatchObject({ threadId: 'bridge-a1', approvalId });
  });

  it('审批等待被中止时推送撤卡事件并返回 cancelled', async () => {
    const events: Record<string, unknown>[] = [];
    const controller = new AbortController();
    const resolver = createCordisApprovalResolver(buildSource('bridge-a2', controller.signal, events));
    const pending = Promise.resolve(
      resolver({
        agent: { session: {} },
        toolName: 'run_command',
        signal: controller.signal,
      }),
    );
    expect(events.map((event) => event.type)).toEqual(['tool_approval_request']);
    controller.abort();
    await expect(pending).resolves.toBe('cancelled');
    expect(events.map((event) => event.type)).toEqual([
      'tool_approval_request',
      'tool_approval_dismissed',
    ]);
  });

  it('审批等超过时映射为 cancelled（与用户显式拒绝区分）', async () => {
    jest.useFakeTimers();
    const events: Record<string, unknown>[] = [];
    const controller = new AbortController();
    const source = { ...buildSource('bridge-a3', controller.signal, events), approvalTimeoutMs: 500 };
    const resolver = createCordisApprovalResolver(source);
    const pending = Promise.resolve(
      resolver({ agent: { session: {} }, toolName: 'use_system_input' }),
    );
    expect(events.map((event) => event.type)).toEqual(['tool_approval_request']);
    jest.advanceTimersByTime(500);
    await expect(pending).resolves.toBe('cancelled');
    expect(events.map((event) => event.type)).toEqual([
      'tool_approval_request',
      'tool_approval_dismissed',
    ]);
    jest.useRealTimers();
  });

  it('审批终态映射四态词表', () => {
    expect(mapToolApprovalWaitOutcome('approved')).toBe('allowed-once');
    expect(mapToolApprovalWaitOutcome('session-memory')).toBe('allowed-once');
    expect(mapToolApprovalWaitOutcome('denied')).toBe('rejected');
    expect(mapToolApprovalWaitOutcome('timeout')).toBe('cancelled');
    expect(mapToolApprovalWaitOutcome('cancelled')).toBe('cancelled');
  });
});
