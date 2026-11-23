import {
  assertSafeGlobPattern,
  MAX_GLOB_ALTERNATION_COUNT,
  MAX_GLOB_GROUP_COUNT,
  MAX_GLOB_PATTERN_LENGTH,
  UnsafeGlobPatternError,
} from '../patternGuard';

describe('glob 模式复杂度守卫', () => {
  it('放行常见 glob 模式', () => {
    expect(() => assertSafeGlobPattern('**/*.ts')).not.toThrow();
    expect(() => assertSafeGlobPattern('src/**/__tests__/**/*.test.tsx')).not.toThrow();
    expect(() => assertSafeGlobPattern('src/{a,b}/**/*.ts')).not.toThrow();
  });

  it('拒绝超长模式', () => {
    const pattern = `${'*'.repeat(MAX_GLOB_PATTERN_LENGTH + 1)}.ts`;
    expect(() => assertSafeGlobPattern(pattern)).toThrow(UnsafeGlobPatternError);
  });

  it('拒绝过多分组', () => {
    const pattern = `${'@(a)'.repeat(MAX_GLOB_GROUP_COUNT + 1)}`;
    expect(() => assertSafeGlobPattern(pattern)).toThrow(UnsafeGlobPatternError);
  });

  it('拒绝过深嵌套', () => {
    const pattern = `${'@('.repeat(7)}a${')'.repeat(7)}`;
    expect(() => assertSafeGlobPattern(pattern)).toThrow(UnsafeGlobPatternError);
  });

  it('拒绝过多择一分支', () => {
    const pattern = `@(${Array.from({ length: MAX_GLOB_ALTERNATION_COUNT + 2 }, () => 'a').join('|')})`;
    expect(() => assertSafeGlobPattern(pattern)).toThrow(UnsafeGlobPatternError);
  });

  it('忽略转义括号与竖线', () => {
    expect(() => assertSafeGlobPattern('a\\|b')).not.toThrow();
    expect(() => assertSafeGlobPattern('a\\(b')).not.toThrow();
  });
});
