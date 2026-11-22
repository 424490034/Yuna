/** 失败归类测试。 */
import { classifyFailure } from '../classify';

describe('classifyFailure', () => {
  it('识别转译失败', () => {
    expect(classifyFailure("SyntaxError: Unexpected token 'export'").category).toBe(
      'transpile',
    );
    expect(
      classifyFailure('Jest encountered an unexpected token while parsing').category,
    ).toBe('transpile');
    expect(classifyFailure('TS2554: Expected 2 arguments').category).toBe('transpile');
  });

  it('识别环境失败', () => {
    expect(classifyFailure("Error: ENOENT: no such file or directory").category).toBe(
      'environment',
    );
    expect(
      classifyFailure("Cannot find module 'better-sqlite3'").category,
    ).toBe('environment');
    expect(classifyFailure('Exceeded timeout of 5000 ms').category).toBe('environment');
    expect(classifyFailure('connect ECONNREFUSED 127.0.0.1:8080').category).toBe(
      'environment',
    );
  });

  it('默认归类为真实失败', () => {
    expect(
      classifyFailure('expect(received).toBe(expected)\n\nExpected: 1\nReceived: 2')
        .category,
    ).toBe('true-failure');
  });

  it('转译优先于环境信号', () => {
    expect(
      classifyFailure("SyntaxError: Unexpected token\nCannot find module 'sharp'")
        .category,
    ).toBe('transpile');
  });
});
