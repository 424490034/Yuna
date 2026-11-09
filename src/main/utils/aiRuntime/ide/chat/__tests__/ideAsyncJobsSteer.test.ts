/**
 * ideAsyncJobs live steering 去重测试：
 * 运行中轮取走 steer 条目后，空闲泵不得重复派发同一条（防双消费）。
 */
import { agentPauseGate } from '../../../core/pause/agentPauseGate';
import {
  acquireSteerSignal,
  enqueueFollowUpAndWaitIdle,
  fireSteer,
  initIdeAsyncJobs,
  releaseSteerSignal,
  takeSteerFollowUp,
  type IdeAsyncJobsWiring,
  type IdeFollowUpEntry,
} from '../ideAsyncJobs';

/** 每个用例结束后解除暂停门，避免跨用例泄漏 */
afterEach(() => {
  agentPauseGate.resume();
});

/** 构造 steer 条目 */
const steerEntry = (threadId: string, text: string): IdeFollowUpEntry => ({
  kind: 'steer',
  threadId,
  text,
});

/** 装配可手动翻转运行态的 wiring（记录 dispatch 历史供断言） */
function createHarness() {
  const dispatched: IdeFollowUpEntry[] = [];
  let running = false;
  const wiring: IdeAsyncJobsWiring = {
    isThreadRunning: () => running,
    dispatchFollowUp: async (entry) => {
      dispatched.push(entry);
    },
  };
  initIdeAsyncJobs(wiring);
  return {
    dispatched,
    setRunning: (v: boolean) => {
      running = v;
    },
  };
}

describe('ideAsyncJobs live steering 去重', () => {
  it('运行中取走 steer 后空闲：泵不派发该条目（防双消费）', async () => {
    const h = createHarness();
    h.setRunning(true);
    void enqueueFollowUpAndWaitIdle(steerEntry('t1', '先停下当前文件'));
    // info 运行中轮提前消费（原子取出）
    const taken = takeSteerFollowUp('t1');
    expect(taken?.text).toBe('先停下当前文件');
    expect(takeSteerFollowUp('t1')).toBeNull();
    // info 轮结束转空闲，泵醒来发现队列已空
    h.setRunning(false);
    await new Promise((r) => setTimeout(r, 700));
    expect(h.dispatched).toHaveLength(0);
  });

  it('未提前消费时：空闲后泵正常派发一次', async () => {
    const h = createHarness();
    h.setRunning(true);
    void enqueueFollowUpAndWaitIdle(steerEntry('t2', '换个思路'));
    h.setRunning(false);
    await new Promise((r) => setTimeout(r, 700));
    expect(h.dispatched.map((e) => e.text)).toEqual(['换个思路']);
    expect(takeSteerFollowUp('t2')).toBeNull();
  });

  it('队列头部为 async_result 时仍能取到中间的 steer 条目', async () => {
    const h = createHarness();
    // info 置忙：泵进入等待循环，条目留在队列供 take 取用
    h.setRunning(true);
    void enqueueFollowUpAndWaitIdle({
      kind: 'async_result',
      threadId: 't3',
      text: '后台任务结果',
    });
    void enqueueFollowUpAndWaitIdle(steerEntry('t3', '引导消息'));
    expect(takeSteerFollowUp('t3')?.text).toBe('引导消息');
    // info steer 被取走后 async_result 仍在队首待泵派发；转空闲后泵只派发 async_result
    h.setRunning(false);
    await new Promise((r) => setTimeout(r, 700));
    expect(h.dispatched.map((e) => e.text)).toEqual(['后台任务结果']);
  });
  it('多条 steer 在运行中按入队顺序被取走（accepted 顺序）', () => {
    const h = createHarness();
    h.setRunning(true);
    void enqueueFollowUpAndWaitIdle(steerEntry('t4', 'first'));
    void enqueueFollowUpAndWaitIdle(steerEntry('t4', 'second'));
    expect(takeSteerFollowUp('t4')?.text).toBe('first');
    expect(takeSteerFollowUp('t4')?.text).toBe('second');
    expect(takeSteerFollowUp('t4')).toBeNull();
  });

  it('暂停期 steer 保持排队，恢复后按入队顺序取走', () => {
    const h = createHarness();
    h.setRunning(true);
    agentPauseGate.pause();
    void enqueueFollowUpAndWaitIdle(steerEntry('t6', 'first'));
    void enqueueFollowUpAndWaitIdle(steerEntry('t6', 'second'));
    // info 暂停期出队入口被门控：条目原样留在队列
    expect(takeSteerFollowUp('t6')).toBeNull();
    expect(takeSteerFollowUp('t6')).toBeNull();
    agentPauseGate.resume();
    expect(takeSteerFollowUp('t6')?.text).toBe('first');
    expect(takeSteerFollowUp('t6')?.text).toBe('second');
    expect(takeSteerFollowUp('t6')).toBeNull();
  });

  it('暂停期恢复前的异步等待中不丢条目', async () => {
    const h = createHarness();
    h.setRunning(true);
    agentPauseGate.pause();
    void enqueueFollowUpAndWaitIdle(steerEntry('t7', 'queued'));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(takeSteerFollowUp('t7')).toBeNull();
    agentPauseGate.resume();
    expect(takeSteerFollowUp('t7')?.text).toBe('queued');
  });

  it('releaseSteerSignal 只注销自身 waiter，不影响同线程其他等待', () => {
    const first = acquireSteerSignal('t8');
    const second = acquireSteerSignal('t8');
    releaseSteerSignal(first);
    expect(first.aborted).toBe(true);
    expect(second.aborted).toBe(false);
    expect(fireSteer('t8')).toBe(true);
    expect(second.aborted).toBe(true);
    expect(fireSteer('t8')).toBe(false);
  });

  it('空闲时 steer 延后到下一轮派发（deferred 语义）', async () => {
    const h = createHarness();
    h.setRunning(false);
    void enqueueFollowUpAndWaitIdle(steerEntry('t5', 'later'));
    await new Promise((resolve) => setTimeout(resolve, 700));
    expect(h.dispatched.map((entry) => entry.text)).toEqual(['later']);
  });

});
