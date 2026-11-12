/**
 * 轮次代次核心测试：正常结算、旧代次迟到结算丢弃、新轮不被旧结算打断、无字段兼容。
 */
import {
  beginRun,
  createInitialRunEpochState,
  isCurrentRunEpoch,
  isRunEpochActive,
  normalizeRunEpoch,
  settleRun,
  type RunEpochState,
} from '../runEpochCore';

describe('runEpochCore', () => {
  it('正常结算：当前代次结束时转为非运行态', () => {
    const started = beginRun(createInitialRunEpochState(), 1000);
    expect(started).toEqual({ epoch: 1, running: true, startedAt: 1000 });
    expect(isRunEpochActive(started, 1)).toBe(true);

    const settled = settleRun(started, 1);
    expect(settled).toEqual({ epoch: 1, running: false, startedAt: 0 });
    expect(isRunEpochActive(settled, 1)).toBe(false);
  });

  it('旧代次迟到结算被丢弃：新代次仍保持运行中', () => {
    const first = beginRun(createInitialRunEpochState(), 1000);
    const second = beginRun(first, 2000);
    expect(second.epoch).toBe(2);

    const lateSettled = settleRun(second, 1);
    expect(lateSettled).toBe(second);
    expect(lateSettled.running).toBe(true);
    expect(isCurrentRunEpoch(lateSettled, 2)).toBe(true);
  });

  it('新轮运行中不被旧结算打断', () => {
    const first = beginRun(createInitialRunEpochState(), 1000);
    const restored = beginRun(first, 2000);
    expect(isRunEpochActive(restored, 1)).toBe(false);
    expect(isRunEpochActive(restored, 2)).toBe(true);
    expect(settleRun(restored, 1).running).toBe(true);
  });

  it('代次单调递增：结算后再次启动继续递增', () => {
    const first = beginRun(createInitialRunEpochState(), 1000);
    const settled = settleRun(first, 1);
    const second = beginRun(settled, 2000);
    expect(second).toEqual({ epoch: 2, running: true, startedAt: 2000 });
  });

  it('无字段兼容：旧数据缺失或非法代次按 0 处理', () => {
    expect(normalizeRunEpoch(undefined)).toBe(0);
    expect(normalizeRunEpoch(null)).toBe(0);
    expect(normalizeRunEpoch('3')).toBe(0);
    expect(normalizeRunEpoch(-1)).toBe(0);
    expect(normalizeRunEpoch(1.5)).toBe(0);
    expect(normalizeRunEpoch(0)).toBe(0);
    expect(normalizeRunEpoch(4)).toBe(4);
  });

  it('旧会话代次 0 可直接结算', () => {
    const legacy: RunEpochState = { epoch: normalizeRunEpoch(undefined), running: true, startedAt: 1 };
    expect(isCurrentRunEpoch(legacy, 0)).toBe(true);
    const settled = settleRun(legacy, 0);
    expect(settled.running).toBe(false);
  });
});
