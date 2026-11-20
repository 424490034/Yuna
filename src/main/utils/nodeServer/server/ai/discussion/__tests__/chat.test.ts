/**
 * chat 单元测试（task 6：LLM 流式回合，注入 mock deps 不触网）
 *
 * @jest-environment node
 *
 * 覆盖简报要求的 7 个用例面：
 * - delta 序列 → llm-delta 广播逐条
 * - 切句后 enqueue 次序（句子与 epoch）
 * - 流结束 assistant message 广播且入历史
 * - Rail 提取成功 → setRail + rail 广播；失败 → 无 rail 广播
 * - 变更检测 changed → pending-change 广播；挂起的 generateOnce 不阻塞回合
 * - abortSignal 中断 → 不做 Rail/变更检测
 * - LLM 抛错 → error(llm-error) 广播
 */

import type { DiscussionEvent, DiscussionMessage } from '../../../../../../../shared/ide/discussionSettings';
import { runDiscussionTurn, type DiscussionTurnDeps, type DiscussionTurnHost } from '../chat';

/** 构造 mock host（收集广播事件、消息历史与 rail 变更） */
function makeHost(options?: {
  rootQuestion?: string;
  abortSignal?: AbortSignal;
}): {
  host: DiscussionTurnHost;
  events: DiscussionEvent[];
  messages: DiscussionMessage[];
  railSetCount: () => number;
  ttsEnqueued: Array<{ sentence: string; epoch: number }>;
} {
  const events: DiscussionEvent[] = [];
  const messages: DiscussionMessage[] = [
    { id: 'u0', role: 'user', kind: 'text', text: '开场' },
  ];
  let railSetCount = 0;
  const ttsEnqueued: Array<{ sentence: string; epoch: number }> = [];
  let idSeq = 1;
  const host: DiscussionTurnHost = {
    getDepth: () => 2,
    getRail: () => ({
      focus: '导出数据流',
      rootQuestion: options?.rootQuestion ?? '未锁定',
      you: '保留进度',
      understanding: '队列缓冲',
      advice: '',
      persisted: false,
    }),
    getMessages: () => messages,
    addMessage: (msg) => {
      messages.push(msg);
    },
    broadcast: (evt) => {
      events.push(evt);
    },
    getTtsQueue: () => ({
      enqueue: (sentence, epoch) => {
        ttsEnqueued.push({ sentence, epoch });
      },
    }),
    getTtsEpoch: () => 3,
    getAbortSignal: () => options?.abortSignal,
    setRail: () => {
      railSetCount += 1;
    },
  };
  // info id 序列注入：闭包计数让每条新消息拿到独立 id
  const originalAdd = host.addMessage;
  host.addMessage = (msg) => {
    if (!msg.id) {
      msg.id = `m${idSeq}`;
      idSeq += 1;
    }
    originalAdd(msg);
  };
  return { host, events, messages, railSetCount: () => railSetCount, ttsEnqueued };
}

/** 构造 mock streamText：逐 delta 吐出指定文本片段 */
function makeStream(parts: string[]): DiscussionTurnDeps['streamText'] {
  return async function* () {
    for (const p of parts) {
      yield { type: 'text-delta' as const, textDelta: p };
    }
  };
}

/** 构造成功 Rail JSON 输出 */
function railJson(): string {
  return JSON.stringify({
    focus: '新焦点',
    rootQuestion: '新根问题',
    you: '新已明确',
    understanding: '新理解',
    advice: '新建议',
    persisted: false,
  });
}

/** 排空微任务队列（挂起 promise 测试的等待窗口） */
async function flushMicro(times = 30): Promise<void> {
  for (let i = 0; i < times; i += 1) {
    await new Promise<void>((r) => {
      setTimeout(r, 0);
    });
  }
}

describe('runDiscussionTurn', () => {
  it('delta 序列 → llm-delta 广播逐条', async () => {
    const { host, events } = makeHost();
    const deps: DiscussionTurnDeps = {
      streamText: makeStream(['你好', '。']),
      generateOnce: async () => 'not-json',
    };
    await runDiscussionTurn(host, { text: '打个招呼' }, deps);
    const deltas = events.filter((e): e is Extract<DiscussionEvent, { type: 'llm-delta' }> => e.type === 'llm-delta');
    expect(deltas.map((d) => d.delta)).toEqual(['你好', '。']);
    expect(deltas[0]?.turnId).toMatch(/^turn-\d+-\d+$/);
  });

  it('切句后 enqueue 次序：句子与 epoch', async () => {
    const { host, ttsEnqueued } = makeHost();
    const deps: DiscussionTurnDeps = {
      streamText: makeStream(['第一句。第二', '句。']),
      generateOnce: async () => 'not-json',
    };
    await runDiscussionTurn(host, { text: '继续' }, deps);
    expect(ttsEnqueued).toEqual([
      { sentence: '第一句。', epoch: 3 },
      { sentence: '第二句。', epoch: 3 },
    ]);
  });

  it('流结束 assistant message 广播且入历史', async () => {
    const { host, events, messages } = makeHost();
    const deps: DiscussionTurnDeps = {
      streamText: makeStream(['完整回复。']),
      generateOnce: async () => 'not-json',
    };
    await runDiscussionTurn(host, { text: '问题' }, deps);
    const msgEvents = events.filter((e): e is Extract<DiscussionEvent, { type: 'message' }> => e.type === 'message');
    expect(msgEvents.length).toBe(2);
    expect(msgEvents[0]?.message.text).toBe('问题');
    expect(msgEvents[1]?.message.role).toBe('assistant');
    expect(msgEvents[1]?.message.text).toBe('完整回复。');
    const lastMsg = messages[messages.length - 1];
    expect(lastMsg?.role).toBe('assistant');
  });

  it('Rail 提取成功 → setRail + rail 广播', async () => {
    const { host, events, railSetCount } = makeHost();
    const deps: DiscussionTurnDeps = {
      streamText: makeStream(['回复。']),
      generateOnce: async () => railJson(),
    };
    await runDiscussionTurn(host, { text: '问题' }, deps);
    expect(railSetCount()).toBe(1);
    const railEvents = events.filter((e): e is Extract<DiscussionEvent, { type: 'rail' }> => e.type === 'rail');
    expect(railEvents.length).toBe(1);
    expect(railEvents[0]?.rail.focus).toBe('新焦点');
  });

  it('Rail 提取失败 → 无 rail 广播', async () => {
    const { host, events } = makeHost();
    const deps: DiscussionTurnDeps = {
      streamText: makeStream(['回复。']),
      generateOnce: async () => '解析不了',
    };
    await runDiscussionTurn(host, { text: '问题' }, deps);
    const railEvents = events.filter((e) => e.type === 'rail');
    expect(railEvents.length).toBe(0);
  });

  it('变更检测 changed → pending-change 广播', async () => {
    const { host, events } = makeHost({ rootQuestion: '旧根问题' });
    const calls: string[] = [];
    const deps: DiscussionTurnDeps = {
      streamText: makeStream(['回复。']),
      generateOnce: async (params) => {
        calls.push(params.prompt.slice(0, 20));
        if (params.prompt.includes('changed')) {
          return '{"changed":true,"newQuestion":"新根问题"}';
        }
        return railJson();
      },
    };
    await runDiscussionTurn(host, { text: '转向' }, deps);
    // info 变更检测为后台任务（void 不阻塞回合），排空微任务后断言
    await flushMicro();
    const changeEvents = events.filter((e): e is Extract<DiscussionEvent, { type: 'pending-change' }> => e.type === 'pending-change');
    expect(changeEvents.length).toBe(1);
    expect(changeEvents[0]?.change.oldQuestion).toBe('旧根问题');
    expect(changeEvents[0]?.change.newQuestion).toBe('新根问题');
    expect(changeEvents[0]?.change.status).toBe('pending');
  });

  it('变更检测挂起不阻塞回合（generateOnce 永不 resolve）', async () => {
    const { host, events } = makeHost({ rootQuestion: '旧根问题' });
    const deps: DiscussionTurnDeps = {
      streamText: makeStream(['回复。']),
      generateOnce: (params) => {
        if (params.prompt.includes('changed')) {
          // info 永不 resolve：模拟 8s 超时前的挂起
          return new Promise<string>(() => {});
        }
        return Promise.resolve(railJson());
      },
    };
    await runDiscussionTurn(host, { text: '转向' }, deps);
    expect(events.some((e) => e.type === 'message')).toBe(true);
    expect(events.some((e) => e.type === 'rail')).toBe(true);
    expect(events.some((e) => e.type === 'pending-change')).toBe(false);
  });

  it('abortSignal 中断 → 不做 Rail/变更检测', async () => {
    const controller = new AbortController();
    const { host, events } = makeHost({ abortSignal: controller.signal });
    let generateCalls = 0;
    const deps: DiscussionTurnDeps = {
      streamText: async function* () {
        yield { type: 'text-delta' as const, textDelta: '部分' };
        controller.abort();
        yield { type: 'text-delta' as const, textDelta: '输出' };
      },
      generateOnce: async () => {
        generateCalls += 1;
        return railJson();
      },
    };
    await runDiscussionTurn(host, { text: '打断我' }, deps);
    expect(generateCalls).toBe(0);
    expect(events.some((e) => e.type === 'rail')).toBe(false);
    expect(events.some((e) => e.type === 'pending-change')).toBe(false);
  });

  it('LLM 抛错 → error(llm-error) 广播且无 assistant 消息', async () => {
    const { host, events, messages } = makeHost();
    const deps: DiscussionTurnDeps = {
      streamText: async function* () {
        yield { type: 'text-delta' as const, textDelta: '开头' };
        throw new Error('上游断流');
      },
      generateOnce: async () => railJson(),
    };
    await runDiscussionTurn(host, { text: '问题' }, deps);
    const errEvents = events.filter((e): e is Extract<DiscussionEvent, { type: 'error' }> => e.type === 'error');
    expect(errEvents.length).toBe(1);
    expect(errEvents[0]?.code).toBe('llm-error');
    expect(messages.some((m) => m.role === 'assistant')).toBe(false);
    expect(messages.some((m) => m.text === '问题')).toBe(true);
  });

  it('附件回合：file 消息入历史并广播', async () => {
    const { host, events, messages } = makeHost();
    const deps: DiscussionTurnDeps = {
      streamText: makeStream(['收到附件。']),
      generateOnce: async () => 'not-json',
    };
    await runDiscussionTurn(host, { attachment: { name: 'a.md', content: '# 内容' } }, deps);
    const first = messages[1];
    expect(first?.kind).toBe('file');
    expect(first?.attachment?.name).toBe('a.md');
    const msgEvents = events.filter((e) => e.type === 'message');
    expect(msgEvents.length).toBe(2);
  });

  it('附件去重：历史尾部已有同名 file 消息（attach- 前缀）→ 跳过入历史与广播', async () => {
    const { host, events, messages } = makeHost();
    // info 模拟核心 handleSessionAttachment 已入历史的 file 消息（id=attach-1，非 msg- 前缀）
    messages.push({
      id: 'attach-1',
      role: 'user',
      kind: 'file',
      text: 'a.md',
      attachment: { name: 'a.md', content: '# 内容' },
      createdAt: 1,
    });
    const deps: DiscussionTurnDeps = {
      streamText: makeStream(['收到附件。']),
      generateOnce: async () => 'not-json',
    };
    await runDiscussionTurn(host, { attachment: { name: 'a.md', content: '# 内容' } }, deps);

    // info file 消息总数仍为 1（chat 未追加 msg- 前缀副本），message 广播只有 assistant 一条
    const fileMsgs = messages.filter((m) => m.kind === 'file');
    expect(fileMsgs).toHaveLength(1);
    expect(fileMsgs[0]?.id).toBe('attach-1');
    const msgEvents = events.filter((e) => e.type === 'message');
    expect(msgEvents).toHaveLength(1);
    expect(msgEvents[0]?.message.role).toBe('assistant');
    // info 回合照常：assistant 回复正常入历史
    expect(messages.some((m) => m.role === 'assistant' && m.text === '收到附件。')).toBe(true);
  });

  it('M6 完整回合后重复相同文本：不跳过（入历史+广播）', async () => {
    const { host, events, messages } = makeHost();
    // info 历史：核心入历史的 user 消息（seg-1）+ 已完成的 assistant 回复（msg- 前缀）
    messages.push({ id: 'seg-1', role: 'user', kind: 'text', text: '同一个问题', createdAt: 1 });
    messages.push({ id: 'msg-1', role: 'assistant', kind: 'text', text: '第一轮回复', createdAt: 2 });
    const deps: DiscussionTurnDeps = {
      streamText: makeStream(['第二轮回复。']),
      generateOnce: async () => 'not-json',
    };
    await runDiscussionTurn(host, { text: '同一个问题' }, deps);

    // info 用户重复提问不被误伤：新 user 消息入历史并广播
    const sameTextMsgs = messages.filter((m) => m.role === 'user' && m.text === '同一个问题');
    expect(sameTextMsgs).toHaveLength(2);
    const msgEvents = events.filter((e) => e.type === 'message' && e.message.text === '同一个问题');
    expect(msgEvents).toHaveLength(1);
    expect(messages.some((m) => m.role === 'assistant' && m.text === '第二轮回复。')).toBe(true);
  });

  it('M6 LLM 出错回合（无 assistant）后相同文本：维持跳过（不双写）', async () => {
    const { host, events, messages } = makeHost();
    // info 历史：核心入历史的 user 消息（seg-1），LLM 出错无 assistant 回复
    messages.push({ id: 'seg-1', role: 'user', kind: 'text', text: '同一个问题', createdAt: 1 });
    const deps: DiscussionTurnDeps = {
      streamText: makeStream(['第二轮回复。']),
      generateOnce: async () => 'not-json',
    };
    await runDiscussionTurn(host, { text: '同一个问题' }, deps);

    // info 尾部同文本 user 后无 assistant：跳过双写，历史仅 1 条
    const sameTextMsgs = messages.filter((m) => m.role === 'user' && m.text === '同一个问题');
    expect(sameTextMsgs).toHaveLength(1);
    const msgEvents = events.filter((e) => e.type === 'message' && e.message.text === '同一个问题');
    expect(msgEvents).toHaveLength(0);
    // info 回合照常：assistant 回复入历史
    expect(messages.some((m) => m.role === 'assistant' && m.text === '第二轮回复。')).toBe(true);
  });

  it('M6 不同文本的新消息：照常入历史（去重仅命中同文本）', async () => {
    const { host, messages } = makeHost();
    messages.push({ id: 'seg-1', role: 'user', kind: 'text', text: '上一个问题', createdAt: 1 });
    const deps: DiscussionTurnDeps = {
      streamText: makeStream(['回复。']),
      generateOnce: async () => 'not-json',
    };
    await runDiscussionTurn(host, { text: '新问题' }, deps);

    expect(messages.some((m) => m.role === 'user' && m.text === '新问题')).toBe(true);
    expect(messages.some((m) => m.role === 'assistant' && m.text === '回复。')).toBe(true);
  });

  it('附件独立路径：历史无同名 file 消息 → 正常入历史（msg- 前缀）', async () => {
    const { host, messages } = makeHost();
    // info 历史尾部是一条非附件的同名文本消息，不应命中附件判重
    messages.push({ id: 'u1', role: 'user', kind: 'text', text: 'a.md' });
    const deps: DiscussionTurnDeps = {
      streamText: makeStream(['收到附件。']),
      generateOnce: async () => 'not-json',
    };
    await runDiscussionTurn(host, { attachment: { name: 'a.md', content: '# 内容' } }, deps);

    const fileMsgs = messages.filter((m) => m.kind === 'file');
    expect(fileMsgs).toHaveLength(1);
    expect(fileMsgs[0]?.id.startsWith('msg-')).toBe(true);
    // info 附件内容进 LLM 上下文（去重不剥离上下文）
    expect(messages.some((m) => m.role === 'assistant' && m.text === '收到附件。')).toBe(true);
  });

  it('generateOnce（Rail 提取/变更检测）收到含历史的 messages', async () => {
    const { host } = makeHost({ rootQuestion: '旧根问题' });
    const seen: Array<{ prompt: string; messages: { role: string; content: string }[] | undefined }> = [];
    const deps: DiscussionTurnDeps = {
      streamText: makeStream(['回复。']),
      generateOnce: async (params) => {
        seen.push({ prompt: params.prompt, messages: params.messages });
        if (params.prompt.includes('changed')) {
          return '{"changed":false,"newQuestion":""}';
        }
        return railJson();
      },
    };
    await runDiscussionTurn(host, { text: '这轮问题' }, deps);
    // info Rail 提取与变更检测都应携带对话历史（修复前仅 system+prompt，LLM 看不到对话）
    expect(seen.length).toBe(2);
    for (const call of seen) {
      expect(call.messages).toBeDefined();
      expect(call.messages?.length).toBeGreaterThanOrEqual(2);
      const contents = call.messages?.map((m) => m.content).join('\n');
      expect(contents).toContain('开场');
      expect(contents).toContain('这轮问题');
      expect(contents).toContain('回复。');
    }
    // info 两条辅助生成 prompt 均不含 [当前讨论状态] 尾块（尾块仅注入流式消息）
    expect(seen[0]?.prompt).not.toContain('[当前讨论状态]');
    expect(seen[1]?.prompt).not.toContain('[当前讨论状态]');
  });

  it('流式 streamText 消息含 Rail 状态尾块', async () => {
    const { host } = makeHost();
    let streamMessages: { role: string; content: string }[] = [];
    const baseStream = makeStream(['回复。']);
    const deps: DiscussionTurnDeps = {
      streamText: (params) => {
        streamMessages = params.messages;
        return baseStream(params);
      },
      generateOnce: async () => 'not-json',
    };
    await runDiscussionTurn(host, { text: '问题' }, deps);
    const last = streamMessages[streamMessages.length - 1];
    expect(last?.role).toBe('user');
    expect(last?.content).toContain('[当前讨论状态]');
    expect(last?.content).toContain('导出数据流');
  });

  it('text+attachment 同传：LLM 输入含正文与附件内容', async () => {
    const { host } = makeHost();
    let streamMessages: { role: string; content: string }[] = [];
    const baseStream = makeStream(['收到。']);
    const deps: DiscussionTurnDeps = {
      streamText: (params) => {
        streamMessages = params.messages;
        return baseStream(params);
      },
      generateOnce: async () => 'not-json',
    };
    await runDiscussionTurn(host, { text: '看下这个文件', attachment: { name: 'b.md', content: '# 附件正文' } }, deps);
    // info 最后一条真实用户消息（排除 Rail 状态尾块——同为 user 角色）
    const lastUser = streamMessages.filter((m) => m.role === 'user' && !m.content.startsWith('[当前讨论状态]')).at(-1);
    expect(lastUser?.content).toContain('看下这个文件');
    expect(lastUser?.content).toContain('[附件] b.md');
    expect(lastUser?.content).toContain('# 附件正文');
    // info 附件名行不重复出现（text 已含名行时不再二次追加）
    expect(lastUser?.content.split('[附件] b.md').length).toBe(2);
  });

  it('Rail 提取后中断 → 不启动变更检测', async () => {
    const controller = new AbortController();
    const { host, events } = makeHost({ rootQuestion: '旧根问题', abortSignal: controller.signal });
    const deps: DiscussionTurnDeps = {
      streamText: makeStream(['回复。']),
      generateOnce: async () => {
        // info Rail 提取期间外部打断（覆盖 await 后、变更检测启动前的 abort 检查）
        controller.abort();
        return railJson();
      },
    };
    await runDiscussionTurn(host, { text: '转向' }, deps);
    expect(events.some((e) => e.type === 'rail')).toBe(true);
    expect(events.some((e) => e.type === 'pending-change')).toBe(false);
  });
});
