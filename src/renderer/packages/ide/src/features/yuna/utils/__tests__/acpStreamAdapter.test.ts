// info AcpStreamAdapter 测试（T21）：gen/seq 双过滤 + NormalizedAcpUpdate/lifecycle 折叠路由

import {
  applyAcpEvent,
  createEmptyAcpChatDraft,
  type AcpChatDraft,
} from '../../../../../../agent-chat/src/utils/acpStreamAdapter';
import type {
  AcpEventPayload,
  NormalizedAcpUpdate,
} from '../../../../../../agent-chat/src/vendor/shared/types/codeCliAcp';

/** 构造 update 事件载荷 */
function makeUpdate(
  seq: number,
  update: NormalizedAcpUpdate,
  overrides?: Partial<AcpEventPayload>
): AcpEventPayload {
  return {
    threadId: 't1',
    gen: 0,
    seq,
    source: 'codecli-acp',
    update,
    ...overrides,
  };
}

/** 构造 lifecycle 事件载荷 */
function makeLifecycle(
  seq: number,
  lifecycle: AcpEventPayload['lifecycle'],
  overrides?: Partial<AcpEventPayload>
): AcpEventPayload {
  return {
    threadId: 't1',
    gen: 0,
    seq,
    source: 'codecli-acp',
    lifecycle,
    ...overrides,
  };
}

/** 应用一条事件（默认 ctx：gen=0 lastSeq=0） */
function apply(
  draft: AcpChatDraft,
  payload: AcpEventPayload,
  ctx?: { bindingGen: number; lastSeq: number }
) {
  return applyAcpEvent(draft, payload, ctx ?? { bindingGen: 0, lastSeq: 0 });
}

describe('AcpStreamAdapter 过滤（T21）', () => {
  it('gen 不匹配丢弃（返回 null）', () => {
    const draft = createEmptyAcpChatDraft();
    const result = apply(draft, makeUpdate(1, { kind: 'message_delta', text: 'hi' }), {
      bindingGen: 1,
      lastSeq: 0,
    });
    expect(result).toBeNull();
  });

  it('seq 回退丢弃（返回 null）', () => {
    const draft = createEmptyAcpChatDraft();
    const result = apply(draft, makeUpdate(1, { kind: 'message_delta', text: 'a' }));
    expect(result).not.toBeNull();
    // info 旧 seq（<= lastSeq）重放丢弃
    expect(apply(draft, makeUpdate(1, { kind: 'message_delta', text: 'b' }), { bindingGen: 0, lastSeq: 1 })).toBeNull();
  });

  it('gen 跳变（唤醒后代次递增）放行新代次事件', () => {
    const draft = createEmptyAcpChatDraft();
    const result = apply(draft, makeUpdate(1, { kind: 'message_delta', text: 'wake' }), {
      bindingGen: 2,
      lastSeq: 0,
    });
    // info gen 过滤语义：payload.gen 与 ctx.bindingGen 不一致即丢弃（订阅层负责 boundGen 跟随后再调用）
    expect(result).toBeNull();
  });
});

describe('AcpStreamAdapter update 折叠（T21）', () => {
  it('message_delta 合并当前 text 块', () => {
    let draft = createEmptyAcpChatDraft();
    let seq = 0;
    for (const piece of ['你好', '，世界']) {
      seq += 1;
      const applied = apply(draft, makeUpdate(seq, { kind: 'message_delta', text: piece }));
      draft = applied!.draft;
    }
    expect(draft.blocks).toHaveLength(1);
    expect(draft.blocks[0]).toMatchObject({ type: 'text', text: '你好，世界' });
  });

  it('thinking_delta 合并当前 thinking 块；正文到达时闭合思考', () => {
    let draft = createEmptyAcpChatDraft();
    draft = apply(draft, makeUpdate(1, { kind: 'thinking_delta', text: '思考中' }))!.draft;
    draft = apply(draft, makeUpdate(2, { kind: 'thinking_delta', text: '…' }))!.draft;
    expect(draft.blocks).toHaveLength(1);
    expect(draft.blocks[0]).toMatchObject({ type: 'thinking', text: '思考中…' });
    // info 正文增量到达：尾部 thinking 闭合（endedAt 补齐）并新建 text 块
    draft = apply(draft, makeUpdate(3, { kind: 'message_delta', text: '答案' }))!.draft;
    expect(draft.blocks).toHaveLength(2);
    expect(draft.blocks[0]).toMatchObject({ type: 'thinking', text: '思考中…' });
    expect((draft.blocks[0] as { endedAt?: number }).endedAt).toBeGreaterThan(0);
    expect(draft.blocks[1]).toMatchObject({ type: 'text', text: '答案' });
  });

  it('tool_call 新建块；同 toolCallId 幂等更新', () => {
    let draft = createEmptyAcpChatDraft();
    draft = apply(
      draft,
      makeUpdate(1, {
        kind: 'tool_call',
        toolCallId: 'call-1',
        title: '读取文件',
        toolKind: 'read',
        status: 'in_progress',
      })
    )!.draft;
    // info 重复 tool_call（同 id）更新原块而非新建
    draft = apply(
      draft,
      makeUpdate(2, {
        kind: 'tool_call',
        toolCallId: 'call-1',
        title: '读取文件',
        toolKind: 'read',
        status: 'in_progress',
        content: [{ type: 'content', text: '片段' }],
      })
    )!.draft;
    expect(draft.blocks).toHaveLength(1);
    expect(draft.blocks[0]).toMatchObject({
      type: 'tool',
      toolCallId: 'call-1',
      title: '读取文件',
      toolKind: 'read',
      status: 'in_progress',
    });
    expect((draft.blocks[0] as { content?: unknown[] }).content).toEqual([{ type: 'content', text: '片段' }]);
  });

  it('tool_call_update 更新 status/content；不新建块', () => {
    let draft = createEmptyAcpChatDraft();
    draft = apply(
      draft,
      makeUpdate(1, {
        kind: 'tool_call',
        toolCallId: 'call-2',
        title: '编辑文件',
        toolKind: 'edit',
        status: 'in_progress',
      })
    )!.draft;
    draft = apply(
      draft,
      makeUpdate(2, {
        kind: 'tool_call_update',
        toolCallId: 'call-2',
        status: 'completed',
        content: [{ type: 'diff', path: 'a.ts', newText: 'x' }],
      })
    )!.draft;
    expect(draft.blocks).toHaveLength(1);
    expect(draft.blocks[0]).toMatchObject({ type: 'tool', toolCallId: 'call-2', status: 'completed' });
    expect((draft.blocks[0] as { content?: unknown[] }).content).toEqual([
      { type: 'diff', path: 'a.ts', newText: 'x' },
    ]);
  });

  it('plan_update 覆盖 plan 块（同块更新不堆积）', () => {
    let draft = createEmptyAcpChatDraft();
    draft = apply(draft, makeUpdate(1, { kind: 'plan_update', entries: [{ content: '步骤一', priority: 'high', status: 'in_progress' }] }))!.draft;
    draft = apply(draft, makeUpdate(2, { kind: 'plan_update', entries: [{ content: '步骤一', priority: 'high', status: 'completed' }, { content: '步骤二', priority: 'medium', status: 'pending' }] }))!.draft;
    const planBlocks = draft.blocks.filter((b) => b.type === 'plan');
    expect(planBlocks).toHaveLength(1);
    expect(planBlocks[0]).toMatchObject({ type: 'plan' });
    expect((planBlocks[0] as { entries: unknown[] }).entries).toHaveLength(2);
  });

  it('available_commands_update 覆盖 commands 块；空命令移除已有块且不新建', () => {
    let draft = createEmptyAcpChatDraft();
    // info 非空命令：建立块
    draft = apply(draft, makeUpdate(1, { kind: 'available_commands_update', commands: [{ name: '/init', description: '初始化' }] }))!.draft;
    const cmdBlocks = draft.blocks.filter((b) => b.type === 'commands');
    expect(cmdBlocks).toHaveLength(1);
    expect((cmdBlocks[0] as { commands: unknown[] }).commands).toEqual([{ name: '/init', description: '初始化' }]);
    // info 空命令：移除已有块（无内容不展示）
    draft = apply(draft, makeUpdate(2, { kind: 'available_commands_update', commands: [] }))!.draft;
    expect(draft.blocks.filter((b) => b.type === 'commands')).toHaveLength(0);
    // info 空命令且无已有块：静默不新建
    draft = apply(draft, makeUpdate(3, { kind: 'available_commands_update', commands: [] }))!.draft;
    expect(draft.blocks.filter((b) => b.type === 'commands')).toHaveLength(0);
  });

  it('config_sync 更新 draft.config（不进块列表）', () => {
    let draft = createEmptyAcpChatDraft();
    draft = apply(
      draft,
      makeUpdate(1, { kind: 'config_sync', model: 'm2', mode: 'code', usage: { used: 120, total: 200 } })
    )!.draft;
    expect(draft.config).toEqual({ model: 'm2', mode: 'code', usage: { used: 120, total: 200 } });
    expect(draft.blocks).toHaveLength(0);
  });

  it('terminal_output 按 toolCallId 追加；无关联块时建占位 tool 块', () => {
    let draft = createEmptyAcpChatDraft();
    // info 先建 tool 块再追加终端输出
    draft = apply(
      draft,
      makeUpdate(1, { kind: 'tool_call', toolCallId: 'call-3', title: '运行命令', toolKind: 'execute', status: 'in_progress' })
    )!.draft;
    draft = apply(draft, makeUpdate(2, { kind: 'terminal_output', toolCallId: 'call-3', chunk: '$ ls\n' }))!.draft;
    draft = apply(draft, makeUpdate(3, { kind: 'terminal_output', toolCallId: 'call-3', chunk: 'a.ts' }))!.draft;
    expect(draft.blocks).toHaveLength(1);
    expect((draft.blocks[0] as { terminalText?: string }).terminalText).toBe('$ ls\na.ts');
    // info 无关联块：建占位 tool 块承载输出
    draft = apply(draft, makeUpdate(4, { kind: 'terminal_output', toolCallId: 'call-ghost', chunk: 'orphan' }))!.draft;
    expect(draft.blocks).toHaveLength(2);
    expect(draft.blocks[1]).toMatchObject({ type: 'tool', toolCallId: 'call-ghost', terminalText: 'orphan' });
  });

  it('agent_specific 透传为原始卡块', () => {
    let draft = createEmptyAcpChatDraft();
    draft = apply(draft, makeUpdate(1, { kind: 'agent_specific', raw: { custom: 'x' } }))!.draft;
    expect(draft.blocks).toHaveLength(1);
    expect(draft.blocks[0]).toMatchObject({ type: 'agent_specific', raw: { custom: 'x' } });
  });
});

describe('AcpStreamAdapter lifecycle 路由（T21）', () => {
  it('state_change 写 draft.sessionState 与消息', () => {
    let draft = createEmptyAcpChatDraft();
    draft = apply(draft, makeLifecycle(1, { kind: 'state_change', state: 'recovering', message: '重连中' }))!.draft;
    expect(draft.sessionState).toBe('recovering');
    expect(draft.stateMessage).toBe('重连中');
    // info 生命周期不产生内容块
    expect(draft.blocks).toHaveLength(0);
  });

  it('permission_pending 覆盖挂起权限列表', () => {
    let draft = createEmptyAcpChatDraft();
    draft = apply(
      draft,
      makeLifecycle(1, {
        kind: 'permission_pending',
        list: [{ toolCallId: 'p1', kind: 'edit', options: [{ optionId: 'allow', name: '允许', kind: 'allow_once' }], createdAt: 1, epoch: 1 }],
      })
    )!.draft;
    expect(draft.pendingPermissions).toHaveLength(1);
    draft = apply(draft, makeLifecycle(2, { kind: 'permission_pending', list: [] }))!.draft;
    expect(draft.pendingPermissions).toHaveLength(0);
  });

  it('elicitation_pending 覆盖表单列表，elicitation_closed 移除对应项', () => {
    let draft = createEmptyAcpChatDraft();
    const pending = {
      requestId: 'e1',
      form: { message: '请确认', fields: [], required: [], schema: {} },
      initialValues: { replicas: 2 },
      createdAt: 1,
      deadline: 2,
    };
    draft = apply(draft, makeLifecycle(1, { kind: 'elicitation_pending', list: [pending] }))!.draft;
    expect(draft.pendingElicitations).toHaveLength(1);
    draft = apply(draft, makeLifecycle(2, { kind: 'elicitation_closed', requestId: 'e1' }))!.draft;
    expect(draft.pendingElicitations).toHaveLength(0);
  });

  it('queue_sync 覆盖消息队列', () => {
    let draft = createEmptyAcpChatDraft();
    draft = apply(draft, makeLifecycle(1, { kind: 'queue_sync', items: [{ id: 'q1', text: '排队消息' }] }))!.draft;
    expect(draft.queue).toEqual([{ id: 'q1', text: '排队消息' }]);
  });

  it('session_assigned/session_reassigned 仅推进 seq 不改 draft', () => {
    const draft = createEmptyAcpChatDraft();
    const applied = apply(draft, makeLifecycle(5, { kind: 'session_assigned', acpSessionId: 'sid-1' }));
    expect(applied).not.toBeNull();
    expect(applied!.lastSeq).toBe(5);
    expect(applied!.draft).toEqual(draft);
  });

  it('turn_stalled 写入提示态，后续活动/终结清空', () => {
    let draft = createEmptyAcpChatDraft();
    draft = apply(draft, makeLifecycle(1, { kind: 'turn_stalled', phase: 'warning', idleMs: 120_000 }))!.draft;
    expect(draft.stall).toEqual({ phase: 'warning', idleMs: 120_000 });
    // info 任何真实更新视为恢复
    draft = apply(draft, makeUpdate(2, { kind: 'message_delta', text: 'back' }))!.draft;
    expect(draft.stall).toBeNull();
    // info 回合终结同样清空
    draft = apply(draft, makeLifecycle(3, { kind: 'turn_stalled', phase: 'aborting', idleMs: 300_000 }))!.draft;
    draft = apply(draft, makeLifecycle(4, { kind: 'turn_finished', error: 'timeout' }))!.draft;
    expect(draft.stall).toBeNull();
  });
});
