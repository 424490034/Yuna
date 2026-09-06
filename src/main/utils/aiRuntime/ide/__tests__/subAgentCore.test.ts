import {
  createSubAgentRegistry,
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
});
