/**
 * 流规则 · 线性正则主路径
 *
 * 确认规则编译/扫描走线性引擎：恶意嵌套量词不会卡死，无法线性化的语法被显式拒绝，
 * 而不是退回原生回溯实现。
 */
import { cloneRuleRegexes, compileTtsrRule } from '../ttsrRuleCompile';

describe('流规则 · 线性正则主路径', () => {
  it('恶意嵌套量词规则可编译且扫描在限定时间内结束', () => {
    const { compiled, issues } = compileTtsrRule({ name: 'evil', pattern: '(a+)+$', action: 'warn' });
    expect(issues).toEqual([]);
    expect(compiled).toBeDefined();
    const [regex] = cloneRuleRegexes(compiled!);
    const started = Date.now();
    expect(regex?.exec(`${'a'.repeat(30_000)}!`)).toBeNull();
    expect(Date.now() - started).toBeLessThan(2_000);
  });

  it('环视等无法线性化的语法被拒绝并记录原因', () => {
    const { compiled, issues } = compileTtsrRule({ name: 'look', pattern: 'foo(?=bar)' });
    expect(compiled).toBeUndefined();
    expect(issues).toHaveLength(1);
    expect(issues[0]?.reason).toMatch(/lookahead/i);
  });

  it('前导内联旗标 (?m) 翻译为原生 m 旗标，不再整条降级', () => {
    const { compiled, issues } = compileTtsrRule({ name: 'multiline', pattern: '(?m)^foo$' });
    expect(issues).toEqual([]);
    expect(compiled?.patterns).toEqual(['^foo$']);
    expect(compiled?.flags).toContain('m');
    const [regex] = cloneRuleRegexes(compiled!);
    expect(regex?.test('a\nfoo')).toBe(true);
  });
});
