/**
 * 流规则 · 线性正则主路径
 *
 * 确认规则编译/扫描走线性引擎：恶意嵌套量词不会卡死；环视语法回退原生匹配，
 * 其余无法线性化的语法被显式拒绝。
 */
import { cloneRuleRegexes, compileTtsrRule } from '../ttsrRuleCompile';
import { decodeToolEscapes } from '../ttsrRuleScanner';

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

  it('环视语法回退原生匹配，不再整条拒绝', () => {
    const { compiled, issues } = compileTtsrRule({ name: 'look', pattern: 'foo(?=bar)' });
    expect(issues).toEqual([]);
    expect(compiled).toBeDefined();
    const [regex] = cloneRuleRegexes(compiled!);
    expect(regex?.test('foobar')).toBe(true);
    expect(regex?.test('bazfoo')).toBe(false);
  });

  it('工具流 JSON 转义解码后可还原引号与换行', () => {
    const quoted = JSON.stringify({ content: 'new Set(["a"])' });
    expect(decodeToolEscapes(quoted)).toContain('new Set(["a"])');
    const multiline = JSON.stringify({ content: 'line1\nline2' });
    expect(decodeToolEscapes(multiline)).toContain('line1\nline2');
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
