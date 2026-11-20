/**
 * @jest-environment node
 */
// info 用量去重账本单测：首次声明、重复声明、容量淘汰、释放与清空
import { createUsageLedger, DEFAULT_USAGE_LEDGER_MAX_KEYS } from '../usageLedgerCore';

describe('createUsageLedger 用量去重账本', () => {
  it('同一键首次声明成功，重复声明被拒绝', () => {
    const ledger = createUsageLedger();
    expect(ledger.claim('subagent:ta-1#round-1')).toBe(true);
    expect(ledger.claim('subagent:ta-1#round-1')).toBe(false);
    expect(ledger.has('subagent:ta-1#round-1')).toBe(true);
    expect(ledger.size()).toBe(1);
  });

  it('不同键独立声明（父子会话各自成账）', () => {
    const ledger = createUsageLedger();
    expect(ledger.claim('parent:turn-1')).toBe(true);
    expect(ledger.claim('child:turn-1')).toBe(true);
    expect(ledger.size()).toBe(2);
  });

  it('空键视为无需去重，恒放行且不占容量', () => {
    const ledger = createUsageLedger();
    expect(ledger.claim('')).toBe(true);
    expect(ledger.claim('   ')).toBe(true);
    expect(ledger.size()).toBe(0);
  });

  it('超容量按插入顺序淘汰最旧键，最新键仍可去重', () => {
    const ledger = createUsageLedger({ maxKeys: 2 });
    expect(ledger.claim('a')).toBe(true);
    expect(ledger.claim('b')).toBe(true);
    expect(ledger.claim('c')).toBe(true);
    expect(ledger.size()).toBe(2);
    // info 最旧键被淘汰后可再次声明（容量换稳定，非严格永久去重）
    expect(ledger.claim('a')).toBe(true);
    // info 最近键仍在账内
    expect(ledger.claim('c')).toBe(false);
  });

  it('释放后可重试，清空后全部键失效', () => {
    const ledger = createUsageLedger();
    expect(ledger.claim('k')).toBe(true);
    ledger.release('k');
    expect(ledger.claim('k')).toBe(true);
    ledger.clear();
    expect(ledger.size()).toBe(0);
    expect(ledger.claim('k')).toBe(true);
  });

  it('非法容量回退缺省上限', () => {
    for (const maxKeys of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      const ledger = createUsageLedger({ maxKeys });
      for (let index = 0; index <= DEFAULT_USAGE_LEDGER_MAX_KEYS; index += 1) {
        ledger.claim(`k-${index}`);
      }
      expect(ledger.size()).toBe(DEFAULT_USAGE_LEDGER_MAX_KEYS);
    }
  });
});
