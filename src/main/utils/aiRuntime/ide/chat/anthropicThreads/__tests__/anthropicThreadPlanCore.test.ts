/**
 * @jest-environment node
 */
// info anthropicThreadPlanCore 单元测试 — 请求装配、状态推进、断点保留与错误识别

import {
  classifyAnthropicThreadError,
  continueBreakpoints,
  createAnthropicThreadChain,
  createAnthropicThreadTurnState,
  extendsConversation,
  isThreadable,
  planAnthropicThreadRequest,
  recoverAnthropicThread,
  settleAnthropicThread,
  ANTHROPIC_THREAD_REUSE_WINDOW_MS,
} from '../anthropicThreadPlanCore';
import type { AnthropicThreadMessage } from '../anthropicThreadTypes';

/** 基础请求体 */
function baseBody(overrides?: Record<string, unknown>): Record<string, unknown> {
  return {
    model: 'claude-sonnet-4-5',
    system: [{ type: 'text', text: 'sys' }],
    tools: [{ name: 'read', input_schema: { type: 'object' } }],
    messages: [{ role: 'user', content: 'hi' }],
    stream: true,
    ...overrides,
  };
}

/** 助手文本消息 */
function assistantText(text: string): AnthropicThreadMessage {
  return { role: 'assistant', content: [{ type: 'text', text }] };
}

describe('isThreadable', () => {
  it('普通请求可线程化', () => {
    expect(isThreadable(baseBody())).toBe(true);
  });

  it('压缩/一次性消息/非保留类上下文编辑不可线程化', () => {
    expect(isThreadable(baseBody({ compaction: true }))).toBe(false);
    expect(
      isThreadable(baseBody({ messages: [{ role: 'user', content: 'hi', clear_at: 'next_user_message' }] })),
    ).toBe(false);
    expect(
      isThreadable(
        baseBody({ context_management: { edits: [{ type: 'clear_tool_uses_20250919' }] } }),
      ),
    ).toBe(false);
    expect(
      isThreadable(baseBody({ context_management: { edits: [{ type: 'clear_thinking_20251015' }] } })),
    ).toBe(true);
  });
});

describe('planAnthropicThreadRequest / settleAnthropicThread', () => {
  it('首次请求 create，settle 后锚点记录完整会话', () => {
    const chain = createAnthropicThreadChain();
    const state = createAnthropicThreadTurnState(chain);
    const request = planAnthropicThreadRequest(state, baseBody(), '');
    expect(request?.kind).toBe('create');
    expect(request?.body.thread).toEqual({ type: 'create' });

    settleAnthropicThread(state, { messageId: 'msg_1', message: assistantText('A') });
    expect(chain.anchor?.messageId).toBe('msg_1');
    expect(chain.anchor?.messages).toHaveLength(2);
  });

  it('历史仅追加时 continue：只发追加消息并携带 previous_message_id', () => {
    const chain = createAnthropicThreadChain();
    const state = createAnthropicThreadTurnState(chain);
    planAnthropicThreadRequest(state, baseBody(), '');
    settleAnthropicThread(state, { messageId: 'msg_1', message: assistantText('A') });

    const nextState = createAnthropicThreadTurnState(chain);
    const nextBody = baseBody({
      messages: [
        { role: 'user', content: 'hi' },
        assistantText('A'),
        { role: 'user', content: 'bye' },
      ],
    });
    const request = planAnthropicThreadRequest(nextState, nextBody, '');
    expect(request?.kind).toBe('continue');
    expect((request?.body.messages as unknown[]).length).toBe(1);
    expect(request?.body.thread).toEqual({ type: 'continue', previous_message_id: 'msg_1' });
    // info continue 不重发 system/tools（其断点由服务端线程保留）
    expect(request?.body.system).toBeUndefined();
    expect(request?.body.tools).toBeUndefined();
  });

  it('固定字段变化或超出复用窗口时重新 create', () => {
    const chain = createAnthropicThreadChain();
    const state = createAnthropicThreadTurnState(chain);
    planAnthropicThreadRequest(state, baseBody(), '');
    settleAnthropicThread(state, { messageId: 'msg_1', message: assistantText('A') }, 1000);

    const changed = createAnthropicThreadTurnState(chain);
    const changedBody = baseBody({
      system: [{ type: 'text', text: 'other' }],
      messages: [{ role: 'user', content: 'hi' }, assistantText('A'), { role: 'user', content: 'bye' }],
    });
    expect(planAnthropicThreadRequest(changed, changedBody, '', 2000)?.kind).toBe('create');

    const expired = createAnthropicThreadTurnState(chain);
    const appended = baseBody({
      messages: [{ role: 'user', content: 'hi' }, assistantText('A'), { role: 'user', content: 'bye' }],
    });
    const later = 1000 + ANTHROPIC_THREAD_REUSE_WINDOW_MS + 1;
    expect(planAnthropicThreadRequest(expired, appended, '', later)?.kind).toBe('create');
  });

  it('同一请求体重试返回同一规划（不重复认领）', () => {
    const chain = createAnthropicThreadChain();
    const state = createAnthropicThreadTurnState(chain);
    const body = baseBody();
    const first = planAnthropicThreadRequest(state, body, '');
    const second = planAnthropicThreadRequest(state, body, '');
    expect(second).toBe(first);
  });
});

describe('extendsConversation', () => {
  it('忽略 cache_control 差异的追加判定', () => {
    const held: AnthropicThreadMessage[] = [
      { role: 'user', content: [{ type: 'text', text: 'hi', cache_control: { type: 'ephemeral' } }] },
    ];
    const next: AnthropicThreadMessage[] = [
      { role: 'user', content: [{ type: 'text', text: 'hi' }] },
      { role: 'assistant', content: [{ type: 'text', text: 'A' }] },
    ];
    expect(extendsConversation(next, held)).toBe(true);
    expect(extendsConversation([...held], held)).toBe(false);
  });
});

describe('continueBreakpoints', () => {
  it('保留最新断点并为首个追加块补断点，其余剥离', () => {
    const appended: AnthropicThreadMessage[] = [
      {
        role: 'user',
        content: [
          { type: 'text', text: 'a', cache_control: { type: 'ephemeral' } },
          { type: 'text', text: 'b', cache_control: { type: 'ephemeral' } },
          { type: 'text', text: 'c', cache_control: { type: 'ephemeral', ttl: '1h' } },
        ],
      },
    ];
    const result = continueBreakpoints(appended);
    const blocks = result[0].content as Array<Record<string, unknown>>;
    // info 首个追加块已有断点则原样保留；中间多余断点剥离；最新断点保留
    expect(blocks[0].cache_control).toEqual({ type: 'ephemeral' });
    expect(blocks[1].cache_control).toBeUndefined();
    expect(blocks[2].cache_control).toEqual({ type: 'ephemeral', ttl: '1h' });
  });
});

describe('错误识别与恢复', () => {
  it('线程错误码识别（400/404 语义）', () => {
    expect(classifyAnthropicThreadError({ status: 400, code: 'thread_not_found', message: '' })).toBe(
      'thread_not_found',
    );
    expect(classifyAnthropicThreadError({ status: 404, message: 'thread_not_found' })).toBe(
      'thread_not_found',
    );
    expect(classifyAnthropicThreadError({ status: 404, message: 'model not found' })).toBeUndefined();
    expect(
      classifyAnthropicThreadError({ status: 400, message: 'previous_message_id is required' }),
    ).toBe('thread_invalid_request');
    expect(classifyAnthropicThreadError({ status: 500, message: 'thread' })).toBeUndefined();
  });

  it('continue 被拒全量重放一次，第二次被拒禁用线程', () => {
    const chain = createAnthropicThreadChain();
    const state = createAnthropicThreadTurnState(chain);
    planAnthropicThreadRequest(state, baseBody(), '');
    settleAnthropicThread(state, { messageId: 'msg_1', message: assistantText('A') });

    const nextState = createAnthropicThreadTurnState(chain);
    planAnthropicThreadRequest(
      nextState,
      baseBody({
        messages: [{ role: 'user', content: 'hi' }, assistantText('A'), { role: 'user', content: 'bye' }],
      }),
      '',
    );
    expect(recoverAnthropicThread(nextState, { status: 404, message: 'thread_not_found' })).toBe('replay');
    const replay = planAnthropicThreadRequest(nextState, baseBody(), '');
    expect(replay?.kind).toBe('create');

    const thirdState = createAnthropicThreadTurnState(chain);
    planAnthropicThreadRequest(
      thirdState,
      baseBody({
        messages: [{ role: 'user', content: 'hi' }, assistantText('A'), { role: 'user', content: 'bye' }],
      }),
      '',
    );
    expect(recoverAnthropicThread(thirdState, { status: 400, code: 'thread_not_found', message: '' })).toBe(
      'unthreaded',
    );
    expect(chain.disabled).toBe(true);
  });

  it('关闭失效重建时直接去线程化', () => {
    const chain = createAnthropicThreadChain();
    const state = createAnthropicThreadTurnState(chain, { rebuildOnInvalid: false });
    planAnthropicThreadRequest(state, baseBody(), '');
    expect(recoverAnthropicThread(state, { status: 400, message: 'previous_message_id missing' })).toBe(
      'unthreaded',
    );
  });
});
