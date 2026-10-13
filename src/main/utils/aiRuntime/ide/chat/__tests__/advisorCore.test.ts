/**
 * advisorCore 测试：分级旁注解析（宽容前缀/上限/去重）、有界审阅输入、指纹。
 */
import {
  ADVISOR_MAX_NOTES,
  buildAdvisorReviewInput,
  fingerprintAdvisorNote,
  parseAdvisorNotes,
} from '../advisorCore';

describe('parseAdvisorNotes', () => {
  it('解析分级旁注（宽容前缀符号与全半角冒号）', () => {
    const notes = parseAdvisorNotes('nit: 收尾清理\n- concern: 走错路径\nblocker：根因未修');
    expect(notes).toEqual([
      { severity: 'nit', text: '收尾清理' },
      { severity: 'concern', text: '走错路径' },
      { severity: 'blocker', text: '根因未修' },
    ]);
  });

  it('宽容分级前缀：加粗与编号形态', () => {
    expect(parseAdvisorNotes('**nit:** 收尾')).toEqual([{ severity: 'nit', text: '收尾' }]);
    expect(parseAdvisorNotes('1. concern: 走错')).toEqual([{ severity: 'concern', text: '走错' }]);
    expect(parseAdvisorNotes('- **blocker**: 停下')).toEqual([{ severity: 'blocker', text: '停下' }]);
  });

  it('非 blocker 上限 4，blocker 不受限', () => {
    const raw = ['nit: a', 'nit: b', 'nit: c', 'nit: d', 'nit: e', 'concern: f', 'blocker: g', 'blocker: h'].join(
      '\n',
    );
    const notes = parseAdvisorNotes(raw);
    expect(notes.filter((n) => n.severity !== 'blocker')).toHaveLength(ADVISOR_MAX_NOTES);
    expect(notes.filter((n) => n.severity === 'blocker')).toHaveLength(2);
  });

  it('按指纹去重（跨轮 previouslySeen 命中则丢弃）', () => {
    const notes = parseAdvisorNotes('nit: Same Text', new Set([fingerprintAdvisorNote('same   text')]));
    expect(notes).toHaveLength(0);
  });

  it('忽略非匹配行与空正文', () => {
    expect(parseAdvisorNotes('随便说说\nnit:\nconcern: ok')).toEqual([{ severity: 'concern', text: 'ok' }]);
  });

  it('空输入返回空数组', () => {
    expect(parseAdvisorNotes('')).toEqual([]);
  });
});

describe('buildAdvisorReviewInput', () => {
  it('预算内原样返回', () => {
    expect(buildAdvisorReviewInput('hello', 1024)).toBe('hello');
  });

  it('超预算保留头尾并附省略标记，且不超字节上限', () => {
    const big = `${'H'.repeat(5000)}TAIL`;
    const out = buildAdvisorReviewInput(big, 1000);
    expect(out).toContain('…（中段省略）…');
    expect(out.startsWith('H')).toBe(true);
    expect(out.endsWith('TAIL')).toBe(true);
    expect(Buffer.byteLength(out, 'utf8')).toBeLessThanOrEqual(1000);
  });

  it('多字节（中文）按字节上限截断，不超预算且不产生替换字符', () => {
    const cjk = '中'.repeat(20000);
    const out = buildAdvisorReviewInput(cjk, 1000);
    expect(Buffer.byteLength(out, 'utf8')).toBeLessThanOrEqual(1000);
    expect(out).toContain('…（中段省略）…');
    expect(out.includes('\uFFFD')).toBe(false);
  });
});

describe('fingerprintAdvisorNote', () => {
  it('折叠空白并小写', () => {
    expect(fingerprintAdvisorNote('  A  B ')).toBe('a b');
  });
});
