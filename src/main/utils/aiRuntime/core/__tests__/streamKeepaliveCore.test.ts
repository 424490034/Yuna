/**
 * @jest-environment node
 */
// info streamKeepaliveCore 单元测试：保活帧识别与续期预算边界
import {
  KEEPALIVE_MAX_IDLE_MULTIPLIER,
  createKeepaliveBudget,
  isKeepalivePart,
} from '../streamKeepaliveCore';

describe('isKeepalivePart（保活帧识别）', () => {
  it('raw part 携带 SSE 注释帧标记 → 保活帧', () => {
    expect(isKeepalivePart({ type: 'raw', rawValue: { sseKeepalive: true } })).toBe(true);
  });

  it('raw part 载荷为 ping 事件 → 保活帧', () => {
    expect(isKeepalivePart({ type: 'raw', rawValue: { type: 'ping' } })).toBe(true);
  });

  it('raw part 载荷为普通 provider chunk → 非保活帧', () => {
    expect(isKeepalivePart({ type: 'raw', rawValue: { id: 'c1', choices: [] } })).toBe(false);
  });

  it('非 raw part → 非保活帧', () => {
    expect(isKeepalivePart({ type: 'text-delta', delta: 'x' })).toBe(false);
    expect(isKeepalivePart({ type: 'raw' })).toBe(false);
    expect(isKeepalivePart(undefined)).toBe(false);
  });
});

describe('createKeepaliveBudget（续期预算）', () => {
  it('看门狗关闭（idle ≤ 0）→ 恒允许续期', () => {
    const budget = createKeepaliveBudget(0);
    expect(budget.allowsRenewal()).toBe(true);
  });

  it('真实产出前不允许续期（首事件不被心跳消耗）', () => {
    const budget = createKeepaliveBudget(100);
    expect(budget.allowsRenewal()).toBe(false);
  });

  it('真实产出后预算内允许续期，超预算（idle × 倍数）后拒绝', async () => {
    const budget = createKeepaliveBudget(40);
    budget.noteRealProgress();
    expect(budget.allowsRenewal()).toBe(true);
    // info 越过预算窗（40 × 3 = 120ms）后续期拒绝，停滞兜底恢复生效
    await new Promise((resolve) => setTimeout(resolve, KEEPALIVE_MAX_IDLE_MULTIPLIER * 40 + 20));
    expect(budget.allowsRenewal()).toBe(false);
  });

  it('新真实产出刷新预算基准', async () => {
    const budget = createKeepaliveBudget(40);
    budget.noteRealProgress();
    // info 越过预算窗（120ms）后续期拒绝
    await new Promise((resolve) => setTimeout(resolve, 140));
    expect(budget.allowsRenewal()).toBe(false);
    budget.noteRealProgress();
    expect(budget.allowsRenewal()).toBe(true);
  });
});
