// info subAgentCore workpool 支持单测：waitForInput 唤醒 / nextRoundResult / 终止释放等待者
import { createSubAgentRegistry } from '../subAgentCore';

describe('SubAgentRegistry workpool keep-alive', () => {
  it('waitForInput 阻塞直到 queueInput 唤醒并投递输入', async () => {
    const registry = createSubAgentRegistry();
    const task = registry.create('t1', 'do work');
    const controller = new AbortController();
    const pending = registry.waitForInput(task.id, controller.signal);
    // info 入队后唤醒
    const queued = registry.queueInput(task.id, 'batch2');
    expect(queued.ok).toBe(true);
    await expect(pending).resolves.toEqual(['batch2']);
  });

  it('waitForInput 在任务终态时立即返回空数组', async () => {
    const registry = createSubAgentRegistry();
    const task = registry.create('t1', 'do work');
    registry.finish(task.id, 'stopped', 'closed');
    const controller = new AbortController();
    await expect(registry.waitForInput(task.id, controller.signal)).resolves.toEqual([]);
  });

  it('waitForInput 在 signal 中止时返回空数组', async () => {
    const registry = createSubAgentRegistry();
    const task = registry.create('t1', 'do work');
    const controller = new AbortController();
    const pending = registry.waitForInput(task.id, controller.signal);
    controller.abort();
    await expect(pending).resolves.toEqual([]);
  });

  it('nextRoundResult 取已入队结果或等待推送', async () => {
    const registry = createSubAgentRegistry();
    const task = registry.create('t1', 'do work');
    const controller = new AbortController();
    const waiting = registry.nextRoundResult(task.id, controller.signal);
    registry.pushRoundResult(task.id, { text: 'round1' });
    await expect(waiting).resolves.toEqual({ text: 'round1' });
    // info 已入队结果直接取
    registry.pushRoundResult(task.id, { text: 'round2' });
    await expect(registry.nextRoundResult(task.id, controller.signal)).resolves.toEqual({
      text: 'round2',
    });
  });

  it('finish 释放挂起的输入/轮结果等待者', async () => {
    const registry = createSubAgentRegistry();
    const task = registry.create('t1', 'do work');
    const controller = new AbortController();
    const inputPending = registry.waitForInput(task.id, controller.signal);
    const roundPending = registry.nextRoundResult(task.id, controller.signal);
    registry.finish(task.id, 'stopped', 'closed');
    await expect(inputPending).resolves.toEqual([]);
    await expect(roundPending).resolves.toEqual({ text: '', aborted: true });
  });

  it('stopThread 释放该线程全部等待者', async () => {
    const registry = createSubAgentRegistry();
    const task = registry.create('t1', 'do work');
    const controller = new AbortController();
    const pending = registry.waitForInput(task.id, controller.signal);
    registry.stopThread('t1', 'stopped');
    await expect(pending).resolves.toEqual([]);
  });
});
