/**
 * 压缩节省日志核心测试（WS-AC AC2）
 */
import {
  applyCompactionSavings,
  buildCompactionSavingsRecord,
  summarizeCompactionSavings,
} from '../compactionSavingsCore';

describe('buildCompactionSavingsRecord', () => {
  it('账目一致：tokensBefore - tokensAfter = savedTokens', () => {
    const record = buildCompactionSavingsRecord({
      level: 'summary',
      trigger: 'manual',
      tokensBefore: 1000,
      tokensAfter: 400,
      charsBefore: 4000,
      charsAfter: 1600,
      at: 111,
    });
    expect(record.savedTokens).toBe(600);
    expect(record.savedChars).toBe(2400);
    expect(record.tokensBefore - record.tokensAfter).toBe(record.savedTokens);
    expect(record.charsBefore - record.charsAfter).toBe(record.savedChars);
  });

  it('后值反超时节省钳为 0（不记负账）', () => {
    const record = buildCompactionSavingsRecord({
      level: 'fallback',
      trigger: 'overflow',
      tokensBefore: 100,
      tokensAfter: 150,
      at: 111,
    });
    expect(record.savedTokens).toBe(0);
    expect(record.savedChars).toBe(0);
    expect(record.charsBefore).toBe(0);
    expect(record.charsAfter).toBe(0);
  });

  it('记录携带触发原因与时间戳', () => {
    const record = buildCompactionSavingsRecord({
      level: 'summary',
      trigger: 'auto-post-turn',
      tokensBefore: 100,
      tokensAfter: 50,
      at: 222,
    });
    expect(record.level).toBe('summary');
    expect(record.trigger).toBe('auto-post-turn');
    expect(record.at).toBe(222);
  });
});

describe('applyCompactionSavings', () => {
  it('追加新账目：累计值 = 旧累计 + 新节省', () => {
    const first = applyCompactionSavings(undefined, {
      level: 'summary',
      trigger: 'manual',
      tokensBefore: 1000,
      tokensAfter: 400,
      charsBefore: 4000,
      charsAfter: 1600,
      at: 111,
    });
    expect(first.records).toHaveLength(1);
    expect(first.totalSavedTokens).toBe(600);
    expect(first.totalSavedChars).toBe(2400);

    const second = applyCompactionSavings(first, {
      level: 'fallback',
      trigger: 'overflow',
      tokensBefore: 500,
      tokensAfter: 100,
      charsBefore: 2000,
      charsAfter: 400,
      at: 222,
    });
    expect(second.records).toHaveLength(2);
    // info 多轮压缩账目累计正确
    expect(second.totalSavedTokens).toBe(600 + 400);
    expect(second.totalSavedChars).toBe(2400 + 1600);
  });

  it('空输入不产生账目', () => {
    const empty = applyCompactionSavings(undefined, {
      level: 'summary',
      trigger: 'manual',
      tokensBefore: 0,
      tokensAfter: 0,
      at: 111,
    });
    expect(empty.records).toHaveLength(1);
    expect(empty.totalSavedTokens).toBe(0);
    const none = applyCompactionSavings(empty, {
      level: 'summary',
      trigger: 'manual',
      tokensBefore: 0,
      tokensAfter: 0,
      at: 222,
    });
    expect(none.records).toHaveLength(2);
    expect(none.totalSavedTokens).toBe(0);
  });

  it('逐条核对：每条记录账目自洽且累计等于逐条求和', () => {
    let journal = applyCompactionSavings(undefined, {
      level: 'summary',
      trigger: 'threshold',
      tokensBefore: 900,
      tokensAfter: 300,
      charsBefore: 3600,
      charsAfter: 1200,
      at: 1,
    });
    journal = applyCompactionSavings(journal, {
      level: 'summary',
      trigger: 'threshold',
      tokensBefore: 800,
      tokensAfter: 200,
      charsBefore: 3200,
      charsAfter: 800,
      at: 2,
    });
    journal = applyCompactionSavings(journal, {
      level: 'fallback',
      trigger: 'idle',
      tokensBefore: 700,
      tokensAfter: 500,
      charsBefore: 2800,
      charsAfter: 2000,
      at: 3,
    });
    const perRecordSum = journal.records.reduce(
      (sum, record) => ({
        tokens: sum.tokens + record.savedTokens,
        chars: sum.chars + record.savedChars,
      }),
      { tokens: 0, chars: 0 },
    );
    for (const record of journal.records) {
      expect(record.tokensBefore - record.tokensAfter).toBe(record.savedTokens);
      expect(record.charsBefore - record.charsAfter).toBe(record.savedChars);
    }
    expect(journal.totalSavedTokens).toBe(perRecordSum.tokens);
    expect(journal.totalSavedChars).toBe(perRecordSum.chars);
    expect(journal.totalSavedTokens).toBe(600 + 600 + 200);
    expect(journal.totalSavedChars).toBe(2400 + 2400 + 800);
  });
});

describe('summarizeCompactionSavings', () => {
  it('汇总输出总节省与压缩次数', () => {
    const journal = applyCompactionSavings(undefined, {
      level: 'summary',
      trigger: 'manual',
      tokensBefore: 1000,
      tokensAfter: 400,
      charsBefore: 4000,
      charsAfter: 1600,
      at: 111,
    });
    const summary = summarizeCompactionSavings(journal);
    expect(summary.compactions).toBe(1);
    expect(summary.totalSavedTokens).toBe(600);
    expect(summary.totalSavedChars).toBe(2400);
    expect(summary.text).toContain('600');
    expect(summary.text).toContain('2400');
  });

  it('空账目输出零值汇总', () => {
    const empty = applyCompactionSavings(undefined, {
      level: 'summary',
      trigger: 'manual',
      tokensBefore: 0,
      tokensAfter: 0,
      at: 1,
    });
    const summary = summarizeCompactionSavings(empty);
    expect(summary.compactions).toBe(1);
    expect(summary.totalSavedTokens).toBe(0);
    expect(summary.totalSavedChars).toBe(0);
  });
});
