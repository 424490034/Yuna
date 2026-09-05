/**
 * agentActionsCore 测试 — sendInput 推导 / 生命周期推导 / wait 状态表与轮询
 */
import {
  deriveLifecycle,
  deriveSendInput,
  deriveWaitStatuses,
  isWaitSatisfied,
  runWaitLoop,
  type AgentWaitParams,
} from '../agentActionsCore';

describe('agentActionsCore', () => {
  describe('deriveSendInput', () => {
    it('未运行时返回 idle-agent', () => {
      const result = deriveSendInput(false, {
        threadId: 't1',
        agentId: 't1',
        message: 'hello',
        interrupt: false,
      });
      expect(result).toEqual({ ok: false, error: 'idle-agent' });
    });

    it('运行中返回排队成功', () => {
      const result = deriveSendInput(true, {
        threadId: 't1',
        agentId: 't1',
        message: 'hello',
        interrupt: false,
      });
      expect(result).toEqual({ ok: true, queued: true, interrupted: false });
    });

    it('interrupt=true 时标记中断语义', () => {
      const result = deriveSendInput(true, {
        threadId: 't1',
        agentId: 't1',
        message: 'stop that',
        interrupt: true,
      });
      expect(result).toEqual({ ok: true, queued: true, interrupted: true });
    });
  });

  describe('deriveLifecycle', () => {
    it('条目缺失返回 null', () => {
      expect(deriveLifecycle('close', undefined)).toBeNull();
      expect(deriveLifecycle('resume', undefined)).toBeNull();
    });

    it('close 对运行条目返回 changed', () => {
      expect(deriveLifecycle('close', { status: 'running' })).toEqual({ changed: true });
      expect(deriveLifecycle('close', { status: 'waiting_input' })).toEqual({ changed: true });
    });

    it('close 对终态条目幂等 no-op', () => {
      expect(deriveLifecycle('close', { status: 'completed' })).toEqual({ changed: false });
      expect(deriveLifecycle('close', { status: 'closed' })).toEqual({ changed: false });
    });

    it('resume 对终态条目返回 changed', () => {
      expect(deriveLifecycle('resume', { status: 'completed' })).toEqual({ changed: true });
      expect(deriveLifecycle('resume', { status: 'failed' })).toEqual({ changed: true });
      expect(deriveLifecycle('resume', { status: 'closed' })).toEqual({ changed: true });
    });

    it('resume 对运行条目幂等 no-op', () => {
      expect(deriveLifecycle('resume', { status: 'running' })).toEqual({ changed: false });
    });
  });

  describe('deriveWaitStatuses', () => {
    it('主 agent id 映射运行态', () => {
      const statuses = deriveWaitStatuses(['t1'], 't1', undefined, true);
      expect(statuses).toEqual({ t1: { status: 'running' } });
    });

    it('非运行时回退条目状态', () => {
      const statuses = deriveWaitStatuses(['t1'], 't1', { status: 'completed' }, false);
      expect(statuses).toEqual({ t1: { status: 'completed' } });
    });

    it('未知 agent id 返回 unknown', () => {
      const statuses = deriveWaitStatuses(['t1', 'ghost'], 't1', { status: 'completed' }, false);
      expect(statuses).toEqual({
        t1: { status: 'completed' },
        ghost: { status: 'unknown' },
      });
    });
  });

  describe('isWaitSatisfied', () => {
    it('全部非 running 时满足', () => {
      expect(isWaitSatisfied({ a: { status: 'completed' } })).toBe(true);
      expect(isWaitSatisfied({ a: { status: 'running' } })).toBe(false);
    });
  });

  describe('runWaitLoop', () => {
    const baseParams: AgentWaitParams = {
      threadId: 't1',
      agentIds: ['t1'],
      timeoutMs: 1000,
    };

    it('运行结束后返回未超时', async () => {
      let running = true;
      const result = await runWaitLoop(
        baseParams,
        () => running,
        async () => {
          running = false;
        },
      );
      expect(result.ok).toBe(true);
      expect(result.timedOut).toBe(false);
      // info 无持久化条目且运行已结束 → unknown（运行态消失）
      expect(result.statuses).toEqual({ t1: { status: 'unknown' } });
    });

    it('超时返回 timedOut 与 running 状态', async () => {
      let waited = 0;
      const result = await runWaitLoop(
        baseParams,
        () => true,
        async (ms) => {
          waited += ms;
        },
      );
      expect(result.ok).toBe(true);
      expect(result.timedOut).toBe(true);
      expect(waited).toBeGreaterThanOrEqual(baseParams.timeoutMs);
    });
  });
});
