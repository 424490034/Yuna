/**
 * judgmentCircuit 测试 — 连续拒绝计数 / 熔断触发 / 半开恢复
 */
import {
  JUDGMENT_CIRCUIT_OPEN_MS,
  JUDGMENT_CIRCUIT_THRESHOLD,
  JudgmentCircuit,
} from '../judgmentCircuit';

/** 构造受控时钟熔断器（advance 推进虚拟时间） */
function createCircuit(options: { threshold?: number; openMs?: number } = {}) {
  let now = 1_000;
  const circuit = new JudgmentCircuit({
    threshold: options.threshold,
    openMs: options.openMs,
    now: () => now,
  });
  return {
    circuit,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

describe('JudgmentCircuit', () => {
  it('默认阈值为正', () => {
    expect(JUDGMENT_CIRCUIT_THRESHOLD).toBeGreaterThan(0);
    expect(JUDGMENT_CIRCUIT_OPEN_MS).toBeGreaterThan(0);
  });

  it('连续拒绝达阈值熔断，未达阈值保持闭合', () => {
    const { circuit } = createCircuit({ threshold: 3 });
    circuit.recordRejection('c1');
    circuit.recordRejection('c1');
    expect(circuit.state('c1')).toBe('closed');
    expect(circuit.isOpen('c1')).toBe(false);
    circuit.recordRejection('c1');
    expect(circuit.state('c1')).toBe('open');
    expect(circuit.isOpen('c1')).toBe(true);
  });

  it('熔断期满进入半开（放行探测请求）', () => {
    const { circuit, advance } = createCircuit({ threshold: 1, openMs: 500 });
    circuit.recordRejection('c1');
    expect(circuit.state('c1')).toBe('open');
    advance(499);
    expect(circuit.state('c1')).toBe('open');
    advance(1);
    expect(circuit.state('c1')).toBe('half-open');
    expect(circuit.isOpen('c1')).toBe(false);
  });

  it('半开探测成功 → 关闭并清零计数', () => {
    const { circuit, advance } = createCircuit({ threshold: 3, openMs: 100 });
    circuit.recordRejection('c1');
    circuit.recordRejection('c1');
    circuit.recordRejection('c1');
    advance(101);
    expect(circuit.state('c1')).toBe('half-open');
    circuit.recordSuccess('c1');
    expect(circuit.state('c1')).toBe('closed');
    circuit.recordRejection('c1');
    expect(circuit.state('c1')).toBe('closed');
  });

  it('半开探测失败 → 重新熔断', () => {
    const { circuit, advance } = createCircuit({ threshold: 1, openMs: 100 });
    circuit.recordRejection('c1');
    advance(101);
    expect(circuit.state('c1')).toBe('half-open');
    circuit.recordRejection('c1');
    expect(circuit.state('c1')).toBe('open');
    expect(circuit.isOpen('c1')).toBe(true);
  });

  it('不同候选计数相互独立', () => {
    const { circuit } = createCircuit({ threshold: 1 });
    circuit.recordRejection('c1');
    expect(circuit.isOpen('c1')).toBe(true);
    expect(circuit.isOpen('c2')).toBe(false);
  });
});
