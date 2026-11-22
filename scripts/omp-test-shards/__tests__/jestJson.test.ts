/** Jest JSON 解析测试。 */
import { parseJestJson } from '../jestJson';

/** 构造测试仓库根目录。 */
const ROOT = 'C:\\repo\\demo';

describe('parseJestJson', () => {
  it('解析用例并通过相对路径输出', () => {
    const raw = JSON.stringify({
      success: false,
      numTotalTests: 3,
      numPassedTests: 2,
      numFailedTests: 1,
      numPendingTests: 0,
      testResults: [
        {
          name: `${ROOT}\\src\\main\\a.test.ts`,
          status: 'failed',
          startTime: 1000,
          endTime: 1320,
          message: '',
          assertionResults: [
            { status: 'passed', title: '通过', fullName: '组 通过', failureMessages: [] },
            {
              status: 'failed',
              title: '失败',
              fullName: '组 失败',
              failureMessages: ['expect(received).toBe(expected)'],
            },
          ],
        },
      ],
    });
    const parsed = parseJestJson(raw, ROOT);
    expect(parsed.files).toEqual([
      { path: 'src/main/a.test.ts', testCount: 2, durationMs: 320, status: 'failed' },
    ]);
    expect(parsed.numTotalTests).toBe(3);
    expect(parsed.numPassedTests).toBe(2);
    expect(parsed.numFailedTests).toBe(1);
    expect(parsed.failures).toHaveLength(1);
    expect(parsed.failures[0]?.testName).toBe('组 失败');
    expect(parsed.failures[0]?.message).not.toContain('C:\\repo');
  });

  it('套件级失败没有断言结果时生成占位记录', () => {
    const raw = JSON.stringify({
      success: false,
      numTotalTests: 0,
      numPassedTests: 0,
      numFailedTests: 0,
      numPendingTests: 0,
      testResults: [
        {
          name: `${ROOT}/src/main/broken.test.ts`,
          status: 'failed',
          message: "SyntaxError: Unexpected token 'export'",
          assertionResults: [],
        },
      ],
    });
    const parsed = parseJestJson(raw, ROOT);
    expect(parsed.failures).toHaveLength(1);
    expect(parsed.failures[0]?.file).toBe('src/main/broken.test.ts');
    expect(parsed.failures[0]?.testName).toBe('<suite>');
  });
});
