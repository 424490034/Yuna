import {
  collectContinuingSubagents,
  createSubAgentRegistry,
  type SubAgentTask,
} from '../subAgentCore';

/** 构造最小子任务条目 */
function makeTask(
  id: string,
  status: SubAgentTask['status'],
  parentToolCallId?: string,
): SubAgentTask {
  return {
    id,
    prompt: id,
    status,
    createdAt: 0,
    ...(parentToolCallId ? { parentToolCallId } : {}),
  };
}

describe('subAgentCore — snapshot/restore 持久化', () => {
  it('snapshot 剥离 runtime 与流式 thinking/output，保留轨迹存档与业务字段', () => {
    const registry = createSubAgentRegistry();
    const task = registry.create('t1', '探索代码', { abort: new AbortController() });
    registry.appendLive(task.id, {
      thinking: '思考片段',
      output: '正文片段',
      assistant: '\n<tool_call tool="read_file">{"p":"a.ts"}</tool_call>\n',
    });
    registry.finish(task.id, 'completed', '完成');

    const snap = registry.snapshot();
    const restoredList = snap.t1;
    expect(restoredList).toHaveLength(1);
    const entry = restoredList[0];
    expect(entry.id).toBe(task.id);
    expect(entry.prompt).toBe('探索代码');
    expect(entry.status).toBe('completed');
    expect(entry.result).toBe('完成');
    // info runtime 与流式 thinking/output 不落盘
    expect('runtime' in entry).toBe(false);
    expect('liveThinking' in entry).toBe(false);
    expect('liveOutput' in entry).toBe(false);
    // info liveAssistantContent 为轨迹存档（legacy 工具标记），持久化供重启后回放
    expect(entry.liveAssistantContent).toContain('<tool_call tool="read_file">');
    // info messages 骨架保留
    expect(entry.messages?.[0]).toEqual({ role: 'user', content: '探索代码' });
  });

  it('restore 收敛 running 为 failed、续接 seq，且轨迹存档随快照往返保留', () => {
    const src = createSubAgentRegistry();
    const task = src.create('t1', '重启前的任务');
    registry_appendLive(src, task.id, '工具轨迹片段');
    registry_appendLive(src, task.id, '<tool_call tool="glob">{}</tool_call>');
    src.finish(task.id, 'completed', '完成');
    const snap = src.snapshot();

    const target = createSubAgentRegistry();
    target.restore(snap);
    const restored = target.get(task.id);
    expect(restored?.status).toBe('completed');
    expect(restored?.result).toBe('完成');
    // info 流式 thinking/output 清空，轨迹存档恢复（抽屉重启后回放数据源）
    expect(restored?.liveThinking).toBe('');
    expect(restored?.liveOutput).toBe('');
    expect(restored?.liveAssistantContent).toContain('<tool_call tool="glob">');

    // info seq 续号：新任务 id 不与恢复任务冲突
    const fresh = target.create('t1', '重启后的新任务');
    expect(fresh.id).not.toBe(task.id);
    expect(Number(fresh.id.replace(/^ta-/, ''))).toBeGreaterThan(
      Number(task.id.replace(/^ta-/, '')),
    );
  });

  it('restore 将 running 任务收敛为中断失败', () => {
    const src = createSubAgentRegistry();
    const task = src.create('t1', '重启时仍在运行');
    const snap = src.snapshot();

    const target = createSubAgentRegistry();
    target.restore(snap);
    const restored = target.get(task.id);
    expect(restored?.status).toBe('failed');
    expect(restored?.result).toBe('应用重启导致任务中断');
  });

  it('restore 终态任务原样恢复，seq 取历史最大值', () => {
    const snap = {
      t1: [
        {
          id: 'ta-7',
          prompt: '历史终态任务',
          status: 'completed' as const,
          result: '已完成',
          createdAt: 1,
          finishedAt: 2,
        },
      ],
    };
    const registry = createSubAgentRegistry();
    registry.restore(snap);
    const restored = registry.get('ta-7');
    expect(restored?.status).toBe('completed');
    expect(restored?.result).toBe('已完成');
    const fresh = registry.create('t1', '新任务');
    expect(fresh.id).toBe('ta-8');
  });

  it('restore 容忍脏数据（空对象/非数组/空列表）', () => {
    const registry = createSubAgentRegistry();
    expect(() =>
      registry.restore({ t1: [], t2: 'bad' as unknown as never, t3: undefined as never }),
    ).not.toThrow();
    expect(registry.list('t1')).toHaveLength(0);
  });
});

describe('subAgentCore — waiting_input 状态机', () => {
  it('markWaiting 在 running ↔ waiting_input 间双向迁移', () => {
    const registry = createSubAgentRegistry();
    const task = registry.create('t1', '会提问的任务');
    registry.markWaiting(task.id, true);
    expect(registry.get(task.id)?.status).toBe('waiting_input');
    registry.markWaiting(task.id, false);
    expect(registry.get(task.id)?.status).toBe('running');
  });

  it('markWaiting 不影响终态任务（终态不可逆）', () => {
    const registry = createSubAgentRegistry();
    const task = registry.create('t1', '已完成的任务');
    registry.finish(task.id, 'completed', '完成');
    registry.markWaiting(task.id, true);
    expect(registry.get(task.id)?.status).toBe('completed');
  });

  it('waiting_input 任务可被 finish/stopThread 终止（活跃态均可迁移）', () => {
    const registry = createSubAgentRegistry();
    const task = registry.create('t1', '等待中任务');
    registry.markWaiting(task.id, true);
    const stopped = registry.stopThread('t1', '主轮中止联动');
    expect(stopped).toHaveLength(1);
    expect(registry.get(task.id)?.status).toBe('stopped');
  });

  it('waiting_input 任务快照恢复收敛为 failed', () => {
    const src = createSubAgentRegistry();
    const task = src.create('t1', '重启时正在等待输入');
    src.markWaiting(task.id, true);
    const target = createSubAgentRegistry();
    target.restore(src.snapshot());
    expect(target.get(task.id)?.status).toBe('failed');
  });
});

describe('subAgentCore — settlement 等待', () => {
  it('waitForSettlement 在 finish 时事件驱动唤醒', async () => {
    const registry = createSubAgentRegistry();
    const task = registry.create('t1', '等待完成');
    const waiting = registry.waitForSettlement(task.id);
    registry.finish(task.id, 'completed', '完成');
    await expect(waiting).resolves.toBe('completed');
  });

  it('waitForSettlement 在 waiting_input 时唤醒', async () => {
    const registry = createSubAgentRegistry();
    const task = registry.create('t1', '等待输入');
    const waiting = registry.waitForSettlement(task.id);
    registry.markWaiting(task.id, true);
    await expect(waiting).resolves.toBe('waiting_input');
  });

  it('已终态立即返回；中止返回 undefined', async () => {
    const registry = createSubAgentRegistry();
    const task = registry.create('t1', '已完成');
    registry.finish(task.id, 'failed', '失败');
    await expect(registry.waitForSettlement(task.id)).resolves.toBe('failed');

    const running = registry.create('t1', '运行中');
    const controller = new AbortController();
    const waiting = registry.waitForSettlement(running.id, controller.signal);
    controller.abort();
    await expect(waiting).resolves.toBeUndefined();
  });

  it('stopThread 唤醒全部等待者', async () => {
    const registry = createSubAgentRegistry();
    const task = registry.create('t1', '被停止');
    const waiting = registry.waitForSettlement(task.id);
    registry.stopThread('t1', '主轮中止');
    await expect(waiting).resolves.toBe('stopped');
  });
});

/** 辅助：向指定 registry 任务累积轨迹（缩短用例篇幅） */
function registry_appendLive(
  registry: ReturnType<typeof createSubAgentRegistry>,
  taskId: string,
  assistant: string,
): void {
  registry.appendLive(taskId, { assistant });
}

describe('subAgentCore — 完成通知去重与唤醒', () => {
  it('finish 只触发一次完成回调；等待者在场时标记为已消费', () => {
    const completed: Array<{ taskId: string; hasWaiter: boolean }> = [];
    const registry = createSubAgentRegistry({
      onTaskCompleted: (task, hasWaiter) => {
        completed.push({ taskId: task.id, hasWaiter });
      },
    });
    const waited = registry.create('t1', '等待完成');
    const waiting = registry.waitForSettlement(waited.id);
    registry.finish(waited.id, 'completed', '完成');
    void waiting;

    const auto = registry.create('t1', '自动投递');
    registry.finish(auto.id, 'completed', '完成');
    // info 重复 finish 不重复回调
    registry.finish(auto.id, 'failed', '再次');

    expect(completed).toEqual([
      { taskId: waited.id, hasWaiter: true },
      { taskId: auto.id, hasWaiter: false },
    ]);
  });

  it('完成已投递标记随快照持久化，恢复后仍为已投递', () => {
    const registry = createSubAgentRegistry();
    const task = registry.create('t1', '已完成');
    registry.finish(task.id, 'completed', '完成');
    expect(registry.get(task.id)?.completionDelivered).toBeUndefined();
    registry.markCompletionDelivered(task.id);

    const restored = createSubAgentRegistry();
    restored.restore(registry.snapshot());
    expect(restored.get(task.id)?.completionDelivered).toBe(true);
  });

  it('subscribeSettlement 在终态与等待输入时唤醒订阅者', async () => {
    const registry = createSubAgentRegistry();
    let woke = 0;
    const unsubscribe = registry.subscribeSettlement('t1', () => {
      woke += 1;
    });
    const task = registry.create('t1', '等待输入');
    registry.markWaiting(task.id, true);
    expect(woke).toBe(1);
    registry.finish(task.id, 'completed', '完成');
    expect(woke).toBe(2);
    unsubscribe();
    registry.create('t1', '下一个');
    registry.stopThread('t1', '停止');
    expect(woke).toBe(2);
  });
});

describe('collectContinuingSubagents 续跑子代理收集', () => {
  it('只收集活跃态（running / waiting_input）', () => {
    const raw: Record<string, SubAgentTask[]> = {
      t1: [
        makeTask('Cut', 'running', 'call_x'),
        makeTask('Wait', 'waiting_input', 'call_x'),
        makeTask('Done', 'completed', 'call_x'),
        makeTask('Dead', 'failed', 'call_x'),
      ],
    };
    expect(collectContinuingSubagents(raw, 't1', ['call_x'])).toEqual({
      call_x: ['Cut', 'Wait'],
    });
  });

  it('按 parentToolCallId 分组且顺序稳定', () => {
    const raw: Record<string, SubAgentTask[]> = {
      t1: [
        makeTask('Cut', 'running', 'call_cut'),
        makeTask('Kid', 'running', 'call_kid'),
        makeTask('Kid2', 'waiting_input', 'call_kid'),
      ],
    };
    const first = collectContinuingSubagents(raw, 't1', ['call_cut', 'call_kid']);
    const second = collectContinuingSubagents(raw, 't1', ['call_cut', 'call_kid']);
    expect(first).toEqual(second);
    expect(first.call_cut).toEqual(['Cut']);
    expect(first.call_kid).toEqual(['Kid', 'Kid2']);
  });

  it('callIds 之外的子代理不返回', () => {
    const raw: Record<string, SubAgentTask[]> = {
      t1: [makeTask('Cut', 'running', 'call_cut'), makeTask('Stale', 'running', 'call_old')],
    };
    expect(collectContinuingSubagents(raw, 't1', ['call_cut'])).toEqual({ call_cut: ['Cut'] });
    expect(collectContinuingSubagents(raw, 't1')).toEqual({
      call_cut: ['Cut'],
      call_old: ['Stale'],
    });
  });

  it('缺少 parentToolCallId 或线程为空时返回空映射', () => {
    const raw: Record<string, SubAgentTask[]> = {
      t1: [makeTask('NoParent', 'running')],
    };
    expect(collectContinuingSubagents(raw, 't1', ['call_x'])).toEqual({});
    expect(collectContinuingSubagents(undefined, 't1')).toEqual({});
    expect(collectContinuingSubagents(raw, 'missing')).toEqual({});
  });
});
