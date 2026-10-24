/**
 * 进程级暂停门 RPC 单测
 *
 * 覆盖 pause / resume / pauseStatus 三个动作的返回形状与幂等语义。
 */
import { agentPauseGate } from '../../../../aiRuntime/core/pause/agentPauseGate';
import {
  handlePauseRpcAction,
  isPauseRpcAction,
  releasePauseForHolder,
} from '../chatPauseRpc';

/** 每个用例结束后释放暂停门，避免跨用例泄漏 */
afterEach(() => {
  agentPauseGate.resume();
});

describe('暂停门 RPC · 动作识别', () => {
  it('识别三个暂停语义动作', () => {
    expect(isPauseRpcAction('pause')).toBe(true);
    expect(isPauseRpcAction('resume')).toBe(true);
    expect(isPauseRpcAction('pauseStatus')).toBe(true);
    expect(isPauseRpcAction('chat:abort')).toBe(false);
  });
});

describe('暂停门 RPC · pause', () => {
  it('首次 pause 返回暂停态与起始时刻', () => {
    const result = handlePauseRpcAction('pause');
    expect(result.ok).toBe(true);
    expect(result.paused).toBe(true);
    expect(typeof result.pausedAt).toBe('number');
    expect(result.error).toBeUndefined();
  });

  it('重复 pause 幂等（返回当前态并标记 already-paused）', () => {
    handlePauseRpcAction('pause');
    const result = handlePauseRpcAction('pause');
    expect(result.ok).toBe(true);
    expect(result.paused).toBe(true);
    expect(result.error).toBe('already-paused');
  });
});

describe('暂停门 RPC · resume', () => {
  it('resume 返回本次暂停时长', async () => {
    handlePauseRpcAction('pause');
    await new Promise((resolve) => setTimeout(resolve, 6));
    const result = handlePauseRpcAction('resume');
    expect(result.ok).toBe(true);
    expect(result.paused).toBe(false);
    expect(result.durationMs).toBeGreaterThanOrEqual(4);
  });

  it('未暂停时 resume 判定失败', () => {
    const result = handlePauseRpcAction('resume');
    expect(result.ok).toBe(false);
    expect(result.error).toBe('not-paused');
  });
});

describe('暂停门 RPC · pauseStatus', () => {
  it('未暂停时返回驻留数 0', () => {
    const result = handlePauseRpcAction('pauseStatus');
    expect(result.ok).toBe(true);
    expect(result.paused).toBe(false);
    expect(result.activeHolds).toBe(0);
    expect(result.holds).toEqual([]);
  });

  it('暂停中返回驻留明细', async () => {
    agentPauseGate.pause();
    const pending = agentPauseGate.waitUntilResumed({ boundary: 'model-call', threadId: 't-1' });
    await new Promise((resolve) => setTimeout(resolve, 5));
    const result = handlePauseRpcAction('pauseStatus');
    expect(result.paused).toBe(true);
    expect(result.activeHolds).toBe(1);
    expect(result.holds?.[0]?.threadId).toBe('t-1');
    agentPauseGate.resume();
    await pending;
  });
});

describe('暂停持有者与释放', () => {
  it('持有者不一致时拒绝恢复，销毁持有者窗口可强制释放', () => {
    handlePauseRpcAction('pause', { holder: 'win-1' });
    const denied = handlePauseRpcAction('resume', { holder: 'win-2' });
    expect(denied.ok).toBe(false);
    expect(denied.error).toBe('holder-mismatch');
    expect(releasePauseForHolder('win-2')).toBe(false);
    expect(releasePauseForHolder('win-1')).toBe(true);
    expect(agentPauseGate.paused).toBe(false);
  });

  it('重复暂停且持有者不同时返回 held-by-other', () => {
    handlePauseRpcAction('pause', { holder: 'win-1' });
    const result = handlePauseRpcAction('pause', { holder: 'win-2' });
    expect(result.ok).toBe(false);
    expect(result.error).toBe('held-by-other');
    expect(result.paused).toBe(true);
  });

  it('状态包含持有者与超时标记', () => {
    handlePauseRpcAction('pause', { holder: 'win-1' });
    const status = handlePauseRpcAction('pauseStatus');
    expect(status.holder).toBe('win-1');
    expect(status.overdue).toBe(false);
    expect(typeof status.pausedForMs).toBe('number');
  });
});
