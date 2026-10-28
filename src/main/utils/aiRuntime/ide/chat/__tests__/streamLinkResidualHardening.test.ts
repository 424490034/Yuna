/**
 * @jest-environment node
 */
// info 流链路残余隐患修复接线测试：
// info F1 工具看门狗（超时告警触发 / env 关闭不装钟 / pause 装载 resume 解除）；
// info F2 rearmFirstChunk API 与流重建点接线；F3 Retry-After 60s 上限；
// info F4 drop-continue 路径 onKeepalive 接线；F6 下划线 server_error 命中 transient
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  createStreamTimeoutManager,
  resolveToolWatchdogMs,
} from '../../../core/llmTransportCore';
import { isTransientIdeStreamError } from '../streamSalvageCore';
import { buildModelHttpError } from '../../../core/nativeLanguageModel';
import type { NativeLanguageModelConfig } from '../../../core/nativeLanguageModel';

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

// info ideChatService 顶层引入 LSP/MCP/技能/快照等模块，jest 无法直接加载，接线断言走源码契约
const chatServiceSource = readFileSync(
  join(__dirname, '..', 'ideChatService.ts'),
  'utf8',
);

describe('resolveToolWatchdogMs（F1 工具看门狗挂钟）', () => {
  it('缺省 30 分钟；env 覆盖生效；0 显式关闭；非法值回落默认', () => {
    withEnv({ YUNA_AGENT_TOOL_WATCHDOG_MS: undefined }, () => {
      expect(resolveToolWatchdogMs()).toBe(30 * 60_000);
    });
    withEnv({ YUNA_AGENT_TOOL_WATCHDOG_MS: '60000' }, () => {
      expect(resolveToolWatchdogMs()).toBe(60_000);
    });
    withEnv({ YUNA_AGENT_TOOL_WATCHDOG_MS: '0' }, () => {
      expect(resolveToolWatchdogMs()).toBe(0);
    });
    withEnv({ YUNA_AGENT_TOOL_WATCHDOG_MS: 'abc' }, () => {
      expect(resolveToolWatchdogMs()).toBe(30 * 60_000);
    });
  });
});

describe('createStreamTimeoutManager 工具看门狗（F1）', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('pause 装载工具挂钟：到点 warn 告警并以 tool 原因中止', () => {
    withEnv({ YUNA_AGENT_TOOL_WATCHDOG_MS: '1000' }, () => {
      const onAbort = jest.fn();
      const mgr = createStreamTimeoutManager(
        { idleMs: 0, idleWatchdogEnabled: false, firstChunkWarnMs: 0, firstChunkMs: 0, hardMs: 0 },
        onAbort,
        { warn: jest.fn() },
      );
      mgr.start();
      // info 流活动后进入工具执行窗口（pause）
      mgr.onChunk();
      mgr.pause();
      jest.advanceTimersByTime(999);
      expect(onAbort).not.toHaveBeenCalled();
      jest.advanceTimersByTime(1);
      expect(onAbort).toHaveBeenCalledWith('tool');
      mgr.stop();
    });
  });

  it('env 关闭（0）不装钟：pause 窗口内挂钟不触发', () => {
    withEnv({ YUNA_AGENT_TOOL_WATCHDOG_MS: '0' }, () => {
      const onAbort = jest.fn();
      const mgr = createStreamTimeoutManager(
        { idleMs: 0, idleWatchdogEnabled: false, firstChunkWarnMs: 0, firstChunkMs: 0, hardMs: 0 },
        onAbort,
        { warn: jest.fn() },
      );
      mgr.start();
      mgr.onChunk();
      mgr.pause();
      jest.advanceTimersByTime(10_000_000);
      expect(onAbort).not.toHaveBeenCalled();
      mgr.stop();
    });
  });

  it('resume 解除工具挂钟：工具结算后挂钟不再到点', () => {
    withEnv({ YUNA_AGENT_TOOL_WATCHDOG_MS: '1000' }, () => {
      const onAbort = jest.fn();
      const mgr = createStreamTimeoutManager(
        { idleMs: 0, idleWatchdogEnabled: false, firstChunkWarnMs: 0, firstChunkMs: 0, hardMs: 0 },
        onAbort,
        { warn: jest.fn() },
      );
      mgr.start();
      mgr.onChunk();
      mgr.pause();
      mgr.resume();
      jest.advanceTimersByTime(10_000_000);
      expect(onAbort).not.toHaveBeenCalled();
      mgr.stop();
    });
  });

  it('审批门等待同属 pause 窗口：挂钟覆盖（审批门不单独豁免挂钟）', () => {
    withEnv({ YUNA_AGENT_TOOL_WATCHDOG_MS: '1000' }, () => {
      const onAbort = jest.fn();
      const mgr = createStreamTimeoutManager(
        { idleMs: 0, idleWatchdogEnabled: false, firstChunkWarnMs: 0, firstChunkMs: 0, hardMs: 0 },
        onAbort,
        { warn: jest.fn() },
      );
      mgr.start();
      mgr.onChunk();
      // info 审批门等待同样是 pause 窗口（runMistakeLimitGate/工具审批共用 pause），挂钟覆盖兜底
      mgr.pause();
      jest.advanceTimersByTime(1000);
      expect(onAbort).toHaveBeenCalledWith('tool');
      mgr.stop();
    });
  });
});

describe('rearmFirstChunk（F2 流重建点重装首包看门狗）', () => {
  beforeEach(() => {
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('首包到达解除后 rearm 重装：重建流零字节挂死按 first-chunk 中止', () => {
    const onAbort = jest.fn();
    const mgr = createStreamTimeoutManager(
      { idleMs: 0, idleWatchdogEnabled: false, firstChunkWarnMs: 0, firstChunkMs: 1000, hardMs: 0 },
      onAbort,
      { warn: jest.fn() },
    );
    mgr.start();
    // info 前一轮首包已到达（解除首包看门狗）
    mgr.onChunk();
    jest.advanceTimersByTime(5000);
    expect(onAbort).not.toHaveBeenCalled();
    // info 流重建（salvage/续写/折入）：重装首包看门狗
    mgr.rearmFirstChunk();
    jest.advanceTimersByTime(999);
    expect(onAbort).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(onAbort).toHaveBeenCalledWith('first-chunk');
    mgr.stop();
  });

  it('rearm 后首包正常到达即解除（不误杀重建流）', () => {
    const onAbort = jest.fn();
    const mgr = createStreamTimeoutManager(
      { idleMs: 0, idleWatchdogEnabled: false, firstChunkWarnMs: 0, firstChunkMs: 1000, hardMs: 0 },
      onAbort,
      { warn: jest.fn() },
    );
    mgr.start();
    mgr.onChunk();
    mgr.rearmFirstChunk();
    jest.advanceTimersByTime(500);
    mgr.onChunk();
    jest.advanceTimersByTime(10_000);
    expect(onAbort).not.toHaveBeenCalled();
    mgr.stop();
  });
});

describe('parseRetryAfterMs 60s 上限（F3，经 buildModelHttpError 验证）', () => {
  // info 最小 config（仅错误消息引用 provider 字段）
  const config = {
    provider: 'test',
    modelId: 'test-model',
  } as NativeLanguageModelConfig;

  const responseWithRetryAfter = (seconds: string): Response =>
    ({ status: 429, headers: new Headers({ 'retry-after': seconds }) }) as unknown as Response;

  it('Retry-After 3600s 被钳到 60s', () => {
    const err = buildModelHttpError('Test', config, 'doStream', responseWithRetryAfter('3600'), '');
    expect(err.retryAfterMs).toBe(60_000);
  });

  it('Retry-After 30s 正常透传不受钳制', () => {
    const err = buildModelHttpError('Test', config, 'doStream', responseWithRetryAfter('30'), '');
    expect(err.retryAfterMs).toBe(30_000);
  });

  it('非法 Retry-After 返回 undefined', () => {
    const err = buildModelHttpError('Test', config, 'doStream', responseWithRetryAfter('bogus'), '');
    expect(err.retryAfterMs).toBeUndefined();
  });
});

describe('F4 drop-continue 路径 onKeepalive 接线（源码契约）', () => {
  it('四条流重建路径均接 onKeepalive（首轮流/salvage/续写/折入）', () => {
    // info 全文匹配 onKeepalive 接线数量：主轮 4 处 adaptChatStream 全部接线
    const matches = chatServiceSource.match(/onKeepalive: \(\) => timeoutManager\.onChunk\(\)/g) ?? [];
    expect(matches.length).toBeGreaterThanOrEqual(4);
  });

  it('drop-continue 的 adaptChatStream 配置块包含 onKeepalive 字段', () => {
    // info 定位 dropEvents 构造块，确认其 options 含 onKeepalive（此前唯一漏接的重建路径）
    const idx = chatServiceSource.indexOf('const dropEvents = adaptChatStream(');
    expect(idx).toBeGreaterThanOrEqual(0);
    const block = chatServiceSource.slice(idx, idx + 800);
    expect(block).toContain('onKeepalive');
  });
});

describe('F6 AIRUNTIME_SERVER_ERROR 命中 transient regex', () => {
  it('下划线形态 server_error / SERVER_ERROR 判定为可恢复', () => {
    expect(isTransientIdeStreamError('AIRUNTIME_SERVER_ERROR')).toBe(true);
    expect(isTransientIdeStreamError('native server_error upstream')).toBe(true);
    expect(isTransientIdeStreamError('Internal Server Error 500')).toBe(true);
  });

  it('非 transient 类不受影响', () => {
    expect(isTransientIdeStreamError('invalid api key (401)')).toBe(false);
  });
});
