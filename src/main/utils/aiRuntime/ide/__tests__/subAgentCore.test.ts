import {
  buildSubagentFinalReport,
  createSubAgentRegistry,
  listSubagentAssistantOutputs,
  toSubAgentTaskView,
} from '../chat/subAgentCore';

describe('subAgentCore 子 agent 任务注册表', () => {
  it('create/list/get 按线程隔离且跨线程可查', () => {
    const registry = createSubAgentRegistry();
    const a = registry.create('t1', '任务 A');
    const b = registry.create('t2', '任务 B');
    expect(a.id).not.toBe(b.id);
    expect(registry.list('t1').map((t) => t.id)).toEqual([a.id]);
    expect(registry.get(a.id)?.prompt).toBe('任务 A');
    expect(registry.get('ta-999')).toBeUndefined();
  });

  it('finish 仅 running 可迁移终态并回填结果', () => {
    const registry = createSubAgentRegistry();
    const t = registry.create('t1', 'p');
    expect(t.status).toBe('running');
    expect(registry.finish(t.id, 'completed', '结果文本')).toBe(true);
    expect(registry.get(t.id)?.result).toBe('结果文本');
    expect(registry.get(t.id)?.finishedAt).toBeDefined();
    // info 重复终态迁移失败
    expect(registry.finish(t.id, 'failed', '再次迁移')).toBe(false);
  });

  it('toSubAgentTaskView 剥离 runtime', () => {
    const registry = createSubAgentRegistry();
    const t = registry.create('t1', 'p', { controller: 'secret' });
    const view = toSubAgentTaskView(t);
    expect(JSON.stringify(view)).not.toContain('secret');
    expect(view.status).toBe('running');
    expect(view.result).toBeUndefined();
  });

  it('queueInput 仅 running 受理且空消息拒绝', () => {
    const registry = createSubAgentRegistry();
    const t = registry.create('t1', 'p');
    // info 空消息拒绝
    expect(registry.queueInput(t.id, '   ').ok).toBe(false);
    // info 不存在任务拒绝
    expect(registry.queueInput('ta-999', 'hi').ok).toBe(false);
    // info running 任务受理
    expect(registry.queueInput(t.id, '补充指令').ok).toBe(true);
    // info 终态任务拒绝并指引 resume_agent
    registry.finish(t.id, 'completed', 'done');
    const closed = registry.queueInput(t.id, '再来一条');
    expect(closed.ok).toBe(false);
    expect(closed.error).toContain('resume_agent');
  });

  it('drainQueuedInputs 取空语义：只消费一次，重复 drain 返回空集', () => {
    const registry = createSubAgentRegistry();
    const t = registry.create('t1', 'p');
    registry.queueInput(t.id, '第一条');
    registry.queueInput(t.id, '第二条');
    expect(registry.drainQueuedInputs(t.id)).toEqual(['第一条', '第二条']);
    expect(registry.drainQueuedInputs(t.id)).toEqual([]);
  });

  it('peekQueuedInputs 只读查看不清空队列', () => {
    const registry = createSubAgentRegistry();
    const t = registry.create('t1', 'p');
    registry.queueInput(t.id, '待消费');
    expect(registry.peekQueuedInputs(t.id)).toEqual(['待消费']);
    // info peek 后队列仍在
    expect(registry.drainQueuedInputs(t.id)).toEqual(['待消费']);
    expect(registry.peekQueuedInputs('ta-999')).toEqual([]);
  });

  it('appendUserMessages 将续跑输入入对话骨架', () => {
    const registry = createSubAgentRegistry();
    const t = registry.create('t1', '初始任务');
    registry.appendAssistantMessage(t.id, '阶段产出');
    registry.appendUserMessages(t.id, ['补充指令']);
    const task = registry.get(t.id);
    expect(task?.messages).toEqual([
      { role: 'user', content: '初始任务' },
      { role: 'assistant', content: '阶段产出' },
      { role: 'user', content: '补充指令' },
    ]);
    // info 空列表不改动
    registry.appendUserMessages(t.id, []);
    expect(task?.messages).toHaveLength(3);
  });

  it('toSubAgentTaskView 保留占用/计费分列（模型可见结果口径）', () => {
    const registry = createSubAgentRegistry();
    const t = registry.create('t1', 'p');
    t.usage = {
      inputTokens: 100,
      outputTokens: 20,
      totalTokens: 120,
      contextTokens: 90,
      billableTokens: 120,
    };
    const view = toSubAgentTaskView(t);
    expect(view.usage).toMatchObject({
      inputTokens: 100,
      outputTokens: 20,
      totalTokens: 120,
      contextTokens: 90,
      billableTokens: 120,
    });
  });

  it('snapshot 剥离 queuedInputs（进程内存态不持久化）', () => {
    const registry = createSubAgentRegistry();
    const t = registry.create('t1', 'p');
    registry.queueInput(t.id, '排队消息');
    const entry = registry.snapshot().t1[0];
    expect('queuedInputs' in entry).toBe(false);
  });
});

describe('subAgentCore 报告口径统一', () => {
  it('listSubagentAssistantOutputs 只取非空 assistant 轮产出', () => {
    const outputs = listSubagentAssistantOutputs([
      { role: 'user', content: '任务' },
      { role: 'assistant', content: '第一轮产出' },
      { role: 'user', content: '继续' },
      { role: 'assistant', content: '   ' },
      { role: 'assistant', content: '第二轮产出' },
    ]);
    expect(outputs).toEqual(['第一轮产出', '第二轮产出']);
    expect(listSubagentAssistantOutputs(undefined)).toEqual([]);
  });

  it('buildSubagentFinalReport 全 assistant 轮 join（跨轮产出统一口径）', () => {
    const report = buildSubagentFinalReport(
      [
        { role: 'user', content: '任务' },
        { role: 'assistant', content: '第一轮产出' },
        { role: 'user', content: '继续' },
        { role: 'assistant', content: '第二轮产出' },
      ],
      '终态结果',
    );
    expect(report).toBe('第一轮产出\n\n第二轮产出');
  });

  it('buildSubagentFinalReport 无 assistant 产出时回退终态结果文本', () => {
    expect(buildSubagentFinalReport([{ role: 'user', content: '任务' }], '终态结果')).toBe('终态结果');
    expect(buildSubagentFinalReport(undefined, '  ')).toBe('');
  });
});
