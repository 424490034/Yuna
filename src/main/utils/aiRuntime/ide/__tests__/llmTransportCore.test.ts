// src/main/utils/aiRuntime/ide/__tests__/llmTransportCore.test.ts
import {
  createStreamTimeoutManager,
  DEFAULT_ROUND_HARD_TIMEOUT_MS,
  resolveRoundHardTimeoutMs,
  isRetryableTransportError,
  resolveStreamTimeoutConfig,
  resolveSubStreamIdleTimeoutMs,
  toPositiveMs,
} from '../../core/llmTransportCore';

/** 保存/恢复环境变量的工具函数（避免用例间串扰） */
function withEnv(env: Record<string, string | undefined>, fn: () => void): void {
  const saved: Record<string, string | undefined> = {};
  for (const [k, v] of Object.entries(env)) {
    saved[k] = process.env[k];
    if (v === undefined) {
      delete process.env[k];
    } else {
      process.env[k] = v;
    }
  }
  try {
    fn();
  } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) {
        delete process.env[k];
      } else {
        process.env[k] = v;
      }
    }
  }
}

describe('toPositiveMs', () => {
  it('有限正数原样返回', () => {
    expect(toPositiveMs(5000)).toBe(5000);
    expect(toPositiveMs('2500')).toBe(2500);
  });

  it('非正数/非法值返回 undefined', () => {
    expect(toPositiveMs(0)).toBeUndefined();
    expect(toPositiveMs(-1)).toBeUndefined();
    expect(toPositiveMs('abc')).toBeUndefined();
    expect(toPositiveMs(undefined)).toBeUndefined();
  });
});

describe('resolveStreamTimeoutConfig', () => {
  it('缺省无 env 无设置时使用默认值（idle 900s / hard 缺省 4h / watchdog 开）', () => {
    withEnv(
      {
        YUNA_AGENT_STREAM_IDLE_MS: undefined,
        YUNA_AGENT_ROUND_HARD_MS: undefined,
        YUNA_AGENT_STREAM_WATCHDOG: undefined,
      },
      () => {
        const config = resolveStreamTimeoutConfig();
        expect(config.idleMs).toBe(900_000);
        expect(config.hardMs).toBe(DEFAULT_ROUND_HARD_TIMEOUT_MS);
        expect(config.idleWatchdogEnabled).toBe(true);
      },
    );
  });

  it('env 优先级高于设置域', () => {
    withEnv(
      { YUNA_AGENT_STREAM_IDLE_MS: '600000', YUNA_AGENT_ROUND_HARD_MS: undefined, YUNA_AGENT_STREAM_WATCHDOG: undefined },
      () => {
        const config = resolveStreamTimeoutConfig({ streamIdleTimeoutMs: 120_000 });
        expect(config.idleMs).toBe(600_000);
      },
    );
  });

  it('设置域 streamIdleTimeoutMs / roundHardTimeoutMs 生效', () => {
    withEnv(
      {
        YUNA_AGENT_STREAM_IDLE_MS: undefined,
        YUNA_AGENT_ROUND_HARD_MS: undefined,
        YUNA_AGENT_STREAM_WATCHDOG: undefined,
      },
      () => {
        const config = resolveStreamTimeoutConfig({
          streamIdleTimeoutMs: 60_000,
          roundHardTimeoutMs: 300_000,
        });
        expect(config.idleMs).toBe(60_000);
        expect(config.hardMs).toBe(300_000);
      },
    );
  });

  it('hard 低于 idle 时抬升到 idle', () => {
    withEnv(
      {
        YUNA_AGENT_STREAM_IDLE_MS: undefined,
        YUNA_AGENT_ROUND_HARD_MS: undefined,
        YUNA_AGENT_STREAM_WATCHDOG: undefined,
      },
      () => {
        const config = resolveStreamTimeoutConfig({ streamIdleTimeoutMs: 60_000, roundHardTimeoutMs: 30_000 });
        expect(config.hardMs).toBe(60_000);
      },
    );
  });

  it('watchdog 关闭：env 0 或设置域显式 false', () => {
    withEnv(
      {
        YUNA_AGENT_STREAM_IDLE_MS: undefined,
        YUNA_AGENT_ROUND_HARD_MS: undefined,
        YUNA_AGENT_STREAM_WATCHDOG: '0',
      },
      () => {
        expect(resolveStreamTimeoutConfig().idleWatchdogEnabled).toBe(false);
      },
    );
    withEnv(
      {
        YUNA_AGENT_STREAM_IDLE_MS: undefined,
        YUNA_AGENT_ROUND_HARD_MS: undefined,
        YUNA_AGENT_STREAM_WATCHDOG: undefined,
      },
      () => {
        expect(
          resolveStreamTimeoutConfig({ streamIdleWatchdogEnabled: false }).idleWatchdogEnabled,
        ).toBe(false);
      },
    );
  });

  it('设置域非法值被忽略回落默认', () => {
    withEnv(
      {
        YUNA_AGENT_STREAM_IDLE_MS: undefined,
        YUNA_AGENT_ROUND_HARD_MS: undefined,
        YUNA_AGENT_STREAM_WATCHDOG: undefined,
      },
      () => {
        const config = resolveStreamTimeoutConfig({ streamIdleTimeoutMs: -5, roundHardTimeoutMs: 'abc' });
        expect(config.idleMs).toBe(900_000);
        expect(config.hardMs).toBe(DEFAULT_ROUND_HARD_TIMEOUT_MS);
      },
    );
  });

  it('设置域 0 显式关闭轮级墙钟', () => {
    withEnv(
      {
        YUNA_AGENT_STREAM_IDLE_MS: undefined,
        YUNA_AGENT_ROUND_HARD_MS: undefined,
        YUNA_AGENT_STREAM_WATCHDOG: undefined,
      },
      () => {
        expect(resolveStreamTimeoutConfig({ roundHardTimeoutMs: 0 }).hardMs).toBe(0);
      },
    );
  });

  it('首包预警默认 120s，env 可覆盖且 0 显式关闭', () => {
    withEnv(
      {
        YUNA_AGENT_STREAM_FIRST_CHUNK_WARN_MS: undefined,
      },
      () => {
        expect(resolveStreamTimeoutConfig().firstChunkWarnMs).toBe(120_000);
      },
    );
    withEnv(
      {
        YUNA_AGENT_STREAM_FIRST_CHUNK_WARN_MS: '90000',
      },
      () => {
        expect(resolveStreamTimeoutConfig().firstChunkWarnMs).toBe(90_000);
      },
    );
    withEnv(
      {
        YUNA_AGENT_STREAM_FIRST_CHUNK_WARN_MS: '0',
      },
      () => {
        expect(resolveStreamTimeoutConfig().firstChunkWarnMs).toBe(0);
      },
    );
    withEnv(
      {
        YUNA_AGENT_STREAM_FIRST_CHUNK_WARN_MS: '-5',
      },
      () => {
        // info 负值按 0 处理（关闭），不产生非法计时器
        expect(resolveStreamTimeoutConfig().firstChunkWarnMs).toBe(0);
      },
    );
  });

  it('首包终止默认 600s，env 可覆盖且 0 显式关闭', () => {
    withEnv(
      {
        YUNA_AGENT_STREAM_FIRST_CHUNK_MS: undefined,
      },
      () => {
        expect(resolveStreamTimeoutConfig().firstChunkMs).toBe(600_000);
      },
    );
    withEnv(
      {
        YUNA_AGENT_STREAM_FIRST_CHUNK_MS: '60000',
      },
      () => {
        expect(resolveStreamTimeoutConfig().firstChunkMs).toBe(60_000);
      },
    );
    withEnv(
      {
        YUNA_AGENT_STREAM_FIRST_CHUNK_MS: '0',
      },
      () => {
        expect(resolveStreamTimeoutConfig().firstChunkMs).toBe(0);
      },
    );
    withEnv(
      {
        YUNA_AGENT_STREAM_FIRST_CHUNK_MS: '-5',
      },
      () => {
        // info 负值按 0 处理（关闭），不产生非法计时器
        expect(resolveStreamTimeoutConfig().firstChunkMs).toBe(0);
      },
    );
  });
});

describe('resolveSubStreamIdleTimeoutMs', () => {
  it('无 env 无设置时默认 300s', () => {
    withEnv({ YUNA_SUB_AGENT_STREAM_IDLE_MS: undefined }, () => {
      expect(resolveSubStreamIdleTimeoutMs()).toBe(300_000);
    });
  });

  it('env 优先级高于设置域', () => {
    withEnv({ YUNA_SUB_AGENT_STREAM_IDLE_MS: '450000' }, () => {
      expect(resolveSubStreamIdleTimeoutMs({ streamIdleTimeoutMs: 200_000 })).toBe(450_000);
    });
  });

  it('设置域 streamIdleTimeoutMs 生效', () => {
    withEnv({ YUNA_SUB_AGENT_STREAM_IDLE_MS: undefined }, () => {
      expect(resolveSubStreamIdleTimeoutMs({ streamIdleTimeoutMs: 200_000 })).toBe(200_000);
    });
  });
});

describe('resolveRoundHardTimeoutMs', () => {
  it('缺省/非法值默认 4h 轮级墙钟', () => {
    withEnv({ YUNA_AGENT_ROUND_HARD_MS: undefined }, () => {
      expect(resolveRoundHardTimeoutMs()).toBe(14_400_000);
      expect(resolveRoundHardTimeoutMs({ roundHardTimeoutMs: 'abc' })).toBe(14_400_000);
      expect(resolveRoundHardTimeoutMs({ roundHardTimeoutMs: -1 })).toBe(14_400_000);
    });
  });

  it('设置域正值生效；0 显式关闭', () => {
    withEnv({ YUNA_AGENT_ROUND_HARD_MS: undefined }, () => {
      expect(resolveRoundHardTimeoutMs({ roundHardTimeoutMs: 300_000 })).toBe(300_000);
      expect(resolveRoundHardTimeoutMs({ roundHardTimeoutMs: 0 })).toBe(0);
    });
  });

  it('env 优先级高于设置域，且 0 可显式关闭', () => {
    withEnv({ YUNA_AGENT_ROUND_HARD_MS: '120000' }, () => {
      expect(resolveRoundHardTimeoutMs({ roundHardTimeoutMs: 300_000 })).toBe(120_000);
    });
    withEnv({ YUNA_AGENT_ROUND_HARD_MS: '0' }, () => {
      expect(resolveRoundHardTimeoutMs({ roundHardTimeoutMs: 300_000 })).toBe(0);
    });
  });

  it('env 非法值回落设置域', () => {
    withEnv({ YUNA_AGENT_ROUND_HARD_MS: 'abc' }, () => {
      expect(resolveRoundHardTimeoutMs({ roundHardTimeoutMs: 300_000 })).toBe(300_000);
    });
  });
});

describe('createStreamTimeoutManager', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('hardMs=0 时不装载硬超时（无空闲且无硬计时则不中止）', () => {
    const onAbort = jest.fn();
    const mgr = createStreamTimeoutManager(
      { idleMs: 0, idleWatchdogEnabled: false, firstChunkWarnMs: 0, firstChunkMs: 0, hardMs: 0 },
      onAbort,
    );
    mgr.start();
    jest.advanceTimersByTime(10_000_000);
    expect(onAbort).not.toHaveBeenCalled();
    mgr.stop();
  });

  it('hardMs>0 到点以 hard 原因回调', () => {
    const onAbort = jest.fn();
    const mgr = createStreamTimeoutManager(
      { idleMs: 0, idleWatchdogEnabled: false, firstChunkWarnMs: 0, firstChunkMs: 0, hardMs: 1000 },
      onAbort,
    );
    mgr.start();
    jest.advanceTimersByTime(999);
    expect(onAbort).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(onAbort).toHaveBeenCalledWith('hard');
    mgr.stop();
  });

  it('硬超时为纯墙钟：pause 期间仍照常到点（等待永不结算时由墙钟兜底）', () => {
    const onAbort = jest.fn();
    const mgr = createStreamTimeoutManager(
      { idleMs: 0, idleWatchdogEnabled: false, firstChunkWarnMs: 0, firstChunkMs: 0, hardMs: 1000 },
      onAbort,
    );
    mgr.start();
    mgr.pause();
    jest.advanceTimersByTime(999);
    expect(onAbort).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(onAbort).toHaveBeenCalledWith('hard');
    mgr.stop();
  });

  it('idle 被 pause 暂停：暂停期间空闲不中止，resume 后重新计时', () => {
    const onAbort = jest.fn();
    const mgr = createStreamTimeoutManager(
      { idleMs: 1000, idleWatchdogEnabled: true, firstChunkWarnMs: 0, firstChunkMs: 0, hardMs: 0 },
      onAbort,
    );
    mgr.start();
    mgr.pause();
    jest.advanceTimersByTime(5000);
    expect(onAbort).not.toHaveBeenCalled();
    mgr.resume();
    jest.advanceTimersByTime(999);
    expect(onAbort).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(onAbort).toHaveBeenCalledWith('idle');
    mgr.stop();
  });

  it('idle 超时以 idle 原因回调', () => {
    const onAbort = jest.fn();
    const mgr = createStreamTimeoutManager(
      { idleMs: 1000, idleWatchdogEnabled: true, firstChunkWarnMs: 0, firstChunkMs: 0, hardMs: 0 },
      onAbort,
    );
    mgr.start();
    jest.advanceTimersByTime(1000);
    expect(onAbort).toHaveBeenCalledWith('idle');
    mgr.stop();
  });

  it('onChunk 重置 idle 计时（持续活动不中止）', () => {
    const onAbort = jest.fn();
    const mgr = createStreamTimeoutManager(
      { idleMs: 1000, idleWatchdogEnabled: true, firstChunkWarnMs: 0, firstChunkMs: 0, hardMs: 0 },
      onAbort,
    );
    mgr.start();
    for (let i = 0; i < 5; i += 1) {
      jest.advanceTimersByTime(900);
      mgr.onChunk();
    }
    expect(onAbort).not.toHaveBeenCalled();
    mgr.stop();
  });

  it('firstChunkMs>0 首包终止到点以 first-chunk 原因回调', () => {
    const onAbort = jest.fn();
    const mgr = createStreamTimeoutManager(
      { idleMs: 0, idleWatchdogEnabled: false, firstChunkWarnMs: 0, firstChunkMs: 1000, hardMs: 0 },
      onAbort,
    );
    mgr.start();
    jest.advanceTimersByTime(999);
    expect(onAbort).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(onAbort).toHaveBeenCalledWith('first-chunk');
    mgr.stop();
  });

  it('首包预警到点不中止，首包终止到点才中止', () => {
    const onAbort = jest.fn();
    const mgr = createStreamTimeoutManager(
      { idleMs: 0, idleWatchdogEnabled: false, firstChunkWarnMs: 500, firstChunkMs: 1000, hardMs: 0 },
      onAbort,
    );
    mgr.start();
    // info 预警时限已过：不触发任何中止
    jest.advanceTimersByTime(500);
    expect(onAbort).not.toHaveBeenCalled();
    // info 终止时限到点：以 first-chunk 中止
    jest.advanceTimersByTime(500);
    expect(onAbort).toHaveBeenCalledWith('first-chunk');
    mgr.stop();
  });

  it('首包到达后解除预警与终止看门狗（后续间隔只受 idle 约束）', () => {
    const onAbort = jest.fn();
    const mgr = createStreamTimeoutManager(
      { idleMs: 5000, idleWatchdogEnabled: true, firstChunkWarnMs: 500, firstChunkMs: 1000, hardMs: 0 },
      onAbort,
    );
    mgr.start();
    // info 首包在预警时限内到达
    jest.advanceTimersByTime(500);
    mgr.onChunk();
    // info 预警/终止时限均已过但首包已到，不触发 first-chunk
    jest.advanceTimersByTime(2000);
    expect(onAbort).not.toHaveBeenCalled();
    // info 后续间隔未超 idle，也不触发 idle
    jest.advanceTimersByTime(2000);
    mgr.onChunk();
    jest.advanceTimersByTime(2000);
    expect(onAbort).not.toHaveBeenCalled();
    mgr.stop();
  });

  it('firstChunkMs=0 关闭首包终止（预警仍可独立生效但不中止）', () => {
    const onAbort = jest.fn();
    const mgr = createStreamTimeoutManager(
      { idleMs: 0, idleWatchdogEnabled: false, firstChunkWarnMs: 500, firstChunkMs: 0, hardMs: 0 },
      onAbort,
    );
    mgr.start();
    jest.advanceTimersByTime(10_000_000);
    expect(onAbort).not.toHaveBeenCalled();
    mgr.stop();
  });
});


describe('isRetryableTransportError 瞬态判定', () => {
  it('Chromium 网络栈 net::ERR_* 瞬态码 → 可重试', () => {
    // info Electron net 栈错误以 net::ERR_* 冒泡（errno 形态不可得），与 errno 同口径判定
    expect(isRetryableTransportError(new Error('net::ERR_CONNECTION_REFUSED'))).toBe(true);
    expect(isRetryableTransportError(new Error('net::ERR_CONNECTION_RESET'))).toBe(true);
    expect(isRetryableTransportError(new Error('net::ERR_TIMED_OUT'))).toBe(true);
  });

  it('既有 errno 形态判定不回归', () => {
    expect(isRetryableTransportError(new TypeError('fetch failed'))).toBe(true);
    expect(isRetryableTransportError(new Error('connect ECONNREFUSED 127.0.0.1:9'))).toBe(true);
    expect(isRetryableTransportError(new Error('net::ERR_INVALID_URL'))).toBe(false);
  });

  it('Chromium 泛化失败与家族兜底 → 可重试；确定性码保持不可重试', () => {
    // info ERR_FAILED 是代理断流/长 SSE 切断的泛化形态（SimpleURLLoader 堆栈），重试可恢复
    expect(isRetryableTransportError(new Error('net::ERR_FAILED'))).toBe(true);
    // info 家族兜底：未收录的新码排除确定性语义后默认瞬态
    expect(isRetryableTransportError(new Error('net::ERR_HTTP2_PROTOCOL_ERROR'))).toBe(true);
    // info 确定性码（参数错误/证书/主动中止）不因家族兜底而误重试
    expect(isRetryableTransportError(new Error('net::ERR_INVALID_URL'))).toBe(false);
    expect(isRetryableTransportError(new Error('net::ERR_CERT_AUTHORITY_INVALID'))).toBe(false);
    expect(isRetryableTransportError(new Error('net::ERR_ABORTED'))).toBe(false);
  });
});
