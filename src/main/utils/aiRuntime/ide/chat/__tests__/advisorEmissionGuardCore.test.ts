/**
 * advisorEmissionGuardCore 测试：单轮上限、速率窗口上限、blocker 豁免、丢弃计数。
 */
import type { AdvisorNote } from '../advisorCore';
import {
  ADVISOR_EMISSION_RATE_WINDOW_MS,
  ADVISOR_EMISSION_TURN_MAX,
  admitAdvisorEmission,
  readAdvisorEmissionDropped,
  resetAdvisorEmission,
} from '../advisorEmissionGuardCore';

/** 构造 n 条 nit 旁注 */
const nits = (count: number, tag = 'n'): AdvisorNote[] =>
  Array.from({ length: count }, (_, index) => ({ severity: 'nit' as const, text: `${tag}${index}` }));

/** 构造 n 条 blocker 旁注 */
const blockers = (count: number): AdvisorNote[] =>
  Array.from({ length: count }, (_, index) => ({ severity: 'blocker' as const, text: `b${index}` }));

describe('admitAdvisorEmission', () => {
  beforeEach(() => {
    resetAdvisorEmission('t-em');
  });

  it('单轮非 blocker 超上限丢弃，blocker 不受限', () => {
    const decision = admitAdvisorEmission('t-em', [...nits(6), ...blockers(2)], 1000);
    expect(decision.admitted.filter((note) => note.severity === 'nit')).toHaveLength(ADVISOR_EMISSION_TURN_MAX);
    expect(decision.admitted.filter((note) => note.severity === 'blocker')).toHaveLength(2);
    expect(decision.droppedCount).toBe(6 - ADVISOR_EMISSION_TURN_MAX);
  });

  it('速率窗口内累计超上限丢弃', () => {
    // 第一轮放行 4 条（窗口 4/8）
    admitAdvisorEmission('t-em', nits(4, 'a'), 1000);
    // 第二轮再放行 4 条（窗口 8/8）
    const second = admitAdvisorEmission('t-em', nits(4, 'b'), 2000);
    expect(second.droppedCount).toBe(0);
    // 第三轮窗口已满：全部丢弃
    const third = admitAdvisorEmission('t-em', nits(2, 'c'), 3000);
    expect(third.admitted).toHaveLength(0);
    expect(third.droppedCount).toBe(2);
    expect(readAdvisorEmissionDropped('t-em')).toBe(2);
  });

  it('窗口过期后恢复放行', () => {
    // 分两轮填满速率窗口（单轮上限 4）
    admitAdvisorEmission('t-em', nits(ADVISOR_EMISSION_TURN_MAX, 'a'), 1000);
    admitAdvisorEmission('t-em', nits(ADVISOR_EMISSION_TURN_MAX, 'a2'), 2000);
    const expired = admitAdvisorEmission('t-em', nits(1, 'b'), 1000 + ADVISOR_EMISSION_RATE_WINDOW_MS);
    expect(expired.admitted).toHaveLength(1);
    expect(expired.droppedCount).toBe(0);
  });

  it('窗口边界：恰好过期时间点放行', () => {
    // 分两轮填满速率窗口（单轮上限 4）
    admitAdvisorEmission('t-em', nits(ADVISOR_EMISSION_TURN_MAX, 'a'), 1000);
    admitAdvisorEmission('t-em', nits(ADVISOR_EMISSION_TURN_MAX, 'a2'), 2000);
    const stillFull = admitAdvisorEmission('t-em', nits(1, 'b'), 1000 + ADVISOR_EMISSION_RATE_WINDOW_MS - 1);
    expect(stillFull.admitted).toHaveLength(0);
  });

  it('窗口内 blocker 恒定放行（不占速率配额）', () => {
    // 分两轮填满速率窗口（单轮上限 4）
    admitAdvisorEmission('t-em', nits(ADVISOR_EMISSION_TURN_MAX, 'a'), 1000);
    admitAdvisorEmission('t-em', nits(ADVISOR_EMISSION_TURN_MAX, 'a2'), 2000);
    const decision = admitAdvisorEmission('t-em', blockers(3), 3000);
    expect(decision.admitted).toHaveLength(3);
    expect(decision.droppedCount).toBe(0);
  });

  it('单轮上限与速率上限同时生效（先单轮闸后速率闸）', () => {
    const decision = admitAdvisorEmission('t-em', [...nits(ADVISOR_EMISSION_TURN_MAX + 1), ...blockers(1)], 1000);
    expect(decision.admitted).toHaveLength(ADVISOR_EMISSION_TURN_MAX + 1);
    expect(decision.droppedCount).toBe(1);
  });

  it('丢弃计数累计且 reset 清零', () => {
    admitAdvisorEmission('t-em', nits(6), 1000);
    expect(readAdvisorEmissionDropped('t-em')).toBe(2);
    admitAdvisorEmission('t-em', nits(6), 1100);
    expect(readAdvisorEmissionDropped('t-em')).toBe(4);
    resetAdvisorEmission('t-em');
    expect(readAdvisorEmissionDropped('t-em')).toBe(0);
  });

  it('线程间状态隔离', () => {
    admitAdvisorEmission('t-em-a', nits(4), 1000);
    const other = admitAdvisorEmission('t-em-b', nits(4), 1000);
    expect(other.droppedCount).toBe(0);
    expect(other.admitted).toHaveLength(4);
  });
});
