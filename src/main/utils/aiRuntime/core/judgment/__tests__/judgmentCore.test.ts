/**
 * judgmentCore 测试 — 输入规范化 / 输出 schema 校验 / 拒绝与越界归一化
 */
import {
  JUDGE_TRUNCATION_SUFFIX,
  normalizeJudgeInput,
  resolveJudgeAnswer,
  validateJudgeAnswer,
  type JudgeAnswerSchema,
} from '../judgmentCore';

/** YES/NO 二分类 schema（与意外停判官同口径） */
const YES_NO_SCHEMA: JudgeAnswerSchema = {
  options: ['yes', 'no'],
  aliases: { y: 'yes', true: 'yes', n: 'no', false: 'no' },
  probabilityThreshold: 0.5,
};

describe('normalizeJudgeInput', () => {
  it('短输入 trim 后原样返回', () => {
    expect(normalizeJudgeInput('  hello  ', 100)).toBe('hello');
  });

  it('空白输入归一为空串', () => {
    expect(normalizeJudgeInput('   \n\t ', 100)).toBe('');
  });

  it('超长输入截断并追加省略标记', () => {
    const normalized = normalizeJudgeInput('x'.repeat(300), 100);
    expect(normalized.length).toBe(100 + JUDGE_TRUNCATION_SUFFIX.length);
    expect(normalized.startsWith('x'.repeat(100))).toBe(true);
    expect(normalized.endsWith('超长部分已省略）')).toBe(true);
  });

  it('恰好等于上限不截断', () => {
    expect(normalizeJudgeInput('y'.repeat(50), 50)).toBe('y'.repeat(50));
  });
});

describe('validateJudgeAnswer', () => {
  it('合法枚举命中（大小写不敏感）', () => {
    expect(validateJudgeAnswer('YES', YES_NO_SCHEMA)).toEqual({ kind: 'match', value: 'yes' });
    expect(validateJudgeAnswer('No.', YES_NO_SCHEMA)).toEqual({ kind: 'match', value: 'no' });
  });

  it('等价写法归一为规范枚举', () => {
    expect(validateJudgeAnswer('Y', YES_NO_SCHEMA)).toEqual({ kind: 'match', value: 'yes' });
    expect(validateJudgeAnswer('false', YES_NO_SCHEMA)).toEqual({ kind: 'match', value: 'no' });
  });

  it('概率型回答返回概率值', () => {
    expect(validateJudgeAnswer('0.9', YES_NO_SCHEMA)).toEqual({ kind: 'probability', value: 0.9 });
  });

  it('空白输入归一为非法', () => {
    expect(validateJudgeAnswer('', YES_NO_SCHEMA)).toEqual({ kind: 'invalid' });
    expect(validateJudgeAnswer('   ', YES_NO_SCHEMA)).toEqual({ kind: 'invalid' });
  });

  it('越界枚举（不在合法集合）归一为非法', () => {
    expect(validateJudgeAnswer('maybe', YES_NO_SCHEMA)).toEqual({ kind: 'invalid' });
    expect(validateJudgeAnswer('max', YES_NO_SCHEMA)).toEqual({ kind: 'invalid' });
  });

  it('概率特征按首个匹配数值取值（与既有判官口径一致）', () => {
    expect(validateJudgeAnswer('1.5', YES_NO_SCHEMA)).toEqual({ kind: 'probability', value: 1 });
  });
});

describe('resolveJudgeAnswer', () => {
  it('枚举命中返回规范值', () => {
    expect(resolveJudgeAnswer('YES', YES_NO_SCHEMA)).toBe('yes');
    expect(resolveJudgeAnswer('n', YES_NO_SCHEMA)).toBe('no');
  });

  it('概率按阈值折算（双选项 schema 正例在前）', () => {
    expect(resolveJudgeAnswer('0.9', YES_NO_SCHEMA)).toBe('yes');
    expect(resolveJudgeAnswer('0.2', YES_NO_SCHEMA)).toBe('no');
    expect(resolveJudgeAnswer('0.5', YES_NO_SCHEMA)).toBe('yes');
  });

  it('非法/空白返回 undefined', () => {
    expect(resolveJudgeAnswer('', YES_NO_SCHEMA)).toBeUndefined();
    expect(resolveJudgeAnswer('maybe later', YES_NO_SCHEMA)).toBeUndefined();
  });

  it('单选项 schema 概率无法折算返回 undefined', () => {
    expect(resolveJudgeAnswer('0.9', { options: ['high'] })).toBeUndefined();
  });
});
