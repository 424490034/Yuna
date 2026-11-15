/**
 * subagentWorkerTurnMonitor 单测：事件序号门、心跳续命、停跳判死、停止幂等。
 */

import {
  WORKER_RPC_HEARTBEAT_EVENT,
  WORKER_TURN_HEARTBEAT_INTERVAL_MS,
  WORKER_TURN_HEARTBEAT_TIMEOUT_MS,
} from './workerRpcCore';
import { createWorkerTurnMonitor } from './subagentWorkerTurnMonitor';
import type { SubagentWorkerError } from './workerErrorCore';
import type { WorkerTurnEvent } from './subagentWorkerTurnCore';

/** 构造文本事件 */
function textEvent(delta: string): WorkerTurnEvent {
  return { type: 'text-delta', step: 0, delta };
}

describe('createWorkerTurnMonitor', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('只放行本轮严格递增的事件，重复/迟到/他轮事件被丢弃', () => {
    const received: WorkerTurnEvent[] = [];
    const monitor = createWorkerTurnMonitor({
      turnId: 'turn-1',
      onEvent: (event) => received.push(event),
      onStalled: () => undefined,
    });
    monitor.handleEvent('turn-event', { turnId: 'turn-1', seq: 1, event: textEvent('a') });
    monitor.handleEvent('turn-event', { turnId: 'turn-1', seq: 1, event: textEvent('dup') });
    monitor.handleEvent('turn-event', { turnId: 'turn-1', seq: 3, event: textEvent('c') });
    monitor.handleEvent('turn-event', { turnId: 'turn-1', seq: 2, event: textEvent('late') });
    monitor.handleEvent('turn-event', { turnId: 'turn-2', seq: 9, event: textEvent('other') });
    expect(received).toEqual([textEvent('a'), textEvent('c')]);
    monitor.stop();
  });

  it('心跳持续时长时间等待不判卡死', () => {
    const onStalled = jest.fn();
    const monitor = createWorkerTurnMonitor({ turnId: 'turn-1', onStalled });
    for (let index = 0; index < 5; index += 1) {
      jest.advanceTimersByTime(WORKER_TURN_HEARTBEAT_INTERVAL_MS);
      monitor.handleEvent(WORKER_RPC_HEARTBEAT_EVENT, { turnId: 'turn-1' });
    }
    expect(onStalled).not.toHaveBeenCalled();
    monitor.stop();
  });

  it('心跳停摆超阈值：stalled 以明确 code reject 并触发中止回调', async () => {
    const onStalled = jest.fn();
    const monitor = createWorkerTurnMonitor({ turnId: 'turn-1', onStalled });
    // info 先注册拒绝断言，避免 advance 后产生未处理拒绝
    const stalled = expect(monitor.stalled).rejects.toMatchObject({ code: 'WORKER_TURN_STALLED' });
    jest.advanceTimersByTime(WORKER_TURN_HEARTBEAT_TIMEOUT_MS + WORKER_TURN_HEARTBEAT_INTERVAL_MS);
    await stalled;
    expect(onStalled).toHaveBeenCalledTimes(1);
    expect((onStalled.mock.calls[0][0] as SubagentWorkerError).code).toBe('WORKER_TURN_STALLED');
  });

  it('停止后不再判卡死（幂等停止）', () => {
    const onStalled = jest.fn();
    const monitor = createWorkerTurnMonitor({ turnId: 'turn-1', onStalled });
    monitor.stop();
    monitor.stop();
    jest.advanceTimersByTime(WORKER_TURN_HEARTBEAT_TIMEOUT_MS * 2);
    expect(onStalled).not.toHaveBeenCalled();
  });
});
