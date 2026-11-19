/**
 * 压缩节省账目测试 — 压缩前后与释放量统一口径（压缩卡/逐轮指标共用）
 */
import { buildCompactionSavingsLedger } from '../chatContextCore';

describe('buildCompactionSavingsLedger', () => {
  it('释放量为前后差值且占比同行', () => {
    const ledger = buildCompactionSavingsLedger({ tokensBefore: 100_000, tokensAfter: 60_000 });
    expect(ledger).toEqual({
      tokensBefore: 100_000,
      tokensAfter: 60_000,
      freedTokens: 40_000,
      freedRatio: 0.4,
    });
  });

  it('压缩后反而变大时释放量归零', () => {
    const ledger = buildCompactionSavingsLedger({ tokensBefore: 1_000, tokensAfter: 1_200 });
    expect(ledger.freedTokens).toBe(0);
    expect(ledger.freedRatio).toBe(0);
  });

  it('前后值向下取整并夹取非负', () => {
    const ledger = buildCompactionSavingsLedger({ tokensBefore: 100.9, tokensAfter: -5 });
    expect(ledger.tokensBefore).toBe(100);
    expect(ledger.tokensAfter).toBe(0);
    expect(ledger.freedTokens).toBe(100);
  });

  it('压缩前为零时不产生除零占比', () => {
    expect(buildCompactionSavingsLedger({ tokensBefore: 0, tokensAfter: 0 }).freedRatio).toBe(0);
  });

  it('占比保留四位小数（与展示百分比同精度）', () => {
    const ledger = buildCompactionSavingsLedger({ tokensBefore: 3, tokensAfter: 2 });
    expect(ledger.freedRatio).toBe(0.3333);
  });
});
