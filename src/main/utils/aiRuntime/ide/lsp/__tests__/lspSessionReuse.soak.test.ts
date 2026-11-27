/**
 * LSP 会话复用长时 soak：多轮获取/释放/崩溃重建后统计与计时器收敛。
 *
 * @jest-environment node
 */

import { describe, expect, it } from '@jest/globals';
import { RequestType } from 'vscode-jsonrpc/node';
import type { NotificationType, RequestParam } from 'vscode-jsonrpc/node';
import type { ScopedLspServerConfig } from '../../plugins/pluginLspTypes';
import { LspSessionDaemon } from '../lspSessionDaemon';
import type { LspSessionHandle } from '../lspSessionTypes';
import {
  assertBoundedHeapTrend,
  createHeapTrendSampler,
  createTimerLeakProbe,
  readSoakLimits,
  runSoakStage,
  SoakStageTracker,
} from '../../__tests__/helpers/soakHarness';

/** 初始化请求类型 */
const INIT_REQUEST = new RequestType<Record<string, unknown>, null, void>('initialize');

/** 普通查询请求类型 */
const HOVER_REQUEST = new RequestType<Record<string, unknown>, null, void>('textDocument/hover');

/** 假会话：记录初始化次数、停止次数与保活次数 */
class ReuseSession implements LspSessionHandle {
  /** 会话序号 */
  readonly id: number;
  /** 是否运行中 */
  running = true;
  /** 停止次数 */
  stops = 0;
  /** 初始化次数 */
  initializes = 0;
  /** 保活次数 */
  keepAlives = 0;

  /**
   * @param id 会话序号
   */
  constructor(id: number) {
    this.id = id;
  }

  /** 会话是否仍在运行 */
  isRunning(): boolean {
    return this.running;
  }

  /** 处理请求 */
  async request<P, R, E>(type: RequestType<P, R, E>, _params: RequestParam<P>): Promise<R> {
    if (!this.running) {
      throw new Error('会话已退出');
    }
    if (type.method === 'initialize') {
      this.initializes += 1;
    }
    return null as R;
  }

  /** 处理通知 */
  async notify<P>(_type: NotificationType<P>, _params: RequestParam<P>): Promise<void> {
    if (!this.running) {
      throw new Error('会话已退出');
    }
  }

  /** 停止会话 */
  async stop(): Promise<void> {
    this.stops += 1;
    this.running = false;
  }

  /** 保活回调 */
  keepAlive(): void {
    this.keepAlives += 1;
  }
}

/** 假会话工厂：统计创建次数并支持崩溃模拟 */
class ReuseFactory {
  /** 已创建会话 */
  readonly created: ReuseSession[] = [];
  /** 创建调用次数 */
  calls = 0;

  /** 创建会话 */
  readonly start = async (): Promise<LspSessionHandle> => {
    this.calls += 1;
    const session = new ReuseSession(this.created.length + 1);
    this.created.push(session);
    return session;
  };

  /** 当前存活会话数 */
  runningCount(): number {
    return this.created.filter((session) => session.isRunning()).length;
  }
}

/** 构造最小 LSP 服务配置 */
function mkConfig(): ScopedLspServerConfig {
  return {
    command: 'x',
    extensionToLanguage: { '.py': 'python' },
    scope: 'builtin',
    source: 'builtin',
  };
}

describe('LspSessionDaemon 复用长时 soak', () => {
  it('多轮复用仅重建崩溃会话，统计与计时器收敛', async () => {
    const limits = readSoakLimits(3);
    const tracker = new SoakStageTracker('lsp-reuse');
    const probe = createTimerLeakProbe();
    const heap = createHeapTrendSampler();
    const factory = new ReuseFactory();
    let now = 10_000;
    const daemon = new LspSessionDaemon({
      startSession: factory.start,
      now: () => now,
      idleTtlMs: 1_000,
      autoSweep: false,
      keepAliveIntervalMs: 20,
    });
    const key = { workspaceRoot: '/ws', serverId: 'py', config: mkConfig() };
    let rebuilds = 0;

    try {
      await runSoakStage(tracker, 'warmup', async () => {
        const handle = await daemon.acquire(key);
        expect(handle).not.toBeNull();
        await handle!.request(INIT_REQUEST, {});
        daemon.release(key);
      });

      for (let index = 0; index < limits.rounds; index += 1) {
        await runSoakStage(tracker, `round-${index + 1}`, async () => {
          const handle = await daemon.acquire(key);
          expect(handle).not.toBeNull();
          await handle!.request(HOVER_REQUEST, {});
          daemon.release(key);
          now += 1;

          // info 每轮中段模拟一次进程崩溃，促使重启但不得放大存活会话
          if (index === Math.floor(limits.rounds / 2)) {
            const crashed = factory.created.at(-1)!;
            crashed.running = false;
            const rebuilt = await daemon.acquire(key);
            expect(rebuilt).not.toBeNull();
            expect(rebuilt).not.toBe(handle);
            await rebuilt!.request(INIT_REQUEST, {});
            daemon.release(key);
            rebuilds += 1;
          }
        });

        // info 结构有界：存活/重建会话数只与崩溃次数相关，不随轮次线性增长
        expect(factory.created).toHaveLength(1 + rebuilds);
        expect(daemon.getStats().entries).toBeLessThanOrEqual(1);
      }

      tracker.mark('assert-stats');
      expect(factory.created.every((session) => session.stops <= 1)).toBe(true);
      expect(factory.created[0]!.initializes).toBe(1);
      expect(daemon.getStats()).toMatchObject({
        entries: 1,
        starting: 0,
        keepAliveTimers: 1,
        sweepRunning: false,
      });

      await runSoakStage(tracker, 'dispose-all', async () => {
        await daemon.disposeAll();
        expect(factory.runningCount()).toBe(0);
        expect(daemon.getStats()).toEqual({
          entries: 0,
          starting: 0,
          keepAliveTimers: 0,
          sweepRunning: false,
        });
      });

      tracker.mark('assert-timers');
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 20);
      });
      expect(probe.active()).toBeLessThanOrEqual(1);

      heap.sample();
      assertBoundedHeapTrend(limits, tracker, heap);
    } catch (error) {
      throw tracker.wrap(error);
    } finally {
      await daemon.disposeAll().catch(() => undefined);
      probe.restore();
    }
  }, 60_000);
});
