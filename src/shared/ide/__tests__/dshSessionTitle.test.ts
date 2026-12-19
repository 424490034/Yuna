/** 会话标题公开契约测试。 */
import { normalizeDshSessionTitle, truncateDshSessionTitle } from '../dshSessionTitle';

describe('normalizeDshSessionTitle', () => {
  it('移除终端控制序列、方向控制并折叠空白', () => {
    const input = '\u001b]0;title\u0007\u001b[31m  hello\u202e   world \u001bZ  ';
    expect(normalizeDshSessionTitle(input)).toBe('hello world');
  });

  it('默认按 80 个 UTF-8 字节截断完整码点', () => {
    const input = 'a'.repeat(79) + 'é';
    expect(normalizeDshSessionTitle(input)).toBe('a'.repeat(79));
    expect(new TextEncoder().encode(normalizeDshSessionTitle('汉'.repeat(40))).length).toBe(78);
  });

  it('拒绝无效字节预算', () => {
    expect(() => truncateDshSessionTitle('x', 0)).toThrow('positive integer');
  });
});
