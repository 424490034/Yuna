// src/main/utils/aiRuntime/ide/__tests__/llmTransportCore.test.ts
import {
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
  it('无 env 无设置时使用默认值（idle 900s / hard 1800s / watchdog 开）', () => {
    withEnv(
      {
        YUNA_AGENT_STREAM_IDLE_MS: undefined,
        YUNA_AGENT_ROUND_HARD_MS: undefined,
        YUNA_AGENT_STREAM_WATCHDOG: undefined,
      },
      () => {
        const config = resolveStreamTimeoutConfig();
        expect(config.idleMs).toBe(900_000);
        expect(config.hardMs).toBe(1_800_000);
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
        expect(config.hardMs).toBe(1_800_000);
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
