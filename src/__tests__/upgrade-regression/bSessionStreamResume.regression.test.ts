/**
 * B 层回归：会话中断/恢复、暂停队列顺序与续写链路解析。
 * 使用真实暂停闸门与会话续写纯模块，不启动进程与网络。
 */

import { AgentPauseGate } from '../../main/utils/aiRuntime/core/pause/agentPauseGate';
import {
  orderSteerDeliveries,
  selectPendingSteerDeliveries,
  shouldDeferSteerDelivery,
} from '../../main/utils/aiRuntime/core/pause/pauseQueueSemantics';
import {
  parseContinuationHead,
  resolveContinuationChain,
  selectDirectContinuations,
  type ContinuationHeadCandidate,
} from '../../main/utils/aiRuntime/ide/session/sessionContinuationCore';

/** 构造续写候选 */
const candidate = (input: {
  file: string;
  threadId: string;
  continuationOf?: string;
  createdAt: number;
}): ContinuationHeadCandidate => ({
  file: input.file,
  threadId: input.threadId,
  createdAt: input.createdAt,
  ...(input.continuationOf ? { continuationOf: input.continuationOf } : {}),
});

describe('B 层：暂停与恢复', () => {
  it('暂停可挂起等待方，恢复后释放并回传状态序列', async () => {
    const gate = new AgentPauseGate();
    /** 记录暂停状态变化 */
    const states: boolean[] = [];
    const unsubscribe = gate.subscribe((paused) => states.push(paused));

    expect(gate.pause('user')).toBe(true);
    expect(gate.paused).toBe(true);
    expect(gate.pause('user')).toBe(false);

    /** 等待恢复的挂起点 */
    const waiting = gate.waitUntilResumed({ boundary: 'model-call', threadId: 't1' });
    expect(gate.activeHolds).toBe(1);

    const pausedFor = gate.resume();
    await waiting;
    expect(gate.paused).toBe(false);
    expect(gate.activeHolds).toBe(0);
    expect(pausedFor).toBeGreaterThanOrEqual(0);
    expect(states).toEqual([true, false]);
    unsubscribe();
  });

  it('持有者不匹配时拒绝恢复，匹配后正常恢复', () => {
    const gate = new AgentPauseGate();
    expect(gate.pause('owner-a')).toBe(true);
    expect(gate.resumeByHolder('owner-b')).toBe('holder-mismatch');
    expect(gate.paused).toBe(true);
    expect(gate.resumeByHolder('owner-a')).toBe('ok');
    expect(gate.paused).toBe(false);
    expect(gate.resumeByHolder('owner-a')).toBe('not-paused');
  });

  it('中止信号可让暂停等待直接返回', async () => {
    const gate = new AgentPauseGate();
    expect(gate.pause('user')).toBe(true);
    /** 已中止信号 */
    const controller = new AbortController();
    controller.abort();
    await expect(gate.waitUntilResumed({ signal: controller.signal })).resolves.toBeUndefined();
    expect(gate.activeHolds).toBe(0);
    expect(gate.resume()).toBeGreaterThanOrEqual(0);
  });
});

describe('B 层：暂停队列投递顺序', () => {
  it('暂停期间延迟投递 steer，恢复后按序号升序', () => {
    expect(shouldDeferSteerDelivery(true)).toBe(true);
    expect(shouldDeferSteerDelivery(false)).toBe(false);
    const entries = [{ sequence: 3 }, { sequence: 1 }, { sequence: 2 }];
    expect(orderSteerDeliveries(entries).map((entry) => entry.sequence)).toEqual([1, 2, 3]);
  });

  it('已消费序号不再重复投递', () => {
    const entries = [{ sequence: 1 }, { sequence: 2 }, { sequence: 3 }];
    const pending = selectPendingSteerDeliveries(entries, new Set([2]));
    expect(pending.map((entry) => entry.sequence)).toEqual([1, 3]);
  });
});

describe('B 层：会话续写恢复', () => {
  it('只解析文件头，缺失 threadId 或损坏内容返回 undefined', () => {
    const prefix = `${JSON.stringify({
      threadId: 't1',
      createdAt: 100,
      continuationOf: 'root',
      title: 'ignored',
    })}\n${JSON.stringify({ id: 'e1', kind: 'message' })}\n`;
    expect(parseContinuationHead(prefix)).toEqual({
      threadId: 't1',
      createdAt: 100,
      continuationOf: 'root',
    });
    expect(parseContinuationHead('')).toBeUndefined();
    expect(parseContinuationHead('not-json\n')).toBeUndefined();
    expect(parseContinuationHead(`${JSON.stringify({ createdAt: 1 })}\n`)).toBeUndefined();
  });

  it('直接续写按创建时间排序，链式续写可到达最新叶子', () => {
    const candidates = [
      candidate({ file: 'a.jsonl', threadId: 'c1', continuationOf: 'root', createdAt: 1 }),
      candidate({ file: 'b.jsonl', threadId: 'c2', continuationOf: 'c1', createdAt: 4 }),
      candidate({ file: 'c.jsonl', threadId: 'c3', continuationOf: 'root', createdAt: 3 }),
    ];
    expect(selectDirectContinuations(candidates, 'root').map((item) => item.threadId)).toEqual([
      'c1',
      'c3',
    ]);
    expect(resolveContinuationChain({ threadId: 'root', candidates })).toEqual({
      file: 'b.jsonl',
      threadId: 'c2',
      chain: ['a.jsonl', 'b.jsonl'],
    });
  });

  it('since 过滤旧续写并阻断环路', () => {
    const candidates = [
      candidate({ file: 'a.jsonl', threadId: 'c1', continuationOf: 'root', createdAt: 1 }),
      candidate({ file: 'loop.jsonl', threadId: 'root', continuationOf: 'c1', createdAt: 2 }),
      candidate({ file: 'new.jsonl', threadId: 'c2', continuationOf: 'root', createdAt: 5 }),
    ];
    expect(resolveContinuationChain({ threadId: 'root', candidates, since: 10 })).toBeUndefined();
    expect(resolveContinuationChain({ threadId: 'root', candidates })?.threadId).toBe('c2');
  });
});
