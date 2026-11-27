/**
 * 后台 job owner 结算/取消/监听解除长时 soak：多轮后作业、投递与计时器收敛。
 *
 * @jest-environment node
 */

import { describe, expect, it } from '@jest/globals';
import type { IdeAsyncJobJournalHooks } from '../asyncJobManagerCore';
import { IdeAsyncJobManagerCore } from '../asyncJobManagerCore';
import {
  assertBoundedHeapTrend,
  createHeapTrendSampler,
  createTimerLeakProbe,
  readSoakLimits,
  runSoakStage,
  SoakStageTracker,
  waitForCondition,
} from '../../__tests__/helpers/soakHarness';

/** 可手动结束的任务句柄 */
interface DeferredRun {
  /** 任务执行函数 */
  run: () => Promise<string>;
  /** 结束任务 */
  finish: (value: string) => void;
}

/** 创建可手动结束的任务 */
function createDeferred(): DeferredRun {
  let resolve!: (value: string) => void;
  const promise = new Promise<string>((done) => {
    resolve = done;
  });
  return {
    run: () => promise,
    finish: (value) => {
      resolve(value);
    },
  };
}

/** 立即成功的任务 */
const runOk = async (): Promise<string> => 'ok';

describe('IdeAsyncJobManagerCore owner 长时 soak', () => {
  it('多轮结算/取消/解除监听后作业与计时器收敛', async () => {
    const limits = readSoakLimits(3);
    const tracker = new SoakStageTracker('job-owner');
    const probe = createTimerLeakProbe();
    const heap = createHeapTrendSampler();
    const heartbeats: string[][] = [];
    const settledIds: string[] = [];
    const journal: IdeAsyncJobJournalHooks = {
      start: () => undefined,
      heartbeat: (ids) => {
        heartbeats.push([...ids]);
      },
      settle: (id) => {
        settledIds.push(id);
      },
    };
    const manager = new IdeAsyncJobManagerCore({
      onDeliver: async () => undefined,
      retentionMs: 40,
      consumedEvictionMs: 40,
      retryBaseMs: 5,
      retryMaxMs: 10,
      heartbeatMs: 10,
      maxRunningJobs: 8,
      journal,
    });

    try {
      for (let index = 0; index < limits.rounds; index += 1) {
        await runSoakStage(tracker, `round-${index + 1}`, async () => {
          const owner = `owner-${index}`;
          const thread = `thread-${index}`;
          const quickA = manager.register({
            threadId: thread,
            ownerId: owner,
            label: 'quick-a',
            run: runOk,
          });
          const quickB = manager.register({
            threadId: thread,
            ownerId: owner,
            label: 'quick-b',
            run: runOk,
          });
          expect(quickA).not.toBeNull();
          expect(quickB).not.toBeNull();

          await waitForCondition(
            () =>
              manager.get(quickA!.id)?.status === 'completed' &&
              manager.get(quickB!.id)?.status === 'completed',
            limits.waitTimeoutMs,
          );

          // info watch/unwatch 覆盖观察窗定时器，立即解除后不得残留
          expect(manager.watchJobs([quickA!.id, quickB!.id])).toBe(2);
          expect(manager.unwatchJobs([quickA!.id])).toBe(1);
          expect(manager.unwatchJobs([quickB!.id])).toBe(1);

          const deferred = createDeferred();
          const victim = manager.register({
            threadId: thread,
            ownerId: owner,
            label: 'slow',
            run: deferred.run,
          });
          expect(victim).not.toBeNull();

          let listenerCalls = 0;
          const off = manager.subscribeJobs(thread, () => {
            listenerCalls += 1;
          });
          expect(manager.cancelAllForOwner(owner)).toBe(1);
          const reaped = await manager.cancelAndReapOwnerJobs(owner, Date.now() + 5);
          expect(reaped.settled).toBe(false);
          expect(reaped.pendingJobIds).toContain(victim!.id);
          deferred.finish('late');
          await reaped.completion;
          expect(manager.get(victim!.id)?.status).toBe('cancelled');

          off();
          const frozenCalls = listenerCalls;
          const tail = manager.register({
            threadId: thread,
            ownerId: owner,
            label: 'tail',
            run: runOk,
          });
          expect(tail).not.toBeNull();
          await waitForCondition(
            () => manager.get(tail!.id)?.status === 'completed',
            limits.waitTimeoutMs,
          );
          expect(listenerCalls).toBe(frozenCalls);

          // info 结构有界：retention 到期后该 owner 的作业全部回收
          await waitForCondition(
            () => manager.list(thread).length === 0,
            limits.waitTimeoutMs,
          );
        });
      }

      tracker.mark('assert-structure');
      expect(manager.list()).toHaveLength(0);
      expect(settledIds).toHaveLength(limits.rounds * 4);
      expect(heartbeats.every((ids) => ids.length <= 8)).toBe(true);

      await runSoakStage(tracker, 'dispose', async () => {
        await expect(manager.dispose({ timeoutMs: 500 })).resolves.toBe(true);
      });
      expect(manager.list()).toHaveLength(0);
      expect(
        manager.register({ threadId: 'after', label: 'after', run: runOk }),
      ).toBeNull();

      tracker.mark('assert-timers');
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 30);
      });
      expect(probe.active()).toBeLessThanOrEqual(1);

      heap.sample();
      assertBoundedHeapTrend(limits, tracker, heap);
    } catch (error) {
      throw tracker.wrap(error);
    } finally {
      await manager.dispose({ timeoutMs: 100 }).catch(() => undefined);
      probe.restore();
    }
  }, 60_000);
});
