/**
 * 结构模式匹配测试
 *
 * 覆盖单节点元变量、同名元变量一致性、多节点元变量与类型不匹配。
 */
import { matchTtsrAst } from '../ttsrAstMatcher';

// 构造匹配输入
function match(snapshot: string, patterns: readonly string[], filePath = 'sample.ts'): Promise<boolean> {
  return matchTtsrAst({ snapshot, patterns, filePath });
}

describe('matchTtsrAst 结构匹配', () => {
  it('单节点元变量匹配调用参数', async () => {
    await expect(match('foo(bar);', ['foo($A)'])).resolves.toBe(true);
    await expect(match('foo(bar, baz);', ['foo($A, $B)'])).resolves.toBe(true);
  });

  it('同名元变量要求代码一致', async () => {
    await expect(match('if (x == x) { run(); }', ['$A == $A'])).resolves.toBe(true);
    await expect(match('if (x == y) { run(); }', ['$A == $A'])).resolves.toBe(false);
  });

  it('多节点元变量可吞零到多个节点', async () => {
    await expect(match('foo();', ['foo($$$ARGS)'])).resolves.toBe(true);
    await expect(match('foo(a, b, c);', ['foo($$$ARGS)'])).resolves.toBe(true);
  });

  it('结构不一致时不命中', async () => {
    await expect(match('bar(1);', ['foo($A)'])).resolves.toBe(false);
    await expect(match('const value = 1;', ['foo($A)'])).resolves.toBe(false);
  });

  it('无法解析的快照或模式安全返回未命中', async () => {
    await expect(match('const = ;', ['foo($A)'])).resolves.toBe(false);
    await expect(match('foo(1);', ['foo('])).resolves.toBe(false);
  });
});
