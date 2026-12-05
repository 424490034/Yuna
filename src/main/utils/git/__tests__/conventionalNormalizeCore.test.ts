/**
 * conventionalNormalizeCore 测试 — Unicode 折叠、摘要/正文归一化与 details 预算
 */
import {
  capCommitDetails,
  estimateCommitTokens,
  foldCommitUnicode,
  normalizeCommitBody,
  normalizeCommitSummary,
  normalizeParsedCommit,
} from '../conventionalNormalizeCore';

describe('foldCommitUnicode', () => {
  it.each([
    ['全角括号与字母折叠为半角', '（ＡＢＣ）', '(ABC)'],
    ['全角空格折叠为普通空格', 'a\u3000b', 'a b'],
    ['箭头折叠为 ASCII', '入口→出口', '入口->出口'],
    ['双向箭头折叠', 'A⇒B', 'A=>B'],
    ['分数折叠为斜杠文本', '完成 ½ 与 ⅓', '完成 1/2 与 1/3'],
    ['空白折叠并去除首尾', '  a\t\tb  ', 'a b'],
    ['零宽字符剔除', 'a\u200bb', 'ab'],
  ])('%s', (_name, input, expected) => {
    expect(foldCommitUnicode(input)).toBe(expected);
  });
});

describe('normalizeCommitSummary', () => {
  it.each([
    ['中文句号去尾', '补齐校验规则。', '补齐校验规则'],
    ['重复中文句号去尾', '补齐校验规则。。', '补齐校验规则'],
    ['英文句点去尾', 'add validation.', 'add validation'],
    ['中英混排空格折叠', '新增  提交  校验', '新增 提交 校验'],
    ['全角标点去尾', '补齐校验；', '补齐校验'],
  ])('%s', (_name, input, expected) => {
    expect(normalizeCommitSummary(input)).toBe(expected);
  });
});

describe('normalizeCommitBody', () => {
  it('空正文不产生空行', () => {
    expect(normalizeCommitBody('')).toBe('');
    expect(normalizeCommitBody('   \n  ')).toBe('');
  });

  it('去项目符号并补中文句号', () => {
    expect(normalizeCommitBody('- 补齐校验\n- 收敛归一化')).toBe('补齐校验 收敛归一化。');
  });

  it('英文首字母大写并补英文句点', () => {
    expect(normalizeCommitBody('add validation core')).toBe('Add validation core.');
  });

  it('已有句末标点不重复追加', () => {
    expect(normalizeCommitBody('补齐校验。')).toBe('补齐校验。');
    expect(normalizeCommitBody('add validation.')).toBe('Add validation.');
  });
});

describe('estimateCommitTokens', () => {
  it('CJK 每字一个 token', () => {
    expect(estimateCommitTokens('提交信息')).toBe(4);
  });

  it('韩文按字符计量且不为零', () => {
    expect(estimateCommitTokens('커밋 메시지')).toBeGreaterThan(0);
  });

  it('越南语按字符折算且不为零', () => {
    expect(estimateCommitTokens('Thông tin cam kết')).toBeGreaterThan(0);
  });
});

describe('capCommitDetails', () => {
  it('超预算时优先保留 breaking 与性能明细', () => {
    const result = capCommitDetails(
      ['普通明细一', 'BREAKING: x', '普通明细二', 'perf: y'],
      { maxTokens: 7 },
    );
    expect(result.kept).toContain('BREAKING: x');
    expect(result.kept).toContain('perf: y');
    expect(result.kept).not.toContain('普通明细一');
    expect(result.dropped).toContain('普通明细一');
    expect(result.usedTokens).toBeLessThanOrEqual(7);
  });

  it('预算充足时保持原始顺序且不裁剪', () => {
    const result = capCommitDetails(['一', '二', '三'], { maxTokens: 100 });
    expect(result.kept).toEqual(['一', '二', '三']);
    expect(result.dropped).toEqual([]);
  });

  it('过滤空明细并汇报已用预算', () => {
    const result = capCommitDetails(['', '  ', '有效明细'], { maxTokens: 100 });
    expect(result.kept).toEqual(['有效明细']);
    expect(result.usedTokens).toBe(4);
  });
});

describe('normalizeParsedCommit', () => {
  it('保持结构并归一化 scope 与摘要', () => {
    expect(
      normalizeParsedCommit({
        type: 'feat',
        scope: 'ｗｅｂ',
        description: '新增  搜索。。',
      }),
    ).toEqual({ type: 'feat', scope: 'web', description: '新增 搜索' });
  });

  it('无 scope 时保持省略并清理摘要', () => {
    expect(
      normalizeParsedCommit({ type: 'fix', description: '修复登录崩溃.' }),
    ).toEqual({ type: 'fix', description: '修复登录崩溃' });
  });
});
