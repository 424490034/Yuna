/** 子代理注册表内存上限测试：已结算任务按最旧淘汰，活跃任务与派发者受保护。 */

import { createSubAgentRegistry } from '../subAgentCore';

describe('子代理已结算任务内存上限', () => {
  it('超过上限时淘汰最旧已结算任务', () => {
    const registry = createSubAgentRegistry({ maxSettledTasks: 2 });
    for (let i = 0; i < 3; i += 1) {
      const task = registry.create('thread-1', `任务 ${i}`);
      registry.finish(task.id, 'completed', 'ok');
    }
    expect(registry.list('thread-1').map((task) => task.id)).toEqual(['ta-2', 'ta-3']);
  });

  it('运行中与等待输入任务不淘汰', () => {
    const registry = createSubAgentRegistry({ maxSettledTasks: 1 });
    const running = registry.create('thread-1', '运行');
    const waiting = registry.create('thread-1', '等待');
    registry.markWaiting(waiting.id, true);
    const done = registry.create('thread-1', '完成');
    registry.finish(done.id, 'completed', 'ok');
    const ids = registry.list('thread-1').map((task) => task.id);
    expect(ids).toContain(running.id);
    expect(ids).toContain(waiting.id);
    expect(ids).toContain(done.id);
  });

  it('上限 <= 0 时不限制', () => {
    const registry = createSubAgentRegistry({ maxSettledTasks: 0 });
    for (let i = 0; i < 3; i += 1) {
      const task = registry.create('thread-1', `任务 ${i}`);
      registry.finish(task.id, 'completed', 'ok');
    }
    expect(registry.list('thread-1')).toHaveLength(3);
  });

  it('活跃子任务的派发者不淘汰', () => {
    const registry = createSubAgentRegistry({ maxSettledTasks: 1 });
    const parent = registry.create('thread-1', '父');
    registry.finish(parent.id, 'completed', 'ok');
    const child = registry.create('thread-1', '子');
    child.spawnerAgentId = parent.id;
    for (let i = 0; i < 2; i += 1) {
      const task = registry.create('thread-1', `任务 ${i}`);
      registry.finish(task.id, 'completed', 'ok');
    }
    expect(registry.get(parent.id)).toBeDefined();
    expect(registry.get(child.id)).toBeDefined();
  });

  it('淘汰任务不再出现在持久化快照中', () => {
    const registry = createSubAgentRegistry({ maxSettledTasks: 1 });
    const first = registry.create('thread-1', '旧');
    registry.finish(first.id, 'completed', 'old');
    const second = registry.create('thread-1', '新');
    registry.finish(second.id, 'completed', 'new');
    const snapshot = registry.snapshot();
    expect((snapshot['thread-1'] ?? []).map((task) => task.id)).toEqual([second.id]);
  });

  it('恢复时执行上限裁剪', () => {
    const registry = createSubAgentRegistry({ maxSettledTasks: 1 });
    registry.restore({
      'thread-1': [
        { id: 'ta-1', prompt: '旧', status: 'completed', createdAt: 1, finishedAt: 2 },
        { id: 'ta-2', prompt: '新', status: 'completed', createdAt: 3, finishedAt: 4 },
      ],
    });
    expect(registry.list('thread-1').map((task) => task.id)).toEqual(['ta-2']);
  });
});
