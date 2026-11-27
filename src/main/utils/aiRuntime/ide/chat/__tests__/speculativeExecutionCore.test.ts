/**
 * speculativeExecutionCore 单元测试：规范序列化/指纹、入队授权、认领复用、证据复核、
 * 提交门、并发上限、丢弃与关闭语义。
 */
import {
  DEFAULT_SPECULATIVE_MAX_IN_FLIGHT,
  SpeculativeOperationCoordinator,
  canonicalJson,
  createExecutionFingerprint,
  type SpeculativeExecutionTelemetry,
  type SpeculativeOperationHost,
  type SpeculativeReadEvidence,
  type SpeculativeToolPolicy,
} from '../speculativeExecutionCore';

/** 创建可手动结算的延迟 */
function createDeferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve: () => void = () => {};
  const promise = new Promise<void>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

/** 默认放行宿主（无证据链） */
function createPassthroughHost(
  overrides?: Partial<SpeculativeOperationHost>,
): SpeculativeOperationHost {
  return {
    authorize: () => true,
    ...overrides,
  };
}

/** 通用策略：assess 始终适格纯操作；execute 返回固定结果并计数 */
function createCountingPolicy(result: string): {
  policy: SpeculativeToolPolicy;
  calls: () => number;
} {
  let calls = 0;
  return {
    policy: {
      assess: () => ({ eligible: true, effect: { kind: 'pure' } }),
      execute: async () => {
        calls += 1;
        return { result };
      },
    },
    calls: () => calls,
  };
}

describe('speculativeExecutionCore', () => {
  describe('canonicalJson / createExecutionFingerprint', () => {
    it('对象键递归排序，数组保序', () => {
      expect(canonicalJson({ b: 1, a: { d: 2, c: [3, 1] } })).toBe(
        '{"a":{"c":[3,1],"d":2},"b":1}',
      );
    });

    it('指纹键序无关、参数或副作用变化即变化', () => {
      const effect = { kind: 'pure' } as const;
      expect(createExecutionFingerprint('t', { a: 1, b: 2 }, effect)).toBe(
        createExecutionFingerprint('t', { b: 2, a: 1 }, effect),
      );
      expect(createExecutionFingerprint('t', { a: 1 }, effect)).not.toBe(
        createExecutionFingerprint('t', { a: 2 }, effect),
      );
      expect(createExecutionFingerprint('t', { a: 1 }, effect)).not.toBe(
        createExecutionFingerprint('u', { a: 1 }, effect),
      );
    });
  });

  describe('admit / claim', () => {
    it('认领复用暂存结果（执行一次，结果直出，记 committed）', async () => {
      const telemetry: SpeculativeExecutionTelemetry[] = [];
      const coordinator = new SpeculativeOperationCoordinator({
        host: createPassthroughHost(),
        onTelemetry: (event) => telemetry.push(event),
      });
      const { policy, calls } = createCountingPolicy('staged');
      const admitted = await coordinator.admit({
        candidateId: 'c1',
        toolName: 'read_file',
        args: { relPath: 'src/a.ts' },
        assessment: { eligible: true, effect: { kind: 'pure' } },
        policy,
      });
      expect(admitted).toBe(true);
      const claimed = await coordinator.claim('c1', 'read_file', { relPath: 'src/a.ts' });
      expect(claimed?.result).toBe('staged');
      expect(calls()).toBe(1);
      expect(coordinator.candidateCount).toBe(0);
      expect(telemetry.some((event) => event.outcome === 'committed')).toBe(true);
    });

    it('参数指纹漂移拒绝认领并丢弃', async () => {
      const telemetry: SpeculativeExecutionTelemetry[] = [];
      const coordinator = new SpeculativeOperationCoordinator({
        host: createPassthroughHost(),
        onTelemetry: (event) => telemetry.push(event),
      });
      const { policy } = createCountingPolicy('staged');
      await coordinator.admit({
        candidateId: 'c1',
        toolName: 'read_file',
        args: { relPath: 'src/a.ts' },
        assessment: { eligible: true, effect: { kind: 'pure' } },
        policy,
      });
      const claimed = await coordinator.claim('c1', 'read_file', { relPath: 'src/b.ts' });
      expect(claimed).toBeUndefined();
      expect(
        telemetry.some(
          (event) => event.outcome === 'discarded' && event.reason === 'fingerprint_mismatch',
        ),
      ).toBe(true);
      expect(coordinator.candidateCount).toBe(0);
    });

    it('同 id 重复登记拒绝', async () => {
      const coordinator = new SpeculativeOperationCoordinator({
        host: createPassthroughHost(),
      });
      const { policy } = createCountingPolicy('staged');
      const assessment = { eligible: true, effect: { kind: 'pure' } } as const;
      expect(
        await coordinator.admit({ candidateId: 'c1', toolName: 't', args: {}, assessment, policy }),
      ).toBe(true);
      expect(
        await coordinator.admit({ candidateId: 'c1', toolName: 't', args: {}, assessment, policy }),
      ).toBe(false);
    });

    it('授权拒绝时不入队', async () => {
      const telemetry: SpeculativeExecutionTelemetry[] = [];
      const coordinator = new SpeculativeOperationCoordinator({
        host: createPassthroughHost({ authorize: () => false }),
        onTelemetry: (event) => telemetry.push(event),
      });
      const { policy, calls } = createCountingPolicy('staged');
      const admitted = await coordinator.admit({
        candidateId: 'c1',
        toolName: 't',
        args: {},
        assessment: { eligible: true, effect: { kind: 'pure' } },
        policy,
      });
      expect(admitted).toBe(false);
      expect(calls()).toBe(0);
      expect(telemetry.some((event) => event.outcome === 'ineligible')).toBe(true);
    });

    it('不适格评估直接拒绝', async () => {
      const telemetry: SpeculativeExecutionTelemetry[] = [];
      const coordinator = new SpeculativeOperationCoordinator({
        host: createPassthroughHost(),
        onTelemetry: (event) => telemetry.push(event),
      });
      const { policy, calls } = createCountingPolicy('staged');
      const admitted = await coordinator.admit({
        candidateId: 'c1',
        toolName: 't',
        args: {},
        assessment: { eligible: false, reason: 'non_trivial_args' },
        policy,
      });
      expect(admitted).toBe(false);
      expect(calls()).toBe(0);
      expect(telemetry[0]?.reason).toBe('non_trivial_args');
    });

    it('执行失败回退（认领返回 undefined，记 discarded）', async () => {
      const telemetry: SpeculativeExecutionTelemetry[] = [];
      const coordinator = new SpeculativeOperationCoordinator({
        host: createPassthroughHost(),
        onTelemetry: (event) => telemetry.push(event),
      });
      const policy: SpeculativeToolPolicy = {
        assess: () => ({ eligible: true, effect: { kind: 'pure' } }),
        execute: async () => {
          throw new Error('boom');
        },
      };
      await coordinator.admit({
        candidateId: 'c1',
        toolName: 't',
        args: {},
        assessment: { eligible: true, effect: { kind: 'pure' } },
        policy,
      });
      const claimed = await coordinator.claim('c1', 't', {});
      expect(claimed).toBeUndefined();
      expect(
        telemetry.some(
          (event) => event.outcome === 'discarded' && event.reason === 'execution_error',
        ),
      ).toBe(true);
    });
  });

  describe('证据链与提交门', () => {
    it('captureEvidence 缺失证据即失败回退', async () => {
      const coordinator = new SpeculativeOperationCoordinator({
        host: createPassthroughHost({ captureEvidence: async () => undefined }),
      });
      const { policy, calls } = createCountingPolicy('staged');
      await coordinator.admit({
        candidateId: 'c1',
        toolName: 't',
        args: {},
        assessment: { eligible: true, effect: { kind: 'pure' } },
        policy,
      });
      const claimed = await coordinator.claim('c1', 't', {});
      expect(claimed).toBeUndefined();
      expect(calls()).toBe(0);
    });

    it('证据附加到产物并传给 validate/commit', async () => {
      const evidence: SpeculativeReadEvidence = {
        kind: 'local_read',
        resource: 'C:/ws/a.ts',
        snapshotDigest: 'abc',
        mtimeMs: 1,
        size: 2,
      };
      const seen: Array<string | undefined> = [];
      const coordinator = new SpeculativeOperationCoordinator({
        host: createPassthroughHost({
          captureEvidence: async () => evidence,
          validate: (_context, captured) => {
            seen.push(captured?.snapshotDigest);
            return true;
          },
          commit: (_context, captured) => {
            seen.push(captured?.resource);
            return true;
          },
        }),
      });
      const { policy } = createCountingPolicy('staged');
      await coordinator.admit({
        candidateId: 'c1',
        toolName: 't',
        args: {},
        assessment: { eligible: true, effect: { kind: 'pure' } },
        policy,
      });
      const claimed = await coordinator.claim('c1', 't', {});
      expect(claimed?.result).toBe('staged');
      expect(seen).toEqual(['abc', 'C:/ws/a.ts']);
    });

    it('validate 拒绝即丢弃', async () => {
      const telemetry: SpeculativeExecutionTelemetry[] = [];
      const coordinator = new SpeculativeOperationCoordinator({
        host: createPassthroughHost({ validate: () => false }),
        onTelemetry: (event) => telemetry.push(event),
      });
      const { policy } = createCountingPolicy('staged');
      await coordinator.admit({
        candidateId: 'c1',
        toolName: 't',
        args: {},
        assessment: { eligible: true, effect: { kind: 'pure' } },
        policy,
      });
      expect(await coordinator.claim('c1', 't', {})).toBeUndefined();
      expect(
        telemetry.some(
          (event) => event.outcome === 'discarded' && event.reason === 'validation_failed',
        ),
      ).toBe(true);
    });

    it('宿主提交门拒绝即丢弃', async () => {
      const coordinator = new SpeculativeOperationCoordinator({
        host: createPassthroughHost({ commit: () => false }),
      });
      const { policy } = createCountingPolicy('staged');
      await coordinator.admit({
        candidateId: 'c1',
        toolName: 't',
        args: {},
        assessment: { eligible: true, effect: { kind: 'pure' } },
        policy,
      });
      expect(await coordinator.claim('c1', 't', {})).toBeUndefined();
    });

    it('策略提交回调可替换交付产物', async () => {
      const coordinator = new SpeculativeOperationCoordinator({
        host: createPassthroughHost(),
      });
      const policy: SpeculativeToolPolicy = {
        assess: () => ({ eligible: true, effect: { kind: 'pure' } }),
        execute: async () => ({ result: 'raw' }),
        commit: (_context, outcome) => ({ result: `${String(outcome.result)}+committed` }),
      };
      await coordinator.admit({
        candidateId: 'c1',
        toolName: 't',
        args: {},
        assessment: { eligible: true, effect: { kind: 'pure' } },
        policy,
      });
      const claimed = await coordinator.claim('c1', 't', {});
      expect(claimed?.result).toBe('raw+committed');
    });
  });

  describe('并发与生命周期', () => {
    it('默认并发上限 2；非法值回落', () => {
      const host = createPassthroughHost();
      expect(new SpeculativeOperationCoordinator({ host }).maxInFlight).toBe(
        DEFAULT_SPECULATIVE_MAX_IN_FLIGHT,
      );
      expect(new SpeculativeOperationCoordinator({ host, maxInFlight: 0 }).maxInFlight).toBe(2);
      expect(new SpeculativeOperationCoordinator({ host, maxInFlight: 3 }).maxInFlight).toBe(3);
    });

    it('maxInFlight=1 时后入队候选等待前候选结算', async () => {
      const gate = createDeferred();
      const order: string[] = [];
      const policy: SpeculativeToolPolicy = {
        assess: () => ({ eligible: true, effect: { kind: 'pure' } }),
        execute: async (context) => {
          order.push(`start:${context.args.id as string}`);
          if (context.args.id === 'a') {
            await gate.promise;
          }
          order.push(`end:${context.args.id as string}`);
          return { result: context.args.id };
        },
      };
      const coordinator = new SpeculativeOperationCoordinator({
        host: createPassthroughHost(),
        maxInFlight: 1,
      });
      await coordinator.admit({
        candidateId: 'ca',
        toolName: 't',
        args: { id: 'a' },
        assessment: { eligible: true, effect: { kind: 'pure' } },
        policy,
      });
      await coordinator.admit({
        candidateId: 'cb',
        toolName: 't',
        args: { id: 'b' },
        assessment: { eligible: true, effect: { kind: 'pure' } },
        policy,
      });
      await Promise.resolve();
      expect(order).toEqual(['start:a']);
      gate.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(order).toEqual(['start:a', 'end:a', 'start:b', 'end:b']);
      expect((await coordinator.claim('cb', 't', { id: 'b' }))?.result).toBe('b');
    });

    it('close 中止在途候选并丢弃全部登记', async () => {
      const aborted: boolean[] = [];
      const policy: SpeculativeToolPolicy = {
        assess: () => ({ eligible: true, effect: { kind: 'pure' } }),
        execute: async (_context, signal) => {
          aborted.push(signal.aborted);
          await new Promise<void>((resolve) => {
            signal.addEventListener('abort', () => resolve(), { once: true });
          });
          aborted.push(signal.aborted);
          return { result: 'late' };
        },
      };
      const coordinator = new SpeculativeOperationCoordinator({
        host: createPassthroughHost(),
      });
      await coordinator.admit({
        candidateId: 'c1',
        toolName: 't',
        args: {},
        assessment: { eligible: true, effect: { kind: 'pure' } },
        policy,
      });
      await Promise.resolve();
      expect(coordinator.candidateCount).toBe(1);
      coordinator.close('stream finished');
      await Promise.resolve();
      await Promise.resolve();
      expect(aborted).toContain(true);
      expect(coordinator.candidateCount).toBe(0);
      expect(await coordinator.claim('c1', 't', {})).toBeUndefined();
      // info close 幂等
      coordinator.close('again');
    });

    it('close 后拒绝新登记', async () => {
      const coordinator = new SpeculativeOperationCoordinator({
        host: createPassthroughHost(),
      });
      coordinator.close('done');
      const { policy } = createCountingPolicy('staged');
      expect(
        await coordinator.admit({
          candidateId: 'c1',
          toolName: 't',
          args: {},
          assessment: { eligible: true, effect: { kind: 'pure' } },
          policy,
        }),
      ).toBe(false);
    });

    it('未登记候选认领直接 undefined', async () => {
      const coordinator = new SpeculativeOperationCoordinator({
        host: createPassthroughHost(),
      });
      expect(await coordinator.claim('missing', 't', {})).toBeUndefined();
    });
  });
});

describe('claimed / aborted 守卫', () => {
  it('同一候选并发认领只允许一个提交', async () => {
    const { policy } = createCountingPolicy('cached');
    const coordinator = new SpeculativeOperationCoordinator({
      host: createPassthroughHost(),
    });
    await coordinator.admit({
      candidateId: 'c1',
      toolName: 't',
      args: {},
      assessment: { eligible: true, effect: { kind: 'pure' } },
      policy,
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const [first, second] = await Promise.all([
      coordinator.claim('c1', 't', {}),
      coordinator.claim('c1', 't', {}),
    ]);
    expect([first?.result, second?.result].filter((item) => item !== undefined)).toEqual([
      'cached',
    ]);
  });

  it('等待结算期间被中止的候选不再提交', async () => {
    const gate = createDeferred();
    const policy: SpeculativeToolPolicy = {
      assess: () => ({ eligible: true, effect: { kind: 'pure' } }),
      execute: async () => {
        await gate.promise;
        return { result: 'late' };
      },
    };
    const commits: string[] = [];
    const coordinator = new SpeculativeOperationCoordinator({
      host: createPassthroughHost({
        commit: () => {
          commits.push('committed');
          return true;
        },
      }),
    });
    await coordinator.admit({
      candidateId: 'c1',
      toolName: 't',
      args: {},
      assessment: { eligible: true, effect: { kind: 'pure' } },
      policy,
    });
    await Promise.resolve();
    const claim = coordinator.claim('c1', 't', {});
    coordinator.discard('c1', 'aborted');
    gate.resolve();
    expect(await claim).toBeUndefined();
    expect(commits).toEqual([]);
  });
});
