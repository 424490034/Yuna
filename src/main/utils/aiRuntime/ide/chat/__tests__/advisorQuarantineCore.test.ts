/**
 * advisorQuarantineCore 测试：连续失败达阈值按 basis 隔离、冷却后恢复、
 * 成功重置计数、quota 类立即隔离、重复隔离加倍冷却并加闩、basis 独立。
 */
import {
  ADVISOR_QUARANTINE_COOLDOWN_MS,
  ADVISOR_QUARANTINE_FAILURE_THRESHOLD,
  ADVISOR_QUARANTINE_LATCHED_COOLDOWN_MS,
  ADVISOR_QUARANTINE_LATCH_LIMIT,
  clearAdvisorQuarantine,
  isAdvisorQuarantined,
  recordAdvisorFailure,
  recordAdvisorSuccess,
} from '../advisorQuarantineCore';

/** 构造 error 类失败登记参数 */
const errorFailure = (nowMs: number) => ({ kind: 'error' as const, nowMs });

describe('recordAdvisorFailure（error 类）', () => {
  beforeEach(() => {
    clearAdvisorQuarantine('q-1');
  });

  it('未达阈值不隔离', () => {
    for (let i = 0; i < ADVISOR_QUARANTINE_FAILURE_THRESHOLD - 1; i += 1) {
      const verdict = recordAdvisorFailure('q-1', errorFailure(1000));
      expect(verdict.quarantined).toBe(false);
      expect(verdict.justQuarantined).toBe(false);
    }
    expect(isAdvisorQuarantined('q-1', 1000)).toBe(false);
  });

  it('连续失败达阈值进入隔离', () => {
    let verdict = recordAdvisorFailure('q-1', errorFailure(1000));
    for (let i = 1; i < ADVISOR_QUARANTINE_FAILURE_THRESHOLD; i += 1) {
      verdict = recordAdvisorFailure('q-1', errorFailure(1000 + i));
    }
    expect(verdict.justQuarantined).toBe(true);
    expect(verdict.untilMs).toBe(1002 + ADVISOR_QUARANTINE_COOLDOWN_MS);
    expect(isAdvisorQuarantined('q-1', 2000)).toBe(true);
  });

  it('冷却期满自动恢复', () => {
    for (let i = 0; i < ADVISOR_QUARANTINE_FAILURE_THRESHOLD; i += 1) {
      recordAdvisorFailure('q-1', errorFailure(1000 + i));
    }
    // 隔离截止 = 末次失败 1002 + 基础冷却
    const untilMs = 1002 + ADVISOR_QUARANTINE_COOLDOWN_MS;
    expect(isAdvisorQuarantined('q-1', untilMs - 1)).toBe(true);
    expect(isAdvisorQuarantined('q-1', untilMs)).toBe(false);
  });

  it('恢复后需重新累计阈值', () => {
    for (let i = 0; i < ADVISOR_QUARANTINE_FAILURE_THRESHOLD; i += 1) {
      recordAdvisorFailure('q-1', errorFailure(1000 + i));
    }
    const recoveredAt = 1002 + ADVISOR_QUARANTINE_COOLDOWN_MS;
    isAdvisorQuarantined('q-1', recoveredAt);
    for (let i = 0; i < ADVISOR_QUARANTINE_FAILURE_THRESHOLD - 1; i += 1) {
      recordAdvisorFailure('q-1', errorFailure(recoveredAt + i));
    }
    expect(isAdvisorQuarantined('q-1', recoveredAt + 100)).toBe(false);
  });

  it('成功重置连续失败计数', () => {
    for (let i = 0; i < ADVISOR_QUARANTINE_FAILURE_THRESHOLD - 1; i += 1) {
      recordAdvisorFailure('q-1', errorFailure(1000 + i));
    }
    recordAdvisorSuccess('q-1');
    for (let i = 0; i < ADVISOR_QUARANTINE_FAILURE_THRESHOLD - 1; i += 1) {
      recordAdvisorFailure('q-1', errorFailure(2000 + i));
    }
    expect(isAdvisorQuarantined('q-1', 3000)).toBe(false);
  });

  it('隔离期内继续失败维持隔离（不加次数）', () => {
    for (let i = 0; i < ADVISOR_QUARANTINE_FAILURE_THRESHOLD; i += 1) {
      recordAdvisorFailure('q-1', errorFailure(1000 + i));
    }
    const verdict = recordAdvisorFailure('q-1', errorFailure(1100));
    expect(verdict.justQuarantined).toBe(false);
    expect(verdict.quarantined).toBe(true);
  });

  it('clear 强制解除隔离', () => {
    for (let i = 0; i < ADVISOR_QUARANTINE_FAILURE_THRESHOLD; i += 1) {
      recordAdvisorFailure('q-1', errorFailure(1000 + i));
    }
    expect(isAdvisorQuarantined('q-1', 1100)).toBe(true);
    clearAdvisorQuarantine('q-1');
    expect(isAdvisorQuarantined('q-1', 1100)).toBe(false);
  });

  it('basis 之间相互独立', () => {
    for (let i = 0; i < ADVISOR_QUARANTINE_FAILURE_THRESHOLD; i += 1) {
      recordAdvisorFailure('q-1', errorFailure(1000 + i));
    }
    expect(isAdvisorQuarantined('q-1', 1100)).toBe(true);
    expect(isAdvisorQuarantined('q-other', 1100)).toBe(false);
  });
});

describe('recordAdvisorFailure（quota 类）', () => {
  beforeEach(() => {
    clearAdvisorQuarantine('q-quota');
  });

  it('长配额窗口立即隔离并采用给定冷却', () => {
    const verdict = recordAdvisorFailure('q-quota', { kind: 'quota', nowMs: 1000, cooldownMs: 600_000 });
    expect(verdict.justQuarantined).toBe(true);
    expect(verdict.untilMs).toBe(601_000);
    expect(isAdvisorQuarantined('q-quota', 2000)).toBe(true);
  });

  it('未给定冷却时用基础冷却', () => {
    const verdict = recordAdvisorFailure('q-quota', { kind: 'quota', nowMs: 1000 });
    expect(verdict.untilMs).toBe(1000 + ADVISOR_QUARANTINE_COOLDOWN_MS);
  });
});

describe('重复隔离加闩', () => {
  beforeEach(() => {
    clearAdvisorQuarantine('q-latch');
  });

  it('反复隔离逐次加倍冷却，达加闩次数后用长冷却', () => {
    // 第一次隔离（冷却 = 基础值；末次失败 1002 → 截止 1002 + 基础值）
    for (let i = 0; i < ADVISOR_QUARANTINE_FAILURE_THRESHOLD; i += 1) {
      recordAdvisorFailure('q-latch', errorFailure(1000 + i));
    }
    expect(isAdvisorQuarantined('q-latch', 1100)).toBe(true);
    // 冷却期满恢复
    const firstRecoverAt = 1002 + ADVISOR_QUARANTINE_COOLDOWN_MS;
    expect(isAdvisorQuarantined('q-latch', firstRecoverAt)).toBe(false);
    // 第二次隔离（冷却 = 基础值 × 2；末次失败 firstRecoverAt + 2）
    for (let i = 0; i < ADVISOR_QUARANTINE_FAILURE_THRESHOLD; i += 1) {
      recordAdvisorFailure('q-latch', errorFailure(firstRecoverAt + i));
    }
    const secondRecoverAt = firstRecoverAt + 2 + ADVISOR_QUARANTINE_COOLDOWN_MS * 2;
    expect(isAdvisorQuarantined('q-latch', secondRecoverAt - 1)).toBe(true);
    expect(isAdvisorQuarantined('q-latch', secondRecoverAt)).toBe(false);
    // 第三次隔离：加闩，用长冷却
    for (let i = 0; i < ADVISOR_QUARANTINE_FAILURE_THRESHOLD; i += 1) {
      recordAdvisorFailure('q-latch', errorFailure(secondRecoverAt + i));
    }
    expect(isAdvisorQuarantined('q-latch', secondRecoverAt + 2 + ADVISOR_QUARANTINE_LATCHED_COOLDOWN_MS - 1)).toBe(true);
    expect(isAdvisorQuarantined('q-latch', secondRecoverAt + 2 + ADVISOR_QUARANTINE_LATCHED_COOLDOWN_MS)).toBe(false);
    expect(ADVISOR_QUARANTINE_LATCH_LIMIT).toBe(3);
  });

  it('加闩后 verdict.latched 为真', () => {
    // 第一次隔离
    let verdict = recordAdvisorFailure('q-latch', errorFailure(1000));
    for (let i = 1; i < ADVISOR_QUARANTINE_FAILURE_THRESHOLD; i += 1) {
      verdict = recordAdvisorFailure('q-latch', errorFailure(1000 + i));
    }
    expect(verdict.latched).toBe(false);
    // 冷却期满恢复
    const firstRecoverAt = 1002 + ADVISOR_QUARANTINE_COOLDOWN_MS;
    isAdvisorQuarantined('q-latch', firstRecoverAt);
    // 第二次隔离
    for (let i = 0; i < ADVISOR_QUARANTINE_FAILURE_THRESHOLD; i += 1) {
      verdict = recordAdvisorFailure('q-latch', errorFailure(firstRecoverAt + i));
    }
    expect(verdict.latched).toBe(false);
    // 冷却期满恢复
    const secondRecoverAt = firstRecoverAt + 2 + ADVISOR_QUARANTINE_COOLDOWN_MS * 2;
    isAdvisorQuarantined('q-latch', secondRecoverAt);
    // 第三次隔离：加闩
    for (let i = 0; i < ADVISOR_QUARANTINE_FAILURE_THRESHOLD; i += 1) {
      verdict = recordAdvisorFailure('q-latch', errorFailure(secondRecoverAt + i));
    }
    expect(verdict.latched).toBe(true);
  });
});
